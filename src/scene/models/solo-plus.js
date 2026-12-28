import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createNormalTexture } from '../../surface-normals.js';
import { createBirchFinish } from '../surface-textures.js';

// The fabric wraps over the nose and under the cushion. Each side panel
// sits inside a narrow welt following the full longitudinal profile.
function cushion(group, material, welt, width, length, thickness, crown, place) {
  const w = width/2, l = length/2, h = thickness/2;
  const geometry = new THREE.BoxGeometry(width, thickness, length, 32, 16, 56);
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const shell = mergeVertices(geometry);
  const position = shell.attributes.position;
  const uv = [];
  const edge = .012;
  const roll = h * 1.16;
  const flat = l - roll;
  const bottom = .009;

  // Rounded upper corners with a much tighter return underneath.
  function profile(y,z,inset) {
    const sign = Math.sign(z);
    const radius = y > h-roll ? roll : bottom;
    const cy = Math.max(bottom-h, Math.min(h-roll,y));
    const dz = Math.max(0, Math.abs(z) - (l-radius));
    const dy = y-cy;
    const scale = (radius-inset) / (Math.hypot(dy,dz) || 1);
    return [cy + dy*scale, sign*(Math.min(Math.abs(z),l-radius) + dz*scale)];
  }

  for (let i=0; i<position.count; i++) {
    const x = w*Math.sin(position.getX(i)/w*Math.PI/2);
    const z = l*Math.sin(position.getZ(i)/l*Math.PI/2);
    const y = position.getY(i);
    const side = Math.abs(x) > w-.00001;
    const t = Math.max(0,(Math.abs(x)-w+edge)/edge);
    const inset = .007*(1-Math.sqrt(Math.max(0,1-t*t)));
    // Map interior panel vertices along rays to the same curved boundary
    // as the wrap. Keep the centre slightly proud of the stitched edge.
    const r = side ? Math.max(Math.abs(y/h),Math.abs(z/l),1e-6) : 1;
    const [rimY,rimZ] = profile(y/r,z/r,inset);
    const pz = r*rimZ;
    let py = r*rimY;
    const panelX = side ? Math.sign(x)*.002*(1-r*r) : 0;
    const fullness = (1-(x/w)**2) * Math.max(0,1-(pz/flat)**2);
    py += crown * fullness * Math.max(0,py/h);
    const p = place(x+panelX,py,pz);
    position.setXYZ(i,p.x,p.y,p.z);
    uv.push((x+py*.45)*11,(pz+py*.45)*11);
  }
  shell.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  shell.computeVertexNormals();
  group.add(new THREE.Mesh(shell,material));

  for (const sign of [-1,1]) {
    const path = [];
    for (const dir of [1,-1]) {
      for (let i=0;i<64;i++) {
        const [y,z] = profile(dir*h, dir*l*Math.sin((i/64-.5)*Math.PI),.007);
        path.push(place(sign*w,y,z));
      }
      for (let i=0;i<16;i++) {
        const [y,z] = profile(dir*h*(1-i/8),dir*l,.007);
        path.push(place(sign*w,y,z));
      }
    }
    const seam = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path,true),320,.0016,8,true);
    group.add(new THREE.Mesh(seam,welt));
  }
}

export function createSoloPlus(birch = createBirchFinish()) {
  const chair = new THREE.Group();
  chair.name = 'solo-plus';
  const stool = new THREE.Group();
  stool.name = 'solo-footstool';
  stool.position.z = .70;
  chair.add(stool);
  const wood = birch.clone();
  wood.color.set('#714644');
  const weave = createNormalTexture(128, 128, (x,y) =>
    Math.sin(x*Math.PI/2) * Math.sin(y*Math.PI/2), .36);
  const fabric = new THREE.MeshPhysicalMaterial({
    color:'#ce3438', roughness:.88, normalMap:weave,
    sheen:.38, sheenColor:'#f69a91', sheenRoughness:.85
  });
  const welt = new THREE.MeshStandardMaterial({color:'#ad252b', roughness:.78});
  const bronze = new THREE.MeshStandardMaterial({color:'#52332c', metalness:.45, roughness:.45});

  function rail(parent, from, to, width, depth) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const geometry = new RoundedBoxGeometry(width, a.distanceTo(b), depth, 2, .002);
    const bar = new THREE.Mesh(geometry, wood);
    bar.position.lerpVectors(a,b,.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), b.sub(a).normalize());
    parent.add(bar);
  }

  // Draw each side in the Z/Y plane. A continuous outline keeps the mitres
  // flush, including the angled joints where the legs meet the seat rail.
  function sideFrame(parent, x, outline, opening) {
    const points = pairs => pairs.map(([z,y]) => new THREE.Vector2(z,y));
    const shape = new THREE.Shape(points(outline));
    if (opening) shape.holes.push(new THREE.Path(points(opening)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth:.032, bevelThickness:.001, bevelSize:.001, bevelSegments:3
    });
    geometry.translate(0,0,-.016);
    geometry.rotateY(-Math.PI/2);
    const frame = new THREE.Mesh(geometry,wood);
    frame.position.x = x;
    parent.add(frame);
  }

  for (const sign of [-1,1]) {
    const x = sign*.316;
    sideFrame(chair,x,[
      [-.412,.001],[-.089,.622],[-.337,.634],[-.337,.659],
      [.322,.629],[.356,.001],[.325,.001],[.306,.341],
      [-.228,.271],[-.369,.001]
    ],[
      [-.207,.310],[.304,.377],[.292,.605],[-.046,.620]
    ]);
    for (const [y,z] of [[.645,-.309],[.45,-.156],[.294,-.237]]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(.005,.005,.0345,20), bronze);
      pin.rotation.z = Math.PI/2;
      pin.position.set(x,y,z);
      chair.add(pin);
    }

    // The side rails overlap the lower edge of the inset cushion.
    sideFrame(stool,sign*.267,[
      [-.252,.001],[-.218,.365],[.218,.365],[.252,.001],
      [.217,.001],[.186,.329],[-.186,.329],[-.217,.001]
    ]);
    rail(stool,[-.25,.347,sign*.202],[.25,.347,sign*.202],.038,.034);
  }
  rail(chair,[-.299,.45,-.156],[.299,.45,-.156],.025,.025);
  for (const z of [-.155,.27]) {
    rail(chair,[-.299,.311+.131*z,z],[.299,.311+.131*z,z],.034,.036);
  }
  cushion(chair,fabric,welt,.595,.567,.072,.009,(x,y,z) =>
    new THREE.Vector3(x, .373 + y*.991 + z*.13, .078 + z*.991 - y*.13));
  // Fit the cushion and its welt inside the 500 mm gap between the rails.
  // The rolled ends extend beyond the frame along the front–back axis.
  cushion(stool,fabric,welt,.494,.520,.058,.007,(x,y,z) => new THREE.Vector3(x,.374+y,z));
  cushion(chair,fabric,welt,.598,.545,.059,.006,(x,y,z) => {
    const s = .2725 - z;
    const bend = s - .274;
    const upper = (bend + Math.hypot(bend,.024))/2;
    const blend = (1 + bend/Math.hypot(bend,.024))/2;
    const rise = .764 + .185*blend, rake = .645 - .33*blend;
    return new THREE.Vector3(x, .43 + .764*s + .185*upper + rake*y,
      -.144 - .645*s + .33*upper + rise*y);
  });
  chair.traverse(part => {
    if (part.isMesh) part.castShadow = part.receiveShadow = true;
  });
  return chair;
}
