import { expect, it } from 'vitest';
import * as THREE from 'three';
import { getLights } from 'three-gpu-pathtracer/src/core/utils/sceneUpdateUtils.js';
import { createLighting } from '../src/scene/lighting.js';

it('uses increasing diffuse light for night weather and preserves the daylight progression', () => {
  const scene = new THREE.Scene();
  const windowLight = new THREE.SpotLight();
  const clerestory = { light: new THREE.RectAreaLight(), glass: new THREE.MeshStandardMaterial() };
  const backdrop = { material: new THREE.MeshStandardMaterial() };
  const lighting = createLighting(scene, {
    sideWindow: { exteriorLight: windowLight },
    clerestory,
    backdrop,
    ceiling: { light: new THREE.SpotLight(), bounce: new THREE.RectAreaLight(), diffuser: new THREE.MeshStandardMaterial() },
    deskLamp: { light: new THREE.PointLight(), bulb: new THREE.MeshStandardMaterial() },
    shelfLamp: { light: new THREE.PointLight(), globe: new THREE.MeshStandardMaterial() },
    shelfWash: new THREE.RectAreaLight(),
  });
  const sun = scene.children.find(object => object.isSpotLight);
  function sample(mood, weather, outside = true) {
    lighting.update({ mood, weather, ceilingMode: 'off', outside, deskOn: false, shelfOn: false, fillOn: false });
    return {
      direct: sun.intensity,
      indirect: windowLight.intensity + clerestory.light.intensity,
      backdrop: backdrop.material.emissiveIntensity,
    };
  }

  const weather = ['sunny', 'cloudy', 'foggy'];
  const [clear, cloudy, foggy] = weather.map(condition => sample('night', condition));
  expect(clear.direct).toBeCloseTo(.108);
  expect(cloudy.direct).toBe(0);
  expect(foggy.direct).toBe(0);
  for (const measure of ['indirect', 'backdrop']) {
    expect(clear[measure]).toBeLessThan(cloudy[measure]);
    expect(cloudy[measure]).toBeLessThan(foggy[measure]);
  }
  expect(foggy.indirect).toBeGreaterThan(5 * clear.indirect);
  for (const mood of ['day', 'golden']) {
    expect(weather.map(condition => sample(mood, condition).backdrop)).toEqual([1, .5, .2]);
    expect(sample(mood, 'sunny').direct).toBeGreaterThan(8);
  }
  const [wallBounce, floorBounce] = lighting.rasterLights.slice(-2);
  expect(wallBounce.intensity).toBeGreaterThan(0);
  expect(floorBounce.intensity).toBeGreaterThan(0);
  expect(getLights(scene)).toContain(sun);
  expect(getLights(scene)).not.toContain(wallBounce);
  expect(getLights(scene)).not.toContain(floorBounce);
  expect(sample('night', 'foggy', false)).toEqual({ direct: 0, indirect: 0, backdrop: 0 });
});
