import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { setDeskLampPowered } from '../src/scene/desk-lamp-lighting.js';
import { createDeskLamp } from '../src/scene/models/desk-lamp.js';
import { createHaloLamp } from '../src/scene/models/halo-lamp.js';
import { createBankerLamp } from '../src/scene/models/banker-lamp.js';
import { material } from '../src/scene/primitives.js';

RectAreaLightUniformsLib.init();
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#f8f8f6');
const params = new URLSearchParams(location.search);
const lamps = { poise: () => createDeskLamp(material('#34322c')), halo: createHaloLamp, banker: createBankerLamp };
const kind = Object.hasOwn(lamps, params.get('lamp')) ? params.get('lamp') : 'poise';
const picker = document.querySelector('select');
picker.value = kind;
picker.onchange = () => {
  params.set('lamp', picker.value);
  location.search = params;
};
const lamp = lamps[kind]();
scene.add(lamp.group);

let lit = true;
setDeskLampPowered(lamp, lit);
const glow = document.querySelector('#glow');
glow.onclick = () => {
  lit = !lit;
  glow.setAttribute('aria-pressed', String(lit));
  glow.textContent = lit ? 'Glow' : 'Dark';
  setDeskLampPowered(lamp, lit);
};

const floor = new THREE.Mesh(new THREE.PlaneGeometry(200,200), new THREE.MeshStandardMaterial({color:'#f8f8f6',roughness:1}));
floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; scene.add(floor);
scene.add(new THREE.HemisphereLight('#ffffff','#b8ae9f',2));
const light = new THREE.DirectionalLight('#fff9ec',3); light.position.set(-3,5,4); light.castShadow=true;
light.shadow.mapSize.set(2048,2048); light.shadow.camera.left=-1; light.shadow.camera.right=1; light.shadow.camera.top=1; light.shadow.camera.bottom=-1;
light.shadow.normalBias=.003; light.shadow.radius=5; scene.add(light);
const fill = new THREE.DirectionalLight('#f3f3f2',1.5); fill.position.set(4,3,-2); scene.add(fill);
const camera = new THREE.PerspectiveCamera(32,innerWidth/innerHeight,.01,100);
const targets = { poise:[0,.48,0], halo:[.06,.31,.06], banker:[0,.3,0] };
const views = {
  poise: { front:[.42,.82,1.85], side:[1.85,.78,0], rear:[-.42,.82,-1.85] },
  halo: { front:[.54,.35,1.29], side:[1.38,.36,.06], rear:[-.42,.62,-1.15] },
  banker: { front:[.1,.5,1.25], side:[1.25,.5,0], rear:[0,.5,-1.25] },
};
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...targets[kind]);
function setView(name) { params.set('view',name); camera.position.set(...views[kind][name]); controls.update(); }
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>setView(button.dataset.view));
setView(Object.hasOwn(views[kind], params.get('view')) ? params.get('view') : 'front');
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
renderer.setAnimationLoop(()=>renderer.render(scene,camera));
