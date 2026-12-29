import { expect, it, vi } from 'vitest';
import { startStudio } from '../src/main.js';

const { reflections, invalidate } = vi.hoisted(() => ({ reflections: vi.fn(), invalidate: vi.fn() }));
vi.mock('three', async importOriginal => ({
  ...await importOriginal(),
  WebGLRenderer: class {
    domElement = document.createElement('canvas');
    shadowMap = {};
    capabilities = { getMaxAnisotropy: () => 1 };
    setPixelRatio() {}
    getSize() {}
    getContext() { return { isContextLost: () => false }; }
    dispose() {}
  },
}));
vi.mock('three/addons/lights/RectAreaLightUniformsLib.js', () => ({ RectAreaLightUniformsLib: { init() {} } }));
vi.mock('../src/scene/room.js', () => ({ createRoom: () => ({
  lighting: { update() {}, invalidateShadows() {} }, backdrop: { material: {}, update() {} }, updateDecoration() {},
}) }));
vi.mock('../src/render-pipeline.js', () => ({ createPipeline: () => ({
  invalidateReflections: reflections, compile() {}, render() {}, dispose() {},
}) }));
vi.mock('../src/photoreal.js', () => ({ createPhotoreal: () => ({ invalidate, setNoise() {}, dispose() {} }) }));

it('a lamp-only swap refreshes reflections and Realistic materials as well as visibility', async () => {
  vi.useFakeTimers();
  let studio;
  try {
    const settings = { desk: true, lamp: 'poise' };
    studio = await startStudio({ viewport: document.createElement('div'), settings, onReady() {}, onStatus() {} });
    vi.advanceTimersToNextFrame();
    reflections.mockClear();
    invalidate.mockClear();
    studio.update({ ...settings, lamp: 'halo' });
    vi.advanceTimersToNextFrame();
    expect(reflections).toHaveBeenCalledWith({ immediate: true });
    expect(invalidate).toHaveBeenCalledWith('visibility');
    expect(invalidate).toHaveBeenCalledWith('scene');
  } finally {
    studio?.dispose();
    vi.useRealTimers();
  }
});
