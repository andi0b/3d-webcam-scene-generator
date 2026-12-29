import * as THREE from 'three';
import { deskLight2900K } from '../light-colors.js';
import { cylinder, material } from '../primitives.js';

function turn(parent, name, profile, finish, y = 0) {
  const mesh = new THREE.Mesh(
    new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 72),
    finish,
  );
  mesh.name = name;
  mesh.position.y = y;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createHaloLamp() {
  const group = new THREE.Group();
  group.name = 'halo-lamp';
  const graphite = material('#252729', .36, .42);
  const hardware = material('#484b4f', .38, .56);
  const rubber = material('#1b1b1c');
  const opal = new THREE.MeshStandardMaterial({
    color: '#e5ddd0', roughness: .36, emissive: '#ffce91', emissiveIntensity: 0,
  });

  cylinder(group, [.110, .110, .004], [0, .002, 0], rubber);
  turn(group, 'halo-plinth', [
    [0, .003], [.117, .003], [.120, .006], [.120, .015], [.117, .019], [0, .019],
  ], graphite);
  cylinder(group, [.007, .007, .002], [.028, .0195, .069], hardware);

  const pivot = new THREE.Vector3(0, .411, 0);
  const shaftFoot = .017;
  const stem = cylinder(group, [.008, .010, pivot.y - shaftFoot], [0, (pivot.y + shaftFoot) / 2, 0], graphite);
  stem.name = 'halo-stem';

  const normal = new THREE.Vector3(-.21, 1, -.24).normalize();
  const hingeAxis = new THREE.Vector3(-normal.z, 0, normal.x).normalize();
  const hinge = cylinder(group, [.009, .009, .018], pivot.toArray(), hardware);
  hinge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), hingeAxis);

  const head = new THREE.Group();
  head.name = 'halo-head';
  head.position.copy(pivot);
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  group.add(head);

  // Offset the ring so the pivot meets its back rim and leaves the aperture clear.
  const ring = new THREE.Group();
  ring.position.set(.091, .009, .104);
  head.add(ring);
  turn(ring, 'halo-housing', [
    [.149, -.004], [.151, -.002], [.151, .004], [.148, .007],
    [.125, .007], [.122, .004], [.122, -.003], [.124, -.004], [.149, -.004],
  ], graphite);
  turn(ring, 'halo-diffuser', [
    [.149, -.003], [.124, -.003], [.124, -.007], [.127, -.010],
    [.146, -.010], [.149, -.007], [.149, -.003],
  ], opal).castShadow = false;
  const upperOpal = opal.clone();
  turn(ring, 'halo-upper-diffuser', [
    [.143, .006], [.143, .0075], [.142, .0085], [.131, .0085], [.130, .0075], [.130, .006], [.143, .006],
  ], upperOpal).castShadow = false;

  const scale = 1.15;
  group.scale.setScalar(scale);
  const light = new THREE.RectAreaLight(deskLight2900K, 0, .20 * scale, .20 * scale);
  light.position.set(0, -.024, 0);
  light.rotation.x = -Math.PI / 2;
  const uplight = new THREE.RectAreaLight(deskLight2900K, 0, light.width, light.height);
  uplight.name = 'halo-uplight';
  uplight.position.set(0, .014, 0);
  uplight.rotation.x = Math.PI / 2;
  ring.add(light, uplight);

  return {
    group, light,
    bulb: opal,
    lightIntensity: 55,
    extraLights: [{ light: uplight, intensity: 28 }],
    bulbLighting: { onColor: '#fdf3e3', onIntensity: 1.45, offColor: '#e5ddd0' },
    bulbs: [{ material: upperOpal, onColor: '#fdf3e3', onIntensity: .85, offColor: '#e5ddd0' }],
  };
}
