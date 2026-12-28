import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ExposureMeter } from './exposure-meter.js';

const reflectionDelay = 160;

export function createPipeline(renderer, scene, camera, rasterLights, onReflectionsReady) {
  const previewCube = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  const reflectionCamera = new THREE.CubeCamera(.1, camera.far, previewCube);
  reflectionCamera.position.set(-.5, 1.35, -1.35);
  reflectionCamera.coordinateSystem = renderer.coordinateSystem;
  reflectionCamera.updateCoordinateSystem();
  reflectionCamera.updateMatrixWorld();

  const captureBackground = new THREE.Color(0x000000);
  let pmrem = new THREE.PMREMGenerator(renderer);
  let previewEnvironment;
  let previewVersion = 0, publishedVersion = -1;
  let face = 0, reflectionRefreshAt = Infinity;
  let preparingEnvironment = false, environmentReady = false, contextGeneration = 0;

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  let pixelRatio = renderer.getPixelRatio();
  const scenePass = new RenderPass(scene, camera);
  composer.addPass(scenePass);
  const ao = new SSAOPass(scene, camera, 1, 1, 32);
  ao.kernelRadius = .065;
  ao.minDistance = .00015;
  ao.maxDistance = .003;
  let ambientOcclusion = false;
  composer.addPass(ao);
  const exposureMeter = new ExposureMeter();
  composer.addPass(exposureMeter);
  const output = new OutputPass();
  output.needsSwap = false;
  composer.addPass(output);
  const smaa = new SMAAPass();
  smaa.enabled = false;
  composer.addPass(smaa);

  function withRasterLights(render) {
    const disabled = rasterLights.filter(light => !light.visible);
    for (const light of disabled) light.visible = true;
    try {
      return render();
    } finally {
      for (const light of disabled) light.visible = false;
    }
  }

  function withSceneEnvironment(environment, intensity, render) {
    const previous = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    scene.environment = environment;
    scene.environmentIntensity = intensity;
    try {
      return render();
    } finally {
      scene.environment = previous;
      scene.environmentIntensity = previousIntensity;
    }
  }

  function capture(render) {
    const background = scene.background;
    scene.background = captureBackground;
    try {
      return withRasterLights(() => withSceneEnvironment(null, 0, render));
    } finally {
      scene.background = background;
    }
  }

  function compile(environment = null) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer);
    try {
      return withRasterLights(() => withSceneEnvironment(environment, 0, () => renderer.compileAsync(scene, camera)));
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  function captureFace() {
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(previewCube, face);
      capture(() => renderer.render(scene, reflectionCamera.children[face]));
      face++;
    } finally {
      renderer.setRenderTarget(previous, previousFace, previousMip);
    }
  }

  function filterPreview() {
    const version = previewVersion;
    previewEnvironment = pmrem.fromCubemap(previewCube.texture, previewEnvironment);
    if (!environmentReady) {
      const generation = contextGeneration;
      preparingEnvironment = true;
      compile(previewEnvironment.texture).then(() => {
        if (generation !== contextGeneration) return;
        environmentReady = true;
        preparingEnvironment = false;
        if (version === previewVersion) publishedVersion = version;
        onReflectionsReady();
      }).catch(error => {
        if (generation !== contextGeneration) return;
        preparingEnvironment = false;
        if (version === previewVersion) reflectionRefreshAt = Infinity;
        console.warn('Could not prepare preview reflections', error);
        onReflectionsReady();
      });
      return;
    }
    publishedVersion = version;
  }

  function render(meterExposure = false, redrawScene = true) {
    scenePass.enabled = redrawScene;
    ao.enabled = redrawScene && ambientOcclusion;
    exposureMeter.enabled = meterExposure;
    if (!redrawScene) {
      composer.render();
      return meterExposure ? exposureMeter.reading : undefined;
    }

    // Keep the last complete map while the next set of cube faces is captured.
    const environment = publishedVersion >= 0 ? previewEnvironment : null;
    withRasterLights(() => withSceneEnvironment(environment?.texture ?? null, environment ? .75 : 0, () => {
      ao.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(camera.projectionMatrix);
      ao.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);
      composer.render();
    }));
    return meterExposure ? exposureMeter.reading : undefined;
  }

  return {
    get guides() {
      return { normal: ao.normalRenderTarget.texture, depth: ao.normalRenderTarget.depthTexture, color: composer.readBuffer.texture };
    },
    get reflectionVersion() { return publishedVersion; },
    get reflectionAt() {
      return publishedVersion === previewVersion || preparingEnvironment ? Infinity : reflectionRefreshAt;
    },
    compile,
    invalidateReflections({ immediate = false } = {}) {
      previewVersion++;
      face = 0;
      reflectionRefreshAt = immediate ? 0 : performance.now() + reflectionDelay;
    },
    advanceReflections() {
      if (performance.now() < this.reflectionAt) return false;
      if (face < reflectionCamera.children.length) captureFace();
      else filterPreview();
      return true;
    },
    resetReflections() {
      contextGeneration++;
      preparingEnvironment = environmentReady = false;
      publishedVersion = -1;
      previewEnvironment?.dispose();
      previewEnvironment = null;
      previewCube.dispose();
      pmrem.dispose();
      pmrem = new THREE.PMREMGenerator(renderer);
      this.invalidateReflections();
    },
    setEffects({ ambientOcclusion: enableAO, antialiasing }) {
      ambientOcclusion = enableAO;
      smaa.enabled = antialiasing;
      // Output to screen leaves HDR in readBuffer. With SMAA the two swaps
      // cancel, so readBuffer still holds HDR for exposure and denoising.
      output.needsSwap = antialiasing;
    },
    resize(w, h, ratio) {
      if (pixelRatio !== ratio) {
        pixelRatio = ratio;
        composer.setPixelRatio(ratio);
      }
      composer.setSize(w, h);
    },
    dispose() {
      contextGeneration++;
      for (const pass of composer.passes) pass.dispose();
      composer.dispose();
      previewEnvironment?.dispose();
      previewCube.dispose();
      pmrem.dispose();
    },
    render,
  };
}
