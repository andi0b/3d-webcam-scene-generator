import { afterEach, expect, it, vi } from 'vitest';
import { createOidnRenderer, renderRealisticExport } from '../src/realistic-export.js';

const mocks = vi.hoisted(() => ({
  initUNetFromBuffer: vi.fn(),
  initUNetFromURL: vi.fn(),
  hasFeature: vi.fn(),
  setScene: vi.fn(),
  renderSample: vi.fn(),
  disposeRenderer: vi.fn(),
  disposeTracer: vi.fn(),
  disposeDenoiser: vi.fn(),
  disposeUpscaler: vi.fn(),
}));

vi.mock('oidn-webgpu', () => mocks);
vi.mock('three/webgpu', () => ({
  ACESFilmicToneMapping: 4,
  WebGPURenderer: class {
    backend = { isWebGPUBackend: true };
    async init() {}
    setPixelRatio() {}
    setSize() {}
    hasFeature = mocks.hasFeature;
    onDeviceLost() {}
    onError() {}
    dispose = mocks.disposeRenderer;
  },
}));
vi.mock('three-gpu-pathtracer/webgpu', () => ({
  FSRUpscaler: class { dispose = mocks.disposeUpscaler; },
  WebGPUPathTracer: class {
    complete = false;
    addEventListener() {}
    setScene = mocks.setScene;
    renderSample() {
      mocks.renderSample(this.renderToCanvas);
      this.complete = true;
    }
    setDenoiser(denoiser) { this.denoiser = denoiser; }
    setUpscaler(upscaler) { this.upscaler = upscaler; }
    dispose = mocks.disposeTracer;
  },
  OIDNDenoiser: class {
    constructor(options) { this.options = options; }
    addEventListener() {}
    dispatchEvent = vi.fn();
    dispose = mocks.disposeDenoiser;
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('draws the finished frame to the canvas before capturing the PNG', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  const png = new Blob([], { type: 'image/png' });
  const capture = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(png));
  const scene = {};
  const camera = {};
  try {
    const result = await renderRealisticExport(scene, camera, { samples: 10, bounces: 4 }, {
      width: 16, height: 9,
    }, vi.fn(), vi.fn());

    expect(result).toBe(png);
    expect(mocks.setScene).toHaveBeenCalledExactlyOnceWith(scene, camera);
    expect(mocks.renderSample.mock.calls).toEqual([[false], [true]]);
    expect(mocks.renderSample.mock.invocationCallOrder[1]).toBeLessThan(capture.mock.invocationCallOrder[0]);
  } finally {
    capture.mockRestore();
  }
});

it('disposes the app-owned denoiser and upscaler exactly once', async () => {
  mocks.hasFeature.mockReturnValue(false);
  vi.stubGlobal('navigator', { gpu: {} });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  const pipeline = await createOidnRenderer(document.createElement('canvas'), {
    samples: 10, bounces: 4, renderScale: .5,
  }, vi.fn());

  expect(pipeline.tracer.denoiser).toBeDefined();
  expect(pipeline.tracer.upscaler).toBeDefined();
  expect(pipeline.tracer.adaptiveFrameBudget).toBe(false);
  await pipeline.dispose();
  await pipeline.dispose();
  for (const dispose of [mocks.disposeTracer, mocks.disposeDenoiser, mocks.disposeUpscaler, mocks.disposeRenderer]) {
    expect(dispose).toHaveBeenCalledOnce();
  }
});

it('downloads the guided weights early and transfers only the last export tile result', async () => {
  mocks.hasFeature.mockReturnValue(true);
  const weights = new ArrayBuffer(16);
  const fetchWeights = vi.fn(async () => ({ ok: true, arrayBuffer: async () => weights }));
  vi.stubGlobal('navigator', { gpu: {} });
  vi.stubGlobal('fetch', fetchWeights);
  const abort = vi.fn();
  const unet = { tileExecute: vi.fn(() => abort), dispose: vi.fn() };
  mocks.initUNetFromBuffer.mockResolvedValue(unet);
  const pipeline = await createOidnRenderer(document.createElement('canvas'), {
    samples: 48, bounces: 6, renderScale: 1,
  }, vi.fn(), { exporting: true });

  try {
    const { tracer } = pipeline;
    expect(tracer).toMatchObject({ adaptiveFrameBudget: true, maxSamples: 48, maxBounces: 6, renderScale: 1 });
    const oidn = tracer.denoiser;
    const { auxWeightsUrl, initUNetFromURL } = oidn.options;
    expect(fetchWeights).toHaveBeenCalledWith(auxWeightsUrl, { signal: expect.any(AbortSignal) });
    const backend = {};
    const options = { aux: true, hdr: true, maxTileSize: 256 };
    const model = await initUNetFromURL(auxWeightsUrl, backend, options);
    expect(mocks.initUNetFromBuffer).toHaveBeenCalledWith(weights, backend, options);
    expect(mocks.initUNetFromURL).not.toHaveBeenCalled();

    const progress = vi.fn();
    const done = vi.fn();
    const color = {};
    expect(model.tileExecute({ color, done, progress, scheduling: 'animation-frame' })).toBe(abort);
    const [input] = unet.tileExecute.mock.lastCall;
    expect(input).toMatchObject({ color, done, scheduling: 'event-loop' });
    const output = {};
    const tile = {};
    input.progress(output, undefined, tile, 0, 3);
    input.progress(output, undefined, tile, 1, 3);
    expect(oidn.dispatchEvent.mock.calls).toEqual([
      [{ type: 'progress', progress: 1 / 3 }],
      [{ type: 'progress', progress: 2 / 3 }],
    ]);
    expect(progress).not.toHaveBeenCalled();
    input.progress(output, undefined, tile, 2, 3);
    expect(progress).toHaveBeenCalledExactlyOnceWith(output, undefined, tile, 2, 3);
    model.dispose();
    expect(unet.dispose).toHaveBeenCalledOnce();
  } finally {
    await pipeline.dispose();
  }
});
