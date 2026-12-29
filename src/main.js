import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createPhotoreal } from './photoreal.js';
import { createPipeline } from './render-pipeline.js';
import { createRoom } from './scene/room.js';
import { CAMERA_BASE_HEIGHT } from './camera-geometry.js';
import { exposureMultiplier } from './exposure.js';

export async function startStudio({ viewport, settings: initialSettings, onStatus, onArtworkError, onReady, onRealisticReady, onExport }) {
  let settings = { ...initialSettings };
  RectAreaLightUniformsLib.init();
  const renderer = new THREE.WebGLRenderer();
  renderer.setPixelRatio(.6);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposureMultiplier(settings.exposureEV);
  viewport.appendChild(renderer.domElement);

  let sceneDirty = true, presentationDirty = false, cameraDirty = true, lightingDirty = true;
  let firstFrame = true, qualityStage = 0, qualityAt = Infinity, reflectionVersion = -1;
  let previousLighting, materialsDirty = false;
  let textureError;
  let deferredSettings;
  let automaticEV = 0, targetEV = 0, exposureAt = 0;
  let needsMetering = false, exposureReading;
  let running = false, frameRequest, wakeTimer;

  const { scene, lighting, backdrop, ready, updateDecoration } = createRoom(
    import.meta.env.BASE_URL + 'assets/',
    renderer.capabilities.getMaxAnisotropy(),
    error => {
      if (error) {
        textureError = error;
        onStatus(error.message);
        return;
      }
      materialsDirty = true;
      requestFrame();
    },
    onArtworkError,
  );
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, .1, 30);
  const pipeline = createPipeline(renderer, scene, camera, lighting.rasterLights, requestFrame);
  const photoreal = createPhotoreal(renderer, scene, camera, onStatus, onExport, ready, requestFrame);
  if (settings.realistic) photoreal.setEnabled(true);
  photoreal.setNoise(settings.noise);
  const gl = renderer.getContext();
  const renderSize = new THREE.Vector2();
  const debugCamera = import.meta.env.DEV
    ? new URLSearchParams(location.search).get('debugCamera')?.split(',').map(Number)
    : undefined;

  function requestFrame(at = 0) {
    if (!running || frameRequest !== undefined || photoreal.exporting || gl.isContextLost()) return;
    clearTimeout(wakeTimer);
    if (at === Infinity) return;
    const delay = at - performance.now();
    if (delay > 0) {
      wakeTimer = setTimeout(requestFrame, delay);
    } else {
      frameRequest = requestAnimationFrame(renderFrame);
    }
  }

  function applyExposure() {
    renderer.toneMappingExposure = exposureMultiplier((settings.exposureEV ?? 0) + automaticEV);
    presentationDirty = true;
  }

  function adaptExposure(now) {
    if (now < exposureAt || automaticEV === targetEV) return;
    const delta = targetEV - automaticEV;
    automaticEV = Math.abs(delta) < .025 ? targetEV : automaticEV + delta * (delta < 0 ? .42 : .28);
    exposureAt = now + 65;
    applyExposure();
  }

  function meterExposure(reading) {
    exposureReading = reading;
    reading.then(value => {
      if (exposureReading === reading) targetEV = value;
    }).catch(error => {
      if (exposureReading === reading && !gl.isContextLost()) console.warn('Could not meter exposure', error);
    }).finally(() => {
      if (exposureReading !== reading) return;
      exposureReading = undefined;
      if (needsMetering || automaticEV !== targetEV) requestFrame();
    });
  }

  function applyLighting() {
    const { view, mood, ceiling: ceilingMode, weather, outside, desk: deskOn, shelf: shelfOn, fill: fillOn } = settings;
    const lightingSettings = [mood, ceilingMode, outside ? weather : '', outside, deskOn, settings.lamp, shelfOn, fillOn];
    const changed = lightingSettings.some((value, i) => value !== previousLighting?.[i]);
    const materialChanged = lightingSettings.slice(0, -1).some((value, i) => value !== previousLighting?.[i]);
    const previousBackdrop = backdrop.material.emissiveMap;
    lighting.update({ mood, ceilingMode, weather, outside, deskOn, shelfOn, fillOn });
    backdrop.update(view, mood);
    if (qualityStage > 0 && lighting.shadowsNeedUpdate) renderer.shadowMap.needsUpdate = true;
    const backdropChanged = previousBackdrop !== backdrop.material.emissiveMap;
    const reflectionsChanged = changed || (outside && backdropChanged);
    if (reflectionsChanged) pipeline.invalidateReflections({ immediate: changed && !firstFrame });
    if (backdropChanged || materialChanged) photoreal.invalidate('scene');
    else if (changed) photoreal.invalidate('lighting');
    previousLighting = lightingSettings;
    lightingDirty = false;
    return reflectionsChanged;
  }

  function applyCamera() {
    const { horizontal: x, height: y, pan, tilt, zoom: fov } = settings;
    camera.position.set(.3 + x * .5, CAMERA_BASE_HEIGHT + y, 2.55);
    camera.fov = fov;
    camera.lookAt(-.55 + x * .35, 1.7 + y, -2.8);
    camera.rotateOnWorldAxis(camera.up, -THREE.MathUtils.degToRad(pan));
    camera.rotateX(THREE.MathUtils.degToRad(tilt));
    if (debugCamera?.length === 6 && debugCamera.every(Number.isFinite)) {
      camera.position.set(...debugCamera.slice(0, 3)); camera.lookAt(...debugCamera.slice(3));
    }
    camera.updateProjectionMatrix();
    cameraDirty = false;
    sceneDirty = true;
    photoreal.invalidate('camera');
  }

  function resize() {
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    renderer.getSize(renderSize);
    if (!width || !height) return;
    if (renderSize.x !== width || renderSize.y !== height) renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    pipeline.resize(width, height, renderer.getPixelRatio());
    sceneDirty = true;
  }

  function syncControls() {
    const reflectionsChanged = lightingDirty && applyLighting();
    if (cameraDirty) applyCamera();
    if (materialsDirty) {
      if (!reflectionsChanged) pipeline.invalidateReflections();
      photoreal.invalidate('scene');
      materialsDirty = false;
      sceneDirty = true;
    }
    sceneDirty ||= reflectionsChanged;
  }

  const resizeObserver = new ResizeObserver(() => {
    if (photoreal.exporting) return;
    resize();
    photoreal.invalidate('camera');
    requestFrame();
  });
  resizeObserver.observe(viewport);

  renderer.domElement.addEventListener('webglcontextrestored', () => {
    exposureReading = undefined;
    pipeline.resetReflections();
    lighting.invalidateShadows();
    renderer.shadowMap.needsUpdate = true;
    sceneDirty = true;
    requestFrame();
  });

  updateDecoration(settings);
  syncControls();
  resize();
  await pipeline.compile();

  function refinePreview(now) {
    qualityStage++;
    if (qualityStage === 1) renderer.shadowMap.needsUpdate = true;
    if (qualityStage === 2) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1));
      resize();
    }
    if (qualityStage === 3) pipeline.enableAntialiasing();
    qualityAt = qualityStage < 3 ? now + 80 : Infinity;
    sceneDirty ||= qualityStage < 3;
    presentationDirty = true;
    if (qualityStage === 3) onRealisticReady();
  }

  function renderFrame(now) {
    frameRequest = undefined;
    if (photoreal.exporting || gl.isContextLost()) return;
    syncControls();
    if (!sceneDirty && now >= qualityAt) refinePreview(now);
    if (pipeline.reflectionVersion !== reflectionVersion) {
      reflectionVersion = pipeline.reflectionVersion;
      sceneDirty = true;
    }
    if (settings.autoExposure && sceneDirty) needsMetering = true;
    const measure = needsMetering && !exposureReading;
    if (settings.autoExposure) adaptExposure(now);
    if (sceneDirty || presentationDirty || measure) {
      const reading = pipeline.render(measure, sceneDirty);
      if (reading) {
        needsMetering = false;
        meterExposure(reading);
      }
      sceneDirty = presentationDirty = false;
      if (firstFrame) {
        firstFrame = false;
        onStatus(textureError?.message ?? 'Fast preview');
        onReady();
        qualityAt = now + 160;
      }
    } else if (qualityStage >= 3 && pipeline.advanceReflections()) {
      requestFrame();
      return;
    }
    if (qualityStage >= 3 && settings.realistic) photoreal.frame();
    const reflectionAt = qualityStage >= 3 ? pipeline.reflectionAt : Infinity;
    const adaptationAt = settings.autoExposure && automaticEV !== targetEV ? exposureAt : Infinity;
    const realisticAt = qualityStage >= 3 ? photoreal.nextFrameAt : Infinity;
    requestFrame(Math.min(qualityAt, reflectionAt, adaptationAt, realisticAt));
  }

  running = true;
  requestFrame();

  function update(next) {
    if (photoreal.exporting) {
      deferredSettings = next;
      return;
    }
    const lightingKeys = ['view', 'mood', 'ceiling', 'weather', 'outside', 'desk', 'shelf', 'fill', 'lamp'];
    const cameraKeys = ['horizontal', 'height', 'pan', 'tilt', 'zoom'];
    lightingDirty ||= lightingKeys.some(key => settings[key] !== next[key]);
    cameraDirty ||= cameraKeys.some(key => settings[key] !== next[key]);
    const furnitureChanged = settings.chair !== next.chair || settings.rollup !== next.rollup || settings.lamp !== next.lamp;
    if (furnitureChanged || ['frame1Image', 'frame2Image', 'rollupImage'].some(key => settings[key] !== next[key])) updateDecoration(next);
    if (furnitureChanged) {
      sceneDirty = true;
      lighting.invalidateShadows();
      renderer.shadowMap.needsUpdate = true;
      photoreal.invalidate('visibility');
    }
    if (settings.noise !== next.noise) photoreal.setNoise(next.noise);
    const meterModeChanged = settings.autoExposure !== next.autoExposure;
    const exposureChanged = meterModeChanged || settings.exposureEV !== next.exposureEV;
    if (settings.realistic !== next.realistic) {
      photoreal.setEnabled(next.realistic);
      presentationDirty = true;
    }
    settings = { ...next };
    if (meterModeChanged) {
      exposureReading = undefined;
      needsMetering = settings.autoExposure;
      automaticEV = targetEV = 0;
    }
    if (exposureChanged) applyExposure();
    if (sceneDirty || presentationDirty || cameraDirty || lightingDirty) requestFrame();
  }

  return {
    update,
    async exportImage(quality, resolution) {
      syncControls();
      try { return await photoreal.exportImage(quality, resolution); }
      finally {
        if (deferredSettings) {
          const next = deferredSettings;
          deferredSettings = undefined;
          update(next);
        }
        resize();
        requestFrame();
      }
    },
    cancelExport() { photoreal.cancel(); },
    dispose() {
      exposureReading = undefined;
      resizeObserver.disconnect();
      running = false;
      clearTimeout(wakeTimer);
      if (frameRequest !== undefined) cancelAnimationFrame(frameRequest);
      photoreal.dispose();
      pipeline.dispose();
      renderer.dispose();
    },
  };
}
