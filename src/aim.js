// Slingshot aiming: drag back, see the start of the flight path, release to throw.
import * as THREE from 'three';

const MAX_SPEED = 16; // metres per second
const MIN_SPEED = 2;  // shorter drags are ignored, so a tap never throws

export function createAim(element, scene, onThrow) {
  const dots = Array.from({ length: 18 }, (_, i) => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.08 - i * 0.0025, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 - i / 22, depthTest: false }),
    );
    dot.visible = false;
    scene.add(dot);
    return dot;
  });
  let origin = null, start = null, gravity = 1, thrust = 0;

  const hide = () => dots.forEach((d) => { d.visible = false; });

  function velocity(e) {
    const scale = 30 / Math.min(innerWidth, innerHeight);
    const v = new THREE.Vector3((start.x - e.clientX) * scale, (e.clientY - start.y) * scale, 0);
    return v.clampLength(0, MAX_SPEED);
  }

  element.addEventListener('pointerdown', (e) => {
    if (origin && !start && e.button === 0) {
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      element.setPointerCapture(e.pointerId);
    }
  });
  element.addEventListener('pointermove', (e) => {
    if (e.pointerId !== start?.id) return;
    const v = velocity(e);
    dots.forEach((dot, i) => {
      const t = (i + 1) * 0.045;
      const push = v.clone().setLength((thrust * t * t) / 2);
      dot.position.set(origin.x + v.x * t + push.x, origin.y + v.y * t + push.y - 4.905 * gravity * t * t, origin.z);
      dot.visible = v.length() >= MIN_SPEED && dot.position.y > 0;
    });
  });
  element.addEventListener('pointerup', (e) => {
    if (e.pointerId !== start?.id) return;
    const v = velocity(e);
    start = null;
    hide();
    if (v.length() >= MIN_SPEED) onThrow(v);
  });
  element.addEventListener('pointercancel', () => { start = null; hide(); });

  return {
    begin(from, power) {
      origin = from.clone();
      gravity = power.gravity;
      thrust = power.thrust ?? 0;
      start = null;
    },
    end() { origin = start = null; hide(); },
  };
}
