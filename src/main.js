import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPad } from './pad.js';
import { buildShape } from './shapes.js';
import { createAim } from './aim.js';
import { createEffects } from './effects.js';

const SKY_YAW = 1.76;          // turns the mountains to face the camera
const PLAYER_X = 5.5;          // half the distance between the fighters

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const events = new RAPIER.EventQueue(true);
const ground = world.createCollider(RAPIER.ColliderDesc.cuboid(60, 1, 60).setTranslation(0, -1, 0).setFriction(0.8)
  .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS));
const fighters = new Map(); // collider handle -> fighter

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
  fighter.rotation.y = Math.sign(x) * Math.PI / 2; // face the opponent
  fighter.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    o.material.color.lerp(new THREE.Color(color), 0.35);
  });
  const stand = new THREE.Group(); // moves and tilts when the fighter is hit
  stand.position.x = x;
  stand.add(fighter);
  scene.add(stand);
  // Solid body, so drawn objects cannot pass through the fighter.
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.35).setTranslation(x, 0.9, 0)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS));
  fighters.set(collider.handle, { stand, home: x, offset: 0, speed: 0, name: x < 0 ? 'Player 1' : 'Player 2' });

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

// --- Turns, drawing and falling objects ---
const PLAYERS = [
  { name: 'Player 1', side: -1, color: 0x2f8cff, css: '#5fd0ff' },
  { name: 'Player 2', side: 1, color: 0xff4438, css: '#ff8a5c' },
];
const MAX_OBJECTS = 12; // oldest objects are removed to keep the game smooth
const objects = [];
const ui = Object.fromEntries(['pad', 'turn', 'draw', 'cancel', 'clear', 'create', 'keep'].map((id) => [id, document.getElementById(id)]));
let turn = 0;

const pad = createPad(ui.pad, (strokes) => { ui.create.disabled = ui.clear.disabled = !strokes.length; });

function say(text) {
  ui.turn.textContent = text;
  ui.turn.style.color = PLAYERS[turn].css;
}

const effects = createEffects(scene);
const aim = createAim(renderer.domElement, scene, throwObject);
let held = null;      // object waiting to be thrown
let flight = null;    // seconds since the last throw, while things are still moving

function setMode(mode) { // 'ready', 'drawing', 'aiming' or 'moving'
  const drawing = mode === 'drawing';
  ui.pad.hidden = ui.cancel.hidden = ui.clear.hidden = ui.create.hidden = !drawing;
  ui.draw.hidden = mode !== 'ready';
  ui.keep.hidden = mode !== 'aiming';
  controls.enabled = mode === 'ready' || mode === 'moving';
}

function nextTurn() {
  turn = 1 - turn;
  setMode('ready');
  say(`${PLAYERS[turn].name}, your turn`);
}

function removeObject(object) {
  scene.remove(object.mesh);
  object.mesh.children.forEach((child) => child.geometry.dispose());
  object.mesh.children[0].material.dispose();
  world.removeRigidBody(object.body);
  objects.splice(objects.indexOf(object), 1);
}

function createObject() {
  const player = PLAYERS[turn];
  const shape = buildShape(pad.strokes, Math.min(innerWidth, innerHeight));
  if (!shape) return say('That is too small. Draw something bigger.');

  const material = new THREE.MeshStandardMaterial({
    color: player.color, metalness: 0.6, roughness: 0.3, emissive: player.color, emissiveIntensity: 0.08,
  });
  const mesh = new THREE.Group();
  for (const geometry of shape.geometries) {
    const part = new THREE.Mesh(geometry, material);
    part.castShadow = part.receiveShadow = true;
    mesh.add(part);
  }
  const halfHeight = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).y / 2;
  mesh.position.set(player.side * (PLAYER_X - 1), halfHeight + 1.9, 0); // above the fighter's head height
  scene.add(mesh);
  held = { mesh, colliders: shape.colliders, halfHeight };

  pad.clear();
  setMode('aiming');
  aim.begin(mesh.position);
  say(`${player.name}: drag back and release to throw`);
}

