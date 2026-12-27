// Game flow: draw, throw, hit, win.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createArena, PLAYER_X } from './arena.js';
import { createPad } from './pad.js';
import { buildShape } from './shapes.js';
import { POWERS, classify } from './powers.js';
import { createAim } from './aim.js';
import { createEffects } from './effects.js';
import { createSound } from './sound.js';

const MAX_OBJECTS = 12; // oldest objects are removed to keep the game smooth
const STEP = 1 / 60;
const ui = Object.fromEntries(
  ['pad', 'turn', 'guide', 'menu', 'title', 'message', 'start', 'mute', 'loading', 'hp0', 'hp1'].map((id) => [id, document.getElementById(id)]),
);

const arena = await Promise.all([createArena(), RAPIER.init()]).then(([a]) => a).catch((error) => {
  ui.loading.textContent = 'Could not load the game. Please reload the page.';
  throw error;
});
const { scene, camera, renderer } = arena;

const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const events = new RAPIER.EventQueue(true);
const REPORT = RAPIER.ActiveEvents.COLLISION_EVENTS;
const ground = world.createCollider(
  RAPIER.ColliderDesc.cuboid(60, 1, 60).setTranslation(0, -1, 0).setFriction(0.8).setActiveEvents(REPORT),
);

const players = [-1, 1].map((side, i) => ({
  name: i ? 'BLACK' : 'WHITE',
  side,
  stand: arena.stands[i],
  collider: world.createCollider(
    RAPIER.ColliderDesc.capsule(0.55, 0.35).setTranslation(side * PLAYER_X, 0.9, 0).setActiveEvents(REPORT),
  ),
  hp: 100, offset: 0, speed: 0, fall: 0,
}));

const effects = createEffects(scene);
const sound = createSound();
const aim = createAim(renderer.domElement, scene, throwObject);
const pad = createPad(ui.pad, createObject);

let objects = [];
let held = null;   // object waiting to be thrown
let turn = 0;
let state = 'menu'; // menu, drawing, aiming, moving, over
let clock = 0;      // seconds since the last throw

function say(text) { ui.turn.textContent = text; }

function setState(next) {
  state = next;
  ui.pad.hidden = ui.guide.hidden = state !== 'drawing';
  ui.menu.hidden = state !== 'menu' && state !== 'over';
}

function startTurn() {
  setState('drawing');
  const dark = turn === 1;
  pad.setColors(dark ? '#000' : '#fff', dark ? '#fff' : '#000');
  pad.clear();
  say(`${players[turn].name}: draw your weapon`);
}

function showHealth() {
  players.forEach((p, i) => { ui[`hp${i}`].style.width = `${p.hp}%`; });
}

function disposeMesh(mesh) {
  scene.remove(mesh);
  mesh.children.forEach((child) => child.geometry.dispose());
  mesh.children[0].material.dispose();
}

function removeObject(object) {
  if (!objects.includes(object)) return;
  disposeMesh(object.mesh);
  world.removeRigidBody(object.body);
  objects = objects.filter((o) => o !== object);
}

function newGame() {
  [...objects].forEach(removeObject);
  if (held) { disposeMesh(held.mesh); held = null; }
  aim.end();
  for (const p of players) Object.assign(p, { hp: 100, offset: 0, speed: 0, fall: 0 });
  showHealth();
  turn = 0;
  startTurn();
}

function makeMesh(geometries) {
  const dark = turn === 1;
  const material = new THREE.MeshStandardMaterial({
    color: dark ? 0x333333 : 0xf4f4f4, metalness: dark ? 0.8 : 0.3, roughness: 0.25, emissive: dark ? 0x0a0a0a : 0x333333,
  });
  const mesh = new THREE.Group();
  for (const geometry of geometries) {
    const part = new THREE.Mesh(geometry, material);
    part.castShadow = part.receiveShadow = true;
    mesh.add(part);
  }
  return mesh;
}

function addObject(mesh, colliders, bodyDesc, kind) {
  const body = world.createRigidBody(bodyDesc.setTranslation(mesh.position.x, mesh.position.y, 0));
  const handles = colliders.map((c) => world.createCollider(c.setActiveEvents(REPORT), body).handle);
  body.recomputeMassPropertiesFromColliders();
  const object = { mesh, body, handles, kind, owner: turn, speed: 0, age: 0, hit: new Set(), hp: POWERS[kind].hp };
  scene.add(mesh);
  objects.push(object);
  if (objects.length > MAX_OBJECTS) removeObject(objects.find((o) => o.kind !== 'shield'));
  return object;
}

