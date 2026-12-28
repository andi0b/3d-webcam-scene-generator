import { afterEach, expect, it, vi } from 'vitest';
import { createOidnRenderer } from '../src/realistic-export.js';

const mocks = vi.hoisted(() => ({
  initUNetFromBuffer: vi.fn(),
  initUNetFromURL: vi.fn(),
}));

vi.mock('oidn-webgpu', () => mocks);
vi.mock('three/webgpu', () => ({
  ACESFilmicToneMapping: 4,
  WebGPURenderer: class {
    backend = { isWebGPUBackend: true };
    async init() {}
    setPixelRatio() {}
    onDeviceLost() {}
    onError() {}
    async dispose() {}
  },
}));
vi.mock('three-gpu-pathtracer/webgpu', () => ({
  FSRUpscaler: class {},
  WebGPUPathTracer: class {
    setDenoiser(denoiser) { this.denoiser = denoiser; }
    dispose() {}
  },
  OIDNDenoiser: class {
    constructor(options) { this.options = options; }
    addEventListener() {}
    dispatchEvent = vi.fn();
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('downloads the guided weights early and transfers only the last export tile result', async () => {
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
    expect(tracer).toMatchObject({ maxSamples: 48, maxBounces: 6, renderScale: 1 });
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
