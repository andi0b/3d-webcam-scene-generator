import * as THREE from 'three';
import { deskBulb2900K, deskLight2900K } from '../light-colors.js';
import { cylinder, roundedBox, sphere, torus } from '../primitives.js';

function addArm(group, from, to, finish, radius = .011) {
  const start = new THREE.Vector3(...from), end = new THREE.Vector3(...to);
  const direction = new THREE.Vector3().subVectors(end, start);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 12);
  const mesh = new THREE.Mesh(geometry, finish);
  mesh.position.copy(start).add(end).multiplyScalar(.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  group.add(mesh);
}

// A banker's lamp: a green glass half-cylinder shade on a turned brass stem.
// The shade reads as the glowing element; the bulb under it carries the heat.
export function createBankerLamp() {
  const group = new THREE.Group();
  group.name = 'banker-lamp';
  const brass = new THREE.MeshStandardMaterial({ color: '#a3814e', metalness: .85, roughness: .32 });
  const glass = new THREE.MeshStandardMaterial({
    color: '#2a4d3e', roughness: .3, metalness: .08, emissive: '#59a272', emissiveIntensity: 0, side: THREE.DoubleSide,
  });
  const bulb = new THREE.MeshStandardMaterial({ color: '#77716b', emissive: deskBulb2900K, emissiveIntensity: 0 });

  // A stacked plinth, a collar and the tall stem, capped by a joint ball.
  cylinder(group, [.095, .105, .02], [0, .01, 0], brass);
  cylinder(group, [.07, .078, .018], [0, .029, 0], brass);
  torus(group, .03, .006, [0, .044, 0], brass);
  cylinder(group, [.013, .019, .155], [0, .128, 0], brass);
  sphere(group, .022, [0, .215, 0], brass);

  const shadeCenterX = -.06;
  const shadeY = .33;
  const shadeRadius = .12;
  const shadeLength = .36;
  // The arm leans out so the shade hangs just clear of the stem.
  addArm(group, [0, .215, 0], [shadeCenterX, shadeY + shadeRadius - .01, 0], brass);
  // A finial knob peaks above the glass where the arm meets the shade.
  sphere(group, .016, [shadeCenterX, shadeY + shadeRadius + .012, 0], brass);

  // Half-cylinder shell over the lamp axis: build it around Y, tip it flat,
  // then raise it so the two straight rim edges sit at the shade height.
  const shade = new THREE.CylinderGeometry(shadeRadius, shadeRadius, shadeLength, 48, 1, true, 0, Math.PI);
  shade.rotateZ(Math.PI / 2);
  shade.translate(shadeCenterX, shadeY, 0);
  const shell = new THREE.Mesh(shade, glass);
  shell.castShadow = true;
  group.add(shell);
  // Close the round ends so the glass reads as a solid green dome.
  for (const side of [-1, 1]) {
    const cap = new THREE.CircleGeometry(shadeRadius, 24, 0, Math.PI);
    cap.rotateY(Math.PI / 2);
    cap.translate(shadeCenterX + side * shadeLength / 2, shadeY, 0);
    const end = new THREE.Mesh(cap, glass);
    end.castShadow = true;
    group.add(end);
  }
  // Brass bands dress the two straight rim edges.
  roundedBox(group, [shadeLength + .01, .007, .008], [shadeCenterX, shadeY, shadeRadius], brass);
  roundedBox(group, [shadeLength + .01, .007, .008], [shadeCenterX, shadeY, -shadeRadius], brass);

  // The bulb glows up inside the shade's cavity, just visible below the rim.
  sphere(group, .03, [shadeCenterX, shadeY + .02, 0], bulb).castShadow = false;

  // A long soft pool falls along the shade's length, toward the room.
  const light = new THREE.RectAreaLight(deskLight2900K, 0, .32, .15);
  light.position.set(shadeCenterX - .04, shadeY - .03, 0);
  light.lookAt(shadeCenterX - .28, .02, .08);
  group.add(light);

  // Sized to hold its own next to the tall Poise on the sideboard; the
  // emitter area scales with the lamp since lights ignore group scale.
  const scale = 1.25;
  group.scale.setScalar(scale);
  light.width *= scale;
  light.height *= scale;

  return {
    group, light,
    bulb,
    lightIntensity: 85,
    bulbs: [{ material: glass, onColor: '#3f7054', onIntensity: .3, offColor: '#2a4d3e' }],
  };
}
