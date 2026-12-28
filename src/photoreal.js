import { EXPORT_SIZES, renderRealisticExport } from './realistic-export.js';
import { createOidnPreview } from './realistic-preview.js';
import { applyWebcamNoise } from './webcam-noise.js';

const OIDN_PREVIEW_SETTINGS = { samples: 12, renderScale: .75, bounces: 4 };

export const EXPORT_PRESETS = {
  quick: { samples: 10, bounces: 4, renderScale: 0.5 },
  detailed: { samples: 48, bounces: 6, renderScale: 0.8 },
  maximum: { samples: 96, bounces: 8, renderScale: 1 },
};

const exportCancelled = Symbol('export cancelled');
const previewSettleDelay = 200;

export function createPhotoreal(renderer, scene, camera, report, reportExport, texturesReady, requestFrame) {
  const gl = renderer.getContext();
  let oidnPreview, starting;
  let enabled = false, failed = false, exporting = false, cancelled = false;
  let cancelPreparation;
  let pending = true, materialsChanged = true, lightsChanged = true, changed = performance.now();
  let visibilityChanged = false;
  let contextGeneration = 0;
  let noise = 'none', frameCanvas, frameContext, cleanFrame;

  function updateFrame() {
    if (!frameCanvas || frameCanvas.hidden || (!cleanFrame && noise === 'none')) return;
    cleanFrame ??= frameContext.getImageData(0, 0, frameCanvas.width, frameCanvas.height);
    const frame = noise === 'none' ? cleanFrame : frameContext.createImageData(cleanFrame);
    if (frame !== cleanFrame) {
      frame.data.set(cleanFrame.data);
      applyWebcamNoise(frame, noise);
    }
    frameContext.putImageData(frame, 0, 0);
  }

  function showFrame(source) {
    if (!frameCanvas) {
      const canvas = document.createElement('canvas');
      frameContext = canvas.getContext('2d', { alpha: false });
      if (!frameContext) throw new Error('The browser could not capture the realistic preview.');
      frameCanvas = canvas;
      frameCanvas.className = 'realistic-preview';
      frameCanvas.setAttribute('aria-hidden', 'true');
      renderer.domElement.after(frameCanvas);
    }
    const { width, height } = source;
    if (frameCanvas.width !== width || frameCanvas.height !== height) {
      frameCanvas.width = width;
      frameCanvas.height = height;
    }
    // Capture the finished GPU frame before the browser presents or clears it.
    frameContext.drawImage(source, 0, 0);
    cleanFrame = undefined;
    frameCanvas.hidden = false;
    if (noise !== 'none') updateFrame();
  }

  function hideFrame() {
    if (frameCanvas) frameCanvas.hidden = true;
    cleanFrame = undefined;
  }

  function checkPreviewContext(generation) {
    if (generation !== contextGeneration || gl.isContextLost()) {
      throw new Error('The WebGL preview context was lost.');
    }
  }

  function checkCancelled() {
    if (cancelled) throw exportCancelled;
  }

  async function prepareScene(checkActive, includeArtwork = false) {
    checkActive();
    await texturesReady({ includeArtwork });
    checkActive();
  }

  function releasePreview() {
    hideFrame();
    oidnPreview?.dispose().catch(error => console.error('Realistic preview cleanup failed', error));
    oidnPreview = null;
  }

  function start() {
    if (oidnPreview) return Promise.resolve();
    if (starting) return starting;
    const generation = contextGeneration;
    starting = (async () => {
      report('Preparing realistic lighting…');
      try {
        await prepareScene(() => checkPreviewContext(generation));
        checkPreviewContext(generation);
        if (!enabled || exporting) return;
        if (!navigator.gpu) throw new Error('Realistic preview requires WebGPU.');
        const settings = { ...OIDN_PREVIEW_SETTINGS, exposure: renderer.toneMappingExposure };
        const candidate = await createOidnPreview(renderer.domElement, scene, camera, settings, report, showFrame);
        if (generation !== contextGeneration || gl.isContextLost() || !enabled || exporting) {
          await candidate.dispose();
          return;
        }
        oidnPreview = candidate;
        pending = materialsChanged = lightsChanged = visibilityChanged = true;
      } finally {
        if (generation === contextGeneration) {
          starting = null;
          requestFrame();
        }
      }
    })();
    return starting;
  }

  function previewFailed(error, generation) {
    if (error === exportCancelled || generation !== contextGeneration || gl.isContextLost()) return;
    console.error('Realistic preview failed', error);
    failed = true;
    releasePreview();
    if (enabled) report(navigator.gpu ? 'Realistic preview unavailable' : 'Realistic preview requires WebGPU');
  }

  function contextLost(event) {
    event.preventDefault();
    contextGeneration++;
    starting = null;
    releasePreview();
    report('Graphics context lost. Waiting for the browser to restore it…');
  }

  function contextRestored() {
    pending = true;
    materialsChanged = lightsChanged = true;
    failed = false;
    changed = performance.now();
    report(enabled ? 'Preparing realistic lighting…' : 'Fast preview');
  }

  renderer.domElement.addEventListener('webglcontextlost', contextLost);
  renderer.domElement.addEventListener('webglcontextrestored', contextRestored);

  return {
    get exporting() { return exporting; },
    get nextFrameAt() {
      if (!enabled || failed || exporting || starting || gl.isContextLost()) return Infinity;
      if (pending || !oidnPreview || oidnPreview.needsFrame(renderer.toneMappingExposure)) return changed + previewSettleDelay;
      return Infinity;
    },
    cancel() {
      cancelled = true;
      cancelPreparation?.(exportCancelled);
    },
    setNoise(level) {
      if (noise === level) return;
      noise = level;
      updateFrame();
    },
    setEnabled(value) {
      enabled = value;
      failed = false;
      changed = performance.now();
      pending = true;
      if (!value) {
        hideFrame();
        oidnPreview?.pause();
      }
      if (!value && !gl.isContextLost()) report('Fast preview');
    },
    invalidate(kind = 'scene') {
      hideFrame();
      oidnPreview?.pause();
      if (enabled && oidnPreview && !exporting) report('Updating realistic preview…');
      pending = true;
      visibilityChanged ||= kind === 'visibility';
      materialsChanged ||= kind === 'scene';
      lightsChanged ||= kind !== 'camera';
      changed = performance.now();
    },
    frame() {
      if (performance.now() < this.nextFrameAt) return;
      const generation = contextGeneration;
      if (!oidnPreview) {
        start().catch(error => previewFailed(error, generation));
        return;
      }
      try {
        if (pending) {
          oidnPreview.sync({ materialsChanged, lightsChanged, visibilityChanged });
          pending = materialsChanged = lightsChanged = visibilityChanged = false;
        }
        oidnPreview.frame(renderer.toneMappingExposure);
      } catch (error) {
        previewFailed(error, generation);
      }
    },
    async exportImage(preset, resolution) {
      if (exporting) return;
      exporting = true;
      cancelled = false;
      const exportNoise = noise;
      const exposure = renderer.toneMappingExposure;
      try {
        oidnPreview?.pause();
        reportExport({ stage: 'preparing' });
        await Promise.race([
          prepareScene(checkCancelled, true),
          new Promise((_, reject) => { cancelPreparation = reject; }),
        ]);
        cancelPreparation = null;
        checkCancelled();
        const settings = { ...(EXPORT_PRESETS[preset] ?? EXPORT_PRESETS.quick), noise: exportNoise, exposure };
        const dimensions = EXPORT_SIZES[resolution] ?? EXPORT_SIZES['1080'];
        const exportCamera = camera.clone();
        exportCamera.aspect = dimensions.width / dimensions.height;
        exportCamera.updateProjectionMatrix();
        const png = await renderRealisticExport(scene, exportCamera, settings, dimensions, checkCancelled, reportExport);
        checkCancelled();
        return png;
      } catch (error) {
        if (error !== exportCancelled) throw error;
        reportExport({ stage: 'cancelled' });
      } finally {
        cancelPreparation = null;
        exporting = false;
        pending = true;
        changed = performance.now();
      }
    },
    dispose() {
      this.cancel();
      contextGeneration++;
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', contextRestored);
      releasePreview();
      frameCanvas?.remove();
    },
  };
}
