import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setCommonAttributes } from 'three-gpu-pathtracer/src/core/utils/GeometryPreparationUtils.js';
import { PathtracerBVHComputeData } from 'three-gpu-pathtracer/src/webgpu/nodes/PathtracerBVHComputeData.js';

// The chair builds its procedural textures in a browser canvas. Geometry and
// bounds can be checked in Node using a minimal drawing-context substitute.
const context = {
  fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, stroke() {},
  createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
  putImageData() {},
};
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
const { createReadingChair } = await import('../src/scene/models/reading-chair.js');
const chair = createReadingChair();
chair.updateMatrixWorld(true);
const size = new THREE.Box3().setFromObject(chair).getSize(new THREE.Vector3());
// IKEA's dimensions are 68 × 82 × 100 cm; allow a little for bevels and padding.
for (const [name, actual, expected] of [['width',size.x,.68],['depth',size.z,.82],['height',size.y,1]]) {
  assert.ok(Math.abs(actual-expected)<.035, `${name}: ${actual.toFixed(3)}m, expected about ${expected}m`);
}
const cushionBounds = new THREE.Box3().setFromObject(chair.getObjectByName('chair-cushion'));
for (const side of [-1, 1]) {
  const bolt = chair.getObjectByName(`chair-arm-bolt-${side}`).getWorldPosition(new THREE.Vector3());
  const outward = new THREE.Vector3(side, 0, 0);
  const armRay = new THREE.Raycaster(new THREE.Vector3(0, bolt.y, bolt.z), outward);
  const railRay = new THREE.Raycaster(bolt, outward.clone().negate());
  const [armFace] = armRay.intersectObject(chair.getObjectByName(`chair-arm-${side}`));
  const [railFace] = railRay.intersectObject(chair.getObjectByName(`chair-support-${side}`));
  assert.ok(armFace && railFace, 'The arm bolt must pass through both pieces of wood');
  assert.ok(armFace.point.distanceTo(railFace.point) < .0001, 'The mating faces must meet at the arm bolt');
  const armBounds = new THREE.Box3().setFromObject(chair.getObjectByName(`chair-arm-${side}`));
  const supportBounds = new THREE.Box3().setFromObject(chair.getObjectByName(`chair-support-${side}`));
  const clearance = side > 0 ? armBounds.min.x-supportBounds.max.x : supportBounds.min.x-armBounds.max.x;
  assert.ok(clearance >= 0 && clearance < .004, `arm/support side clearance: ${clearance.toFixed(4)}m`);
  const coverage = side > 0 ? cushionBounds.max.x-supportBounds.max.x : supportBounds.min.x-cushionBounds.min.x;
  assert.ok(coverage > -.002, `cushion should cover the support: ${coverage.toFixed(4)}m`);
}
console.log(`PASS: chair bounds ${(size.x*100).toFixed(1)} × ${(size.z*100).toFixed(1)} × ${(size.y*100).toFixed(1)} cm`);
const cushion = chair.getObjectByName('chair-cushion');
const [front, backing, ends] = cushion.children;
assert.notEqual(front.material, backing.material, 'The cushion must have separate front and backing fabrics');
assert.ok(ends.material.color.equals(front.material.color), 'The rolled ends must match the front fabric color');
assert.equal(ends.material.map, front.material.map, 'The weave must continue around the rolled edges');
const uv = ends.geometry.attributes.uv;
const edgeIndices = ends.geometry.index;
for (let i=0; i<edgeIndices.count; i+=3) {
  const [a,b,c] = [0,1,2].map(offset=>edgeIndices.getX(i+offset));
  // The two sides meet at the tapered corner points.
  if (uv.getX(a) < .02 || uv.getX(a) > .98) continue;
  const area = (uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))
    - (uv.getY(b)-uv.getY(a))*(uv.getX(c)-uv.getX(a));
  assert.ok(Math.abs(area)>1e-10, 'The rolled edge needs two-dimensional fabric coordinates');
}
for (const side of [-1, 1]) {
  for (const name of [`chair-arm-${side}`, `chair-support-${side}`]) {
    const [faces, edges] = chair.getObjectByName(name).children;
    assert.notEqual(faces.material, edges.material, 'The veneer faces and layered edges must use separate materials');
  }
}

// Every chair mesh should contribute its triangles and material to the tracer.
const meshes = [];
chair.traverse(object => {
  if (!object.isMesh) return;
  meshes.push(object);
  setCommonAttributes(object.geometry, ['normal', 'tangent']);
});
const materials = [...new Set(meshes.map(mesh => mesh.material))];
const data = new PathtracerBVHComputeData(chair, { getMaterialIndex: material => materials.indexOf(material) });
await data.update();
const records = data.getAllObjectInfo();
for (const mesh of meshes) {
  const meshRecords = records.filter(({ object }) => object === mesh);
  assert.ok(meshRecords.length > 0);
  let triangles = 0;
  for (const record of meshRecords) {
    assert.ok(record.visible, `${mesh.name || mesh.type} must be visible to the tracer`);
    triangles += record.primitiveCount;
    assert.equal(data.getMaterial(record), mesh.material);
  }
  assert.equal(triangles, mesh.geometry.index.count / 3);
}
data.dispose();
console.log('PASS: chair meshes retain their triangles and materials in the path tracer');