// Gives the held object a physics body, so it starts to move.
function release(velocity, spin) {
  const { mesh, colliders } = held;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(mesh.position.x, mesh.position.y, 0)
    .setLinvel(velocity.x, velocity.y, 0)
    .setAngvel({ x: 0, y: 0, z: spin })
    .setCcdEnabled(true));
  const handles = colliders.map((collider) => world.createCollider(collider, body).handle);
  body.recomputeMassPropertiesFromColliders();
  objects.push({ mesh, body, handles, speed: 0, hit: new Set() });
  if (objects.length > MAX_OBJECTS) removeObject(objects[0]);
  held = null;
  aim.end();
  setMode('moving');
  flight = 0;
  return Math.max(1, Math.round(body.mass()));
}

function throwObject(velocity) {
  const kg = release(velocity, -velocity.x * 0.25);
  say(`${PLAYERS[turn].name} threw ${kg} kg!`);
}

function keepAsShield() {
  held.mesh.position.set(PLAYERS[turn].side * (PLAYER_X - 2), held.halfHeight + 0.1, 0);
  // If something already lies there, set the shield down on top of it, not inside it.
  const space = new THREE.Box3().setFromObject(held.mesh);
  for (const { mesh } of objects) {
    const other = new THREE.Box3().setFromObject(mesh);
    if (other.min.x < space.max.x && other.max.x > space.min.x) {
      held.mesh.position.y = Math.max(held.mesh.position.y, other.max.y + held.halfHeight + 0.1);
    }
  }
  release(new THREE.Vector3(), 0);
  say(`${PLAYERS[turn].name} placed a shield`);
}

// Called for every new contact reported by the physics engine.
function onContact(first, second) {
  const object = objects.find((o) => o.handles.includes(first) || o.handles.includes(second));
  if (!object || object.speed < 3) return;
  const fighter = fighters.get(first) ?? fighters.get(second);
  const strength = Math.min(1, (object.body.mass() * object.speed) / 500);
  if (fighter && !object.hit.has(fighter)) {
    object.hit.add(fighter);
    fighter.speed += Math.sign(fighter.home) * (2 + strength * 6); // pushed backwards
    effects.impact(new THREE.Vector3(fighter.home, 1.2, 0.4), strength);
    say(`${fighter.name} was hit!`);
  } else if ((first === ground.handle || second === ground.handle) && !object.hit.has('ground')) {
    object.hit.add('ground');
    const { x } = object.body.translation();
    effects.impact(new THREE.Vector3(x, 0.15, 0.2), strength);
  }
}

ui.draw.onclick = () => {
  pad.setColor(PLAYERS[turn].css);
  pad.clear();
  setMode('drawing');
  say(`${PLAYERS[turn].name}, draw something, then press Create`);
};
ui.cancel.onclick = () => { setMode('ready'); say(`${PLAYERS[turn].name}, your turn`); };
ui.clear.onclick = () => pad.clear();
ui.create.onclick = createObject;
ui.keep.onclick = keepAsShield;

document.getElementById('loading').remove();
setMode('ready');
say(`${PLAYERS[turn].name}, your turn`);

const STEP = 1 / 60;
let pending = 0;
const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  mixers.forEach((m) => m.update(dt));

  for (pending += dt; pending >= STEP; pending -= STEP) { // same speed on every screen
    for (const object of objects) {
      const v = object.body.linvel();
      object.speed = Math.hypot(v.x, v.y, v.z); // speed before any collision slows it
    }
    world.step(events);
    events.drainCollisionEvents((first, second, started) => { if (started) onContact(first, second); });
  }
  for (const object of [...objects]) {
    const position = object.body.translation();
    if (position.y < -5) { removeObject(object); continue; }
    object.mesh.position.copy(position);
    object.mesh.quaternion.copy(object.body.rotation());
  }

  for (const f of fighters.values()) { // spring back after a hit
    f.speed += (-25 * f.offset - 7 * f.speed) * dt;
    f.offset += f.speed * dt;
    f.stand.position.x = f.home + f.offset;
    f.stand.rotation.z = -f.offset * 0.3;
  }

  // The turn ends when everything has settled, or after 5 seconds.
  if (flight !== null) {
    flight += dt;
    const settled = objects.every((o) => o.body.isSleeping() || o.speed < 0.4);
    if (flight > 5 || (flight > 1.8 && settled)) { flight = null; nextTurn(); }
  }

  effects.update(dt);
  controls.update();
  effects.render(renderer, camera);
});
