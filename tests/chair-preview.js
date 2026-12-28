import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSoloPlus } from '../src/scene/models/solo-plus.js';
import { createReadingChair } from '../src/scene/models/reading-chair.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#f8f8f6');
const params = new URLSearchParams(location.search);
const solo = params.get('chair') !== 'reading';
const picker = document.querySelector('select');
picker.value = solo ? 'solo' : 'reading';
picker.onchange = () => {
  params.set('chair',picker.value);
  location.search = params;
};
const chair = solo ? createSoloPlus() : createReadingChair();
scene.add(chair);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200,200), new THREE.MeshStandardMaterial({color:'#f8f8f6',roughness:1}));
floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; scene.add(floor);
scene.add(new THREE.HemisphereLight('#ffffff','#b8ae9f',2));
const light = new THREE.DirectionalLight('#fff9ec',3); light.position.set(-3,5,4); light.castShadow=true;
light.shadow.mapSize.set(2048,2048); light.shadow.camera.left=-2; light.shadow.camera.right=2; light.shadow.camera.top=2; light.shadow.camera.bottom=-2;
light.shadow.normalBias=.003; light.shadow.radius=5; scene.add(light);
const fill = new THREE.DirectionalLight('#f3f3f2',1.5); fill.position.set(4,3,-2); scene.add(fill);
const camera = new THREE.PerspectiveCamera(32,innerWidth/innerHeight,.1,100);
function fitCamera() {
  camera.aspect = innerWidth / innerHeight;
  camera.zoom = solo ? Math.min(1, camera.aspect / 1.08) : 1;
  camera.updateProjectionMatrix();
}
fitCamera();
const controls = new OrbitControls(camera, renderer.domElement); controls.target.set(0,.45,solo ? .24 : -.04);
const views = solo ? { front:[-1.85,1.22,2.52], rear:[-1.72,1.13,-2.16], side:[-3,.68,.24] } : { front:[1.02,1.02,2.8], rear:[-1.45,1.08,-2.55], side:[2.72,.86,0] };
function setView(name) { params.set("view",name); camera.position.set(...views[name]); controls.update(); }
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>setView(button.dataset.view));
setView(Object.hasOwn(views, params.get('view')) ? params.get('view') : 'front');
let gpuRenderer, tracer, realistic=false, initializing=false;
const status=document.querySelector('#status'), lighting=document.querySelector('#lighting');
controls.addEventListener('change',()=>{if(tracer && realistic)tracer.updateCamera();});
function showRealistic(value) {
  realistic=value;
  lighting.setAttribute('aria-pressed',String(value));
  lighting.textContent=value?'Fast lighting':'Realistic lighting';
  renderer.domElement.hidden=value;
  if(gpuRenderer)gpuRenderer.domElement.hidden=!value;
  light.intensity=value ? .5 : 3;
  fill.intensity=value ? .5 : 1.5;
  scene.environmentIntensity=value ? .75 : 1;
}
lighting.onclick=async()=>{
  if(initializing)return;
  if(realistic){showRealistic(false);status.textContent='';return;}
  if(tracer){showRealistic(true);tracer.updateLights();tracer.updateEnvironment();tracer.updateCamera();return;}
  initializing=true; status.textContent='Preparing…';
  try {
    if(!navigator.gpu)throw new Error('Realistic lighting requires WebGPU.');
    const [{ WebGPURenderer }, { WebGPUPathTracer }, { GradientEquirectTexture }] = await Promise.all([
      import('three/webgpu'), import('three-gpu-pathtracer/webgpu'), import('three-gpu-pathtracer'),
    ]);
    gpuRenderer=new WebGPURenderer({ antialias:false, trackTimestamp:true });
    await gpuRenderer.init();
    if(!gpuRenderer.backend.isWebGPUBackend)throw new Error('Unable to initialize WebGPU.');
    gpuRenderer.setSize(innerWidth,innerHeight);
    gpuRenderer.toneMapping=THREE.ACESFilmicToneMapping;
    const sky=new GradientEquirectTexture(128); sky.topColor.set('#edf2f5'); sky.bottomColor.set('#d6d0c3'); sky.update();
    scene.environment=sky;
    light.intensity=fill.intensity=.5;
    scene.environmentIntensity=.75;
    tracer=new WebGPUPathTracer(gpuRenderer);
    tracer.adaptiveFrameBudget=gpuRenderer.hasFeature('timestamp-query');
    tracer.renderScale=.7;
    tracer.maxBounces=3;
    tracer.maxSamples=48;
    await tracer.setScene(scene,camera);
    document.body.appendChild(gpuRenderer.domElement);
    showRealistic(true);
  } catch(error) {
    console.error(error);
    scene.environment?.dispose();
    scene.environment=null;
    tracer?.dispose();
    gpuRenderer?.dispose();
    gpuRenderer=tracer=undefined;
    showRealistic(false);
    status.textContent='Realistic lighting unavailable';
  } finally {initializing=false;}
};
addEventListener('resize',()=>{fitCamera();renderer.setSize(innerWidth,innerHeight);gpuRenderer?.setSize(innerWidth,innerHeight);if(tracer && !initializing)tracer.updateCamera();});
renderer.setAnimationLoop(()=>{
  if(realistic && tracer && !initializing){
    tracer.renderSample();
    status.textContent=tracer.complete?'Ready':'Refining lighting…';
  } else renderer.render(scene,camera);
});
