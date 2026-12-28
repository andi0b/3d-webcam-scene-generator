import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setCommonAttributes } from 'three-gpu-pathtracer/src/core/utils/GeometryPreparationUtils.js';
import { PathtracerBVHComputeData } from 'three-gpu-pathtracer/src/webgpu/nodes/PathtracerBVHComputeData.js';
import { createReliefMesh } from '../src/scene/models/mountain-relief.js';

const scene = new THREE.Scene();
scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
const relief = createReliefMesh(2, 1);
relief.position.set(1, 2, -2);
scene.add(relief);
scene.updateMatrixWorld(true);
scene.traverse(object => {
  if (object.isMesh) setCommonAttributes(object.geometry, ['normal', 'tangent']);
});
const data = new PathtracerBVHComputeData(scene, { getMaterialIndex: () => 0 });
await data.update();
const record = data.getAllObjectInfo().find(({ object }) => object === relief);
assert.ok(record?.visible);
assert.ok(relief.material.vertexColors);
const { stride, members } = data.attributeLayout;
const color = members.find(({ name }) => name === 'color');
assert.ok(color, 'The path tracer must pack vertex colors');
const packed = data.storage.geometry.proxyNode.value.array;
const halfFloats = new Uint16Array(packed.buffer, packed.byteOffset, packed.byteLength / 2);
const count = relief.geometry.attributes.position.count;
let coloredVertices = 0;
for (let i = 0; i < count; i++) {
  const offset = (record.attributesOffset + color.offset + i * stride) * 2;
  assert.equal(THREE.DataUtils.fromHalfFloat(halfFloats[offset + 3]), 1, 'All relief vertices must be opaque');
  for (let channel = 0; channel < 3; channel++) {
    const value = THREE.DataUtils.fromHalfFloat(halfFloats[offset + channel]);
    assert.ok(Number.isFinite(value) && value > 0, 'The path tracer must preserve nonblack relief colors');
  }
  if (THREE.DataUtils.fromHalfFloat(halfFloats[offset]) < .9) coloredVertices++;
}
assert.ok(coloredVertices > 30000, 'The relief must retain its colored vertices');
data.dispose();
console.log(`PASS: ${coloredVertices} relief vertices retain their colors in the path tracer`);
