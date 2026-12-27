import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const SKY_YAW = 1.76;          // turns the mountains to face the camera
const PLAYER_X = 5.5;          // half the distance between the fighters

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 2.4, 0);
controls.enablePan = false;
controls.enableDamping = true;
controls.minPolarAngle = 1.35;
controls.maxPolarAngle = 1.6;
controls.minAzimuthAngle = -0.6;
controls.maxAzimuthAngle = 0.6;

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  // Pull back on narrow (phone) screens so both fighters stay visible.
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const distance = Math.max(11.5, (PLAYER_X + 1.5) / (Math.tan(halfFov) * camera.aspect));
  camera.position.set(0, 2.4, distance);
  controls.minDistance = distance * 0.6;
  controls.maxDistance = distance * 1.2;
  controls.update();
}
addEventListener('resize', resize);
resize();

const gltf = new GLTFLoader();
const [sky, hdr, soldier, boulder, mossRocks, grass] = await Promise.all([
  new THREE.TextureLoader().loadAsync('assets/sky.jpg'),
  new HDRLoader().loadAsync('assets/sky.hdr'),
  gltf.loadAsync('assets/soldier.glb'),
  gltf.loadAsync('assets/boulder_01/boulder_01.gltf'),
  gltf.loadAsync('assets/rock_moss_set_01/rock_moss_set_01.gltf'),
  gltf.loadAsync('assets/grass_medium_01/grass_medium_01.gltf'),
]).catch((error) => {
  document.getElementById('loading').textContent = 'Could not load the arena. Please reload.';
  throw error;
});

// Sky photo, projected so its ground becomes a flat floor.
sky.colorSpace = THREE.SRGBColorSpace;
sky.anisotropy = renderer.capabilities.getMaxAnisotropy();
const skybox = new GroundedSkybox(sky, 2.5, 90);
skybox.position.y = 2.49;
skybox.rotation.y = SKY_YAW;
skybox.material.toneMapped = false;
scene.add(skybox);

// The HDR version of the same sky lights the models.
hdr.mapping = THREE.EquirectangularReflectionMapping;
scene.environment = hdr;
scene.environmentRotation.y = SKY_YAW;

// Aim the sun light from the brightest pixel of the sky, so shadows match the photo.
function sunDirection({ data, width, height }) {
  let best = 0, at = 0;
  for (let i = 0; i < width * height; i++) {
    const light = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]; // half floats stay ordered
    if (light > best) { best = light; at = i; }
  }
  const phi = ((at % width) / width - 0.5) * Math.PI * 2;
  const lat = (0.5 - Math.floor(at / width) / height) * Math.PI;
  return new THREE.Vector3(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi))
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), SKY_YAW);
}

const sun = new THREE.DirectionalLight(0xfff0d8, 2.5);
sun.position.copy(sunDirection(hdr.image)).multiplyScalar(30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 70 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const fill = new THREE.DirectionalLight(0xdbe8ff, 0.9);
fill.position.set(-3, 5, 10);
scene.add(fill);

const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.4 }));
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

// Fixed random numbers, so the arena looks the same on every load.
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function place(source, x, z, size, turn) {
  const model = source.clone();
  model.position.set(0, 0, 0);
  const box = new THREE.Box3().setFromObject(model);
  const dims = box.getSize(new THREE.Vector3());
  const scale = size / Math.max(dims.x, dims.y, dims.z);
  const holder = new THREE.Group();
  model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  holder.add(model);
  holder.scale.setScalar(scale);
  holder.position.set(x, -0.03, z);
  holder.rotation.y = turn;
  holder.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  scene.add(holder);
}

place(boulder.scene, -10, -5, 2.6, 0.4);
place(boulder.scene, 10.5, -7, 3.4, 2.5);
place(boulder.scene, 8.5, 2.5, 1.1, 4);
const stones = mossRocks.scene.children;
for (let i = 0; i < 22; i++) {
  const x = (random() - 0.5) * 26, z = -2 - random() * 9;
  place(stones[i % stones.length], x, z, 0.25 + random() * 0.6, random() * 6.3);
}

const tufts = grass.scene.children;
grass.scene.traverse((o) => {
  if (!o.isMesh) return;
  o.material.side = THREE.DoubleSide;
  o.material.color.setRGB(1.8, 2.2, 1.3); // lift the blades to match the photo
});
for (let i = 0; i < 260; i++) {
  const x = (random() - 0.5) * 28, z = (random() - 0.6) * 18;
  if (Math.abs(z) < 1.2 && Math.abs(x) < PLAYER_X + 1) continue; // keep the firing lane clear
  place(tufts[i % tufts.length], x, z, 0.25 + random() * 0.35, random() * 6.3);
}

const mixers = [];
function addFighter(x, color) {
  const fighter = SkeletonUtils.clone(soldier.scene);
  fighter.position.x = x;
  fighter.rotation.y = Math.sign(x) * Math.PI / 2; // face the opponent
  fighter.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    o.material.color.lerp(new THREE.Color(color), 0.35);
  });
  scene.add(fighter);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.6, 0.72, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.02, 0);
  scene.add(ring);

  const mixer = new THREE.AnimationMixer(fighter);
  mixer.clipAction(THREE.AnimationClip.findByName(soldier.animations, 'Idle')).play();
  mixers.push(mixer);
  return mixer;
}
addFighter(-PLAYER_X, 0x2f8cff);
addFighter(PLAYER_X, 0xff4438).update(1.3); // offset so they don't breathe in sync

document.getElementById('loading').remove();

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  mixers.forEach((m) => m.update(dt));
  controls.update();
  renderer.render(scene, camera);
});