// Called by the pad when the player stops drawing.
function createObject(strokes) {
  if (state !== 'drawing') return;
  const kind = classify(strokes);
  const shape = buildShape(strokes, Math.min(innerWidth, innerHeight), kind === 'shield' ? 2.2 : undefined);
  pad.clear();
  if (!shape) return say('Too small. Draw something bigger.');

  const player = players[turn];
  const mesh = makeMesh(shape.geometries);
  const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());

  if (kind === 'shield') return placeShield(mesh, shape.colliders, size);

  mesh.position.set(player.side * (PLAYER_X - 1), size.y / 2 + 2.5, 0); // above any shield
  scene.add(mesh);
  held = { mesh, colliders: shape.colliders, kind };
  if (kind === 'spear') { // remember which way the drawn line points
    const line = strokes.reduce((a, b) => (b.length > a.length ? b : a));
    let angle = Math.atan2(line[0].y - line.at(-1).y, line.at(-1).x - line[0].x);
    if (Math.cos(angle) * player.side > 0) angle += Math.PI; // the end nearer the enemy is the tip
    held.angle = angle;
  }
  setState('aiming');
  aim.begin(mesh.position, POWERS[kind]);
  say(`${POWERS[kind].name}! Drag back and release`);
}

function placeShield(mesh, colliders, size) {
  const player = players[turn];
  mesh.position.set(player.side * (PLAYER_X - 2.2), size.y / 2 + 0.02, 0);
  const space = new THREE.Box3().setFromObject(mesh);
  // The wall replaces your old wall and clears away anything lying in its spot.
  for (const other of [...objects]) {
    const oldShield = other.kind === 'shield' && other.owner === turn;
    if (oldShield || space.intersectsBox(new THREE.Box3().setFromObject(other.mesh))) removeObject(other);
  }
  addObject(mesh, colliders, RAPIER.RigidBodyDesc.fixed(), 'shield');
  effects.impact(new THREE.Vector3(mesh.position.x, 0.15, 0.3), 0.5);
  sound.play('thud');
  say(`${player.name} raised a SHIELD`);
  endThrow();
}

function throwObject(velocity) {
  if (state !== 'aiming') return;
  const { mesh, colliders, kind, angle } = held;
  const spin = kind === 'spear' || kind === 'rocket' ? 0 : -velocity.x * 0.25;
  const desc = RAPIER.RigidBodyDesc.dynamic()
    .setLinvel(velocity.x, velocity.y, 0)
    .setAngvel({ x: 0, y: 0, z: spin })
    .setGravityScale(POWERS[kind].gravity)
    .setCcdEnabled(true);
  const object = addObject(mesh, colliders, desc, kind);
  object.angle = angle;
  object.flying = true;
  object.heading = velocity.clone().normalize();
  held = null;
  aim.end();
  sound.play('throw');
  say(`${players[turn].name} threw a ${POWERS[kind].name}`);
  endThrow();
}

function endThrow() {
  clock = 0;
  setState('moving');
}

function damage(player, amount) {
  if (amount < 1 || player.hp <= 0) return;
  player.hp = Math.max(0, player.hp - Math.round(amount));
  showHealth();
  say(`${player.name} takes ${Math.round(amount)} damage!`);
  if (player.hp === 0) {
    player.fall = 0.001;
    clock = 0;
    state = 'over';
    sound.play('win');
  }
}

function push(player, strength) {
  player.speed += player.side * (2 + strength * 6);
}

function damageShield(shield, amount) {
  shield.hp -= amount;
  const at = shield.mesh.position.clone().setZ(0.4);
  if (shield.hp > 0) {
    shield.mesh.children[0].material.roughness = 1; // looks damaged
    shield.mesh.scale.multiplyScalar(0.97);
    return;
  }
  effects.impact(at, 1);
  sound.play('crack');
  removeObject(shield);
}

// True when a shield stands between a blast and a fighter.
function sheltered(blast, player) {
  const x = player.side * PLAYER_X;
  return objects.some((o) => {
    if (o.kind !== 'shield') return false;
    const box = new THREE.Box3().setFromObject(o.mesh);
    const centre = (box.min.x + box.max.x) / 2;
    return (centre - blast.x) * (x - centre) > 0 && blast.y < box.max.y;
  });
}

function explode(bomb) {
  const power = POWERS[bomb.kind];
  const at = bomb.mesh.position.clone();
  removeObject(bomb);
  effects.explode(at, power.radius);
  sound.play('boom');

  for (const player of players) {
    const distance = Math.hypot(at.x - player.side * PLAYER_X, at.y - 0.9);
    let force = 1 - Math.max(0, distance - 0.8) / power.radius;
    if (force <= 0) continue;
    if (sheltered(at, player)) force *= 0.25;
    push(player, force);
    damage(player, power.damage * force);
  }
  for (const other of [...objects]) {
    const away = new THREE.Vector3().copy(other.body.translation()).sub(at);
    const force = 1 - away.length() / power.radius;
    if (force <= 0) continue;
    if (other.kind === 'shield') { damageShield(other, power.damage * force); continue; }
    other.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); // frees stuck spears
    other.flying = false;
    other.body.setGravityScale(1, true);
    other.body.applyImpulse(away.setZ(0).normalize().multiplyScalar(other.body.mass() * force * 9), true);
  }
}

