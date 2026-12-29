import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setCommonAttributes } from 'three-gpu-pathtracer/src/core/utils/GeometryPreparationUtils.js';
import { PathtracerBVHComputeData } from 'three-gpu-pathtracer/src/webgpu/nodes/PathtracerBVHComputeData.js';

// The lamps build procedural materials in a browser canvas. Geometry and
// bounds can be checked in Node using a minimal drawing-context substitute.
const context = {
  fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, stroke() {},
  createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
  putImageData() {},
};
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
const { createDeskLamp } = await import('../src/scene/models/desk-lamp.js');
const { createHaloLamp } = await import('../src/scene/models/halo-lamp.js');
const { createBankerLamp } = await import('../src/scene/models/banker-lamp.js');
const { material } = await import('../src/scene/primitives.js');

// The Poise lamp's cord runs down behind the sideboard, far below the
// lamp body. Bounds therefore ignore tube geometries: the cord, not furniture.
function bodySize(lamp) {
  lamp.group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  lamp.group.traverse(object => {
    if (!object.isMesh || object.geometry?.type === 'TubeGeometry') return;
    box.expandByObject(object);
  });
  assert.ok(!box.isEmpty(), 'the lamp must have solid geometry');
  for (const value of [...box.min.toArray(), ...box.max.toArray()]) {
    assert.ok(Number.isFinite(value), 'the lamp geometry must not contain NaN vertices');
  }
  return box.getSize(new THREE.Vector3());
}

// Ranges in metres: [minimum, maximum] per axis, ordered x, y, z.
const ranges = {
  poise: [[.55, .70], [.85, 1.05], [.35, .50]],
  halo: [[.35, .43], [.54, .62], [.35, .44]],
  banker: [[.42, .52], [.55, .66], [.27, .36]],
};
const lamps = { poise: () => createDeskLamp(material('#34322c')), halo: createHaloLamp, banker: createBankerLamp };

for (const [kind, create] of Object.entries(lamps)) {
  const lamp = create();
  assert.equal(lamp.light.type, 'RectAreaLight', `${kind}: the lamp needs its area light`);
  assert.ok(lamp.bulb.emissive instanceof THREE.Color, `${kind}: the bulb must carry an emissive colour`);
  const size = bodySize(lamp);
  size.toArray().forEach((actual, axis) => {
    const [min, max] = ranges[kind][axis];
    assert.ok(actual > min && actual < max, `${kind}: axis ${'xyz'[axis]} ${actual.toFixed(3)}m outside ${min}–${max}m`);
  });
  console.log(`PASS: ${kind} lamp bounds ${(size.x * 100).toFixed(1)} × ${(size.z * 100).toFixed(1)} × ${(size.y * 100).toFixed(1)} cm`);
}

const halo = createHaloLamp();
halo.group.updateMatrixWorld(true);
const up = new THREE.Vector3(0, 1, 0);
const stem = halo.group.getObjectByName('halo-stem');
const head = halo.group.getObjectByName('halo-head');
const stemUp = up.clone().applyQuaternion(stem.getWorldQuaternion(new THREE.Quaternion()));
const headUp = up.clone().applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
const tilt = THREE.MathUtils.radToDeg(headUp.angleTo(up));
assert.ok(stemUp.angleTo(up) < .001, 'Halo should stand upright');
assert.ok(tilt > 12 && tilt < 24, 'Only the Halo head should tilt');
const diffuser = halo.group.getObjectByName('halo-diffuser');
const ray = new THREE.Raycaster(diffuser.getWorldPosition(new THREE.Vector3()).add(headUp), headUp.clone().negate());
assert.equal(ray.intersectObject(head).length, 0, 'Halo should have an open centre');
assert.ok(halo.light.getWorldDirection(new THREE.Vector3()).angleTo(headUp) < .001, 'Halo light should follow the head and face down along its local -Z');

// Every lamp mesh should contribute its triangles and material to the tracer.
for (const [kind, create] of Object.entries(lamps)) {
  const lamp = create();
  const meshes = [];
  lamp.group.traverse(object => {
    if (!object.isMesh) return;
    meshes.push(object);
    setCommonAttributes(object.geometry, ['normal', 'tangent']);
  });
  assert.ok(meshes.length > 0, `${kind}: the lamp must have meshes`);
  const materials = [...new Set(meshes.map(mesh => mesh.material))];
  const data = new PathtracerBVHComputeData(lamp.group, { getMaterialIndex: material => materials.indexOf(material) });
  await data.update();
  const records = data.getAllObjectInfo();
  for (const mesh of meshes) {
    const meshRecords = records.filter(({ object }) => object === mesh);
    assert.ok(meshRecords.length > 0, `${kind}: ${(mesh.name || mesh.type)} is missing from the tracer`);
    let triangles = 0;
    for (const record of meshRecords) {
      assert.ok(record.visible, `${kind}: ${(mesh.name || mesh.type)} must be visible to the tracer`);
      triangles += record.primitiveCount;
      assert.equal(data.getMaterial(record), mesh.material);
    }
    assert.equal(triangles, mesh.geometry.index.count / 3, `${kind}: ${(mesh.name || mesh.type)} loses triangles in the tracer`);
  }
  data.dispose();
  console.log(`PASS: ${kind} meshes retain their triangles and materials in the path tracer`);
}
