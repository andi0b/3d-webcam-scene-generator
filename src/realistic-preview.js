import { createOidnRenderer } from './realistic-export.js';

export async function createOidnPreview(fastCanvas, scene, camera, settings, report, showFrame) {
  const canvas = document.createElement('canvas');
  let failure;
  const pipeline = await createOidnRenderer(canvas, settings, error => { failure = error; });
  const { renderer, tracer } = pipeline;
  const traceCamera = camera.clone();
  let rendering = false;
  let presented = false;

  tracer.addEventListener('progress', ({ stage, samples }) => {
    if (!rendering) return;
    if (stage === 'compiling') report('Preparing realistic lighting…');
    if (stage === 'rendering') report(`Refining light · ${Math.floor(samples?.avg ?? 0)} / ${settings.samples}`);
    if (stage === 'denoising') report('Denoising realistic preview…');
  });

  try {
    await tracer.setScene(scene, traceCamera);
    if (failure) throw failure;
  } catch (error) {
    await pipeline.dispose();
    throw error;
  }

  function pause() {
    if (!rendering) return;
    rendering = false;
    presented = false;
    tracer.reset();
  }

  function present() {
    tracer.renderToCanvas = true;
    tracer.renderSample();
    if (failure) throw failure;
    showFrame(canvas);
    presented = true;
  }

  return {
    needsFrame(exposure) {
      return rendering || (presented && renderer.toneMappingExposure !== exposure);
    },
    sync({ materialsChanged, lightsChanged, visibilityChanged }) {
      if (failure) throw failure;
      const { width, height } = fastCanvas;
      if (!width || !height) return;
      if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
      traceCamera.copy(camera);
      tracer.updateCamera();
      if (materialsChanged) tracer.updateMaterials();
      if (visibilityChanged) tracer.updateTransforms();
      if (lightsChanged) {
        scene.updateMatrixWorld(true);
        tracer.updateLights();
      }
      tracer.renderToCanvas = false;
      presented = false;
      rendering = true;
      report('Preparing realistic lighting…');
    },
    frame(exposure = renderer.toneMappingExposure) {
      if (failure) throw failure;
      const exposureChanged = renderer.toneMappingExposure !== exposure;
      renderer.toneMappingExposure = exposure;
      if (!rendering) {
        if (exposureChanged && presented) present();
        return;
      }
      tracer.renderSample();
      if (failure) throw failure;
      if (tracer.complete) {
        present();
        rendering = false;
        report('Realistic preview ready');
      }
    },
    pause,
    dispose() {
      rendering = false;
      return pipeline.dispose();
    },
  };
}
