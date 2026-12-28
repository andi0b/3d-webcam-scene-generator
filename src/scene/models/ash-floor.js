import * as THREE from 'three';
import { randomSource } from '../random-source.js';

import { FLOOR_TOP } from '../../camera-geometry.js';
export { FLOOR_TOP } from '../../camera-geometry.js';

export function createAshFloor(loadSurface) {
  const material = new THREE.MeshStandardMaterial({ roughness: .52 });
  loadSurface(material, 'white-ash.webp', .5, [185, 167, 143]);
  const positions = [], uvs = [], indices = [];
  const random = randomSource(8619);
  const jointRandom = randomSource(1937);
  const width = .283, bevel = .0015;
  const grainWidth = .10, margin = .012;
  const minZ = -3, maxZ = 3;
  const boardLength = 1.5, minimumOffcut = .28;
  const jointVariation = .075;
  const minimumPhaseShift = .35 + 2 * jointVariation;
  let jointOffset = 0;
  for (let row = 0; row < 25; row++) {
    const centerX = -3.24 + row * .285;
    // Reserve room for variation on both rows so adjacent joints stay
    // at least 35 cm apart, even across the end of the board-length cycle.
    const phaseShift = minimumPhaseShift + jointRandom() * (boardLength - 2 * minimumPhaseShift);
    jointOffset = (jointOffset + phaseShift) % boardLength;
    let z = minZ;
    for (let joint = 0; z < maxZ; joint++) {
      const variation = (jointRandom() * 2 - 1) * jointVariation;
      const jointZ = minZ + jointOffset + joint * boardLength + variation;
      if (jointZ < minZ + minimumOffcut) continue;
      const endZ = jointZ > maxZ - minimumOffcut ? maxZ : jointZ;
      const depth = endZ - z;
      const grainLength = depth / 2.1;
      const uStart = margin + random() * (1 - grainWidth - 2 * margin);
      const vStart = margin + random() * (1 - grainLength - 2 * margin);
      const reverse = random() < .5;
      const halfX = width / 2, halfZ = (depth - .002) / 2;
      const centerZ = z + depth / 2;

      // One top and four bevels. The room's solid subfloor closes each joint.
      function corners(inset, y) {
        const x = halfX - inset, z = halfZ - inset;
        return [[-x,y,-z], [-x,y,z], [x,y,z], [x,y,-z]];
      }
      function quad(points) {
        const start = positions.length / 3;
        for (const [x,y,localZ] of points) {
          positions.push(centerX+x, y, centerZ+localZ);
          const u = .5 + x/width, v = .5 - localZ/(2*halfZ);
          uvs.push(uStart + (reverse ? 1-u : u)*grainWidth,
            vStart + (reverse ? 1-v : v)*grainLength);
        }
        indices.push(start,start+1,start+2, start,start+2,start+3);
      }
      const top = corners(bevel, FLOOR_TOP);
      const rim = corners(0, FLOOR_TOP - .004);
      quad(top);
      for (let edge=0; edge<4; edge++) {
        const next = (edge + 1) % 4;
        quad([top[edge], rim[edge], rim[next], top[next]]);
      }
      z = endZ;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const floor = new THREE.Mesh(geometry, material);
  floor.name = 'ash-floor';
  floor.receiveShadow = true;
  return floor;
}