// Called for every new contact reported by the physics engine.
function onContact(first, second) {
  const find = (handle) => objects.find((o) => o.handles.includes(handle));
  for (const [mine, theirs] of [[first, second], [second, first]]) {
    const object = find(mine);
    if (!object || object.kind === 'shield' || object.speed < 2) continue;
    if (object.kind === 'bomb' || object.kind === 'rocket') return explode(object);

    const wasFlying = object.flying;
    object.flying = false;
    object.body.setGravityScale(1, true);
    const strength = Math.min(1, (object.body.mass() * object.speed) / 500);
    const hurt = object.kind === 'spear'
      ? (wasFlying ? POWERS.spear.damage : 0)
      : THREE.MathUtils.clamp((object.body.mass() * object.speed) / 25, 5, POWERS.rock.damage);
    const player = players.find((p) => p.collider.handle === theirs);
    const other = find(theirs);

    if (player && !object.hit.has(player) && object.speed > 3) {
      object.hit.add(player);
      push(player, strength);
      effects.impact(new THREE.Vector3(player.side * PLAYER_X, 1.2, 0.4), strength);
      sound.play('hit');
      damage(player, hurt);
    } else if (other?.kind === 'shield' && !object.hit.has(other)) {
      object.hit.add(other);
      effects.impact(object.mesh.position.clone(), strength);
      sound.play('thud');
      damageShield(other, hurt);
    } else if (theirs === ground.handle && !object.hit.has(ground)) {
      object.hit.add(ground);
      effects.impact(object.mesh.position.clone().setY(0.15), strength);
      sound.play('thud');
      if (object.kind === 'spear' && wasFlying) object.body.setBodyType(RAPIER.RigidBodyType.Fixed, true); // sticks
    }
  }
}

function physicsStep() {
  const turnAxis = new THREE.Vector3(0, 0, 1);
  for (const object of objects) {
    const v = object.body.linvel();
    object.speed = Math.hypot(v.x, v.y, v.z); // speed before any collision slows it
    object.age += STEP;
    if (!object.flying) continue;
    if (object.kind === 'spear') { // point where it is going
      const q = new THREE.Quaternion().setFromAxisAngle(turnAxis, Math.atan2(v.y, v.x) - object.angle);
      object.body.setRotation(q, true);
    } else if (object.kind === 'rocket' && object.age < 0.8) {
      const thrust = object.body.mass() * POWERS.rocket.thrust * STEP;
      object.body.applyImpulse(object.heading.clone().multiplyScalar(thrust), true);
      effects.trail(object.mesh.position);
    }
  }
  world.step(events);
  const contacts = [];
  events.drainCollisionEvents((a, b, started) => { if (started) contacts.push([a, b]); });
  contacts.forEach(([a, b]) => onContact(a, b));
}

ui.start.onclick = () => { sound.unlock(); newGame(); };
ui.mute.onclick = () => { ui.mute.textContent = sound.toggle() ? 'SOUND OFF' : 'SOUND ON'; };
ui.loading.remove();
setState('menu');

let pending = 0;
const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  arena.animate(dt);

  for (pending += dt; pending >= STEP; pending -= STEP) physicsStep(); // same speed on every screen
  for (const object of [...objects]) {
    const position = object.body.translation();
    if (position.y < -5 || Math.abs(position.x) > 40) { removeObject(object); continue; }
    object.mesh.position.copy(position);
    object.mesh.quaternion.copy(object.body.rotation());
  }

  for (const p of players) { // spring back after a hit, or fall when beaten
    p.speed += (-25 * p.offset - 7 * p.speed) * dt;
    p.offset += p.speed * dt;
    if (p.fall) p.fall = Math.min(Math.PI / 2, p.fall + dt * (0.5 + p.fall * 4));
    p.stand.position.x = p.side * PLAYER_X + p.offset;
    p.stand.rotation.z = -p.offset * 0.3 - p.side * p.fall;
  }

  clock += dt;
  if (state === 'moving') { // the turn ends when everything has settled, or after 6 seconds
    const settled = objects.every((o) => o.body.isFixed() || o.body.isSleeping() || o.speed < 0.4);
    if (clock > 6 || (clock > 1.8 && settled)) { turn = 1 - turn; startTurn(); }
  } else if (state === 'over' && ui.menu.hidden && clock > 2) {
    const [white, black] = players;
    ui.title.textContent = white.hp === black.hp ? 'DRAW' : `${white.hp > black.hp ? 'WHITE' : 'BLACK'} WINS`;
    ui.message.hidden = true;
    ui.start.textContent = 'PLAY AGAIN';
    setState('over');
  }

  effects.update(dt);
  effects.render(renderer, camera);
});
