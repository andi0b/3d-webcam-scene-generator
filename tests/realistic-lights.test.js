import { expect, it } from 'vitest';
import * as THREE from 'three';
import { getLights } from 'three-gpu-pathtracer/src/core/utils/sceneUpdateUtils.js';
import { createLighting } from '../src/scene/lighting.js';
import { createHaloLamp } from '../src/scene/models/halo-lamp.js';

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
    deskLamp: { variants: [{ light: new THREE.PointLight(), bulb: new THREE.MeshStandardMaterial() }], active: null },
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

it('powers both Halo strips and exposes the uplight only while Halo is active and on', () => {
  const scene = new THREE.Scene();
  const halo = createHaloLamp();
  const { light: uplight } = halo.extraLights[0];
  const upperStrip = halo.bulbs[0].material;
  const otherLamp = { light: new THREE.RectAreaLight(), bulb: new THREE.MeshStandardMaterial() };
  const deskLamp = { variants: [halo, otherLamp], active: halo };
  scene.add(halo.group, otherLamp.light);
  const lighting = createLighting(scene, {
    deskLamp,
    sideWindow: { exteriorLight: new THREE.SpotLight() },
    clerestory: { light: new THREE.RectAreaLight(), glass: new THREE.MeshStandardMaterial() },
    backdrop: { material: new THREE.MeshStandardMaterial() },
    ceiling: { light: new THREE.SpotLight(), bounce: new THREE.RectAreaLight(), diffuser: new THREE.MeshStandardMaterial() },
    shelfLamp: { light: new THREE.PointLight(), globe: new THREE.MeshStandardMaterial() },
    shelfWash: new THREE.RectAreaLight(),
  });
  const update = deskOn => lighting.update({ mood: 'night', weather: 'sunny', ceilingMode: 'off', outside: false, deskOn, shelfOn: false, fillOn: false });
  expect(lighting.rasterLights).toContain(uplight);
  expect(uplight.getWorldDirection(new THREE.Vector3()).y).toBeLessThan(-.9); // Emits along local -Z.
  update(true);
  expect(uplight.intensity).toBeGreaterThan(0);
  expect(uplight.intensity).toBeLessThan(halo.light.intensity);
  expect(upperStrip.emissiveIntensity).toBeGreaterThan(0);
  expect(halo.bulb.emissiveIntensity).toBeGreaterThan(0);
  expect(getLights(scene)).toContain(uplight);

  function expectHaloOff() {
    expect(uplight.intensity).toBe(0);
    expect(halo.light.intensity).toBe(0);
    expect(upperStrip.emissiveIntensity).toBe(0);
    expect(halo.bulb.emissiveIntensity).toBe(0);
    expect(getLights(scene)).not.toContain(uplight);
  }
  update(false);
  expectHaloOff();
  deskLamp.active = otherLamp;
  update(true);
  expectHaloOff();
  expect(getLights(scene)).toContain(otherLamp.light);
});
