// Dust puffs and camera shake for impacts.
import * as THREE from 'three';

export function createEffects(scene) {
  const puffs = [];
  let shake = 0;

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#ffff');
  fade.addColorStop(1, '#fff0');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;

  return {
    impact(position, strength) { // strength from 0 to 1
      shake = Math.max(shake, strength * 0.25);
      for (let i = 0; i < 6 + strength * 14; i++) {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xb7a282, depthWrite: false }));
        sprite.position.copy(position);
        scene.add(sprite);
        const velocity = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5)
          .multiplyScalar(2 + strength * 3);
        puffs.push({ sprite, velocity, age: 0 });
      }
    },
    update(dt) {
      for (let i = puffs.length - 1; i >= 0; i--) {
        const puff = puffs[i];
        puff.age += dt;
        puff.velocity.multiplyScalar(Math.exp(-3 * dt));
        puff.sprite.position.addScaledVector(puff.velocity, dt);
        puff.sprite.scale.setScalar(0.2 + puff.age);
        puff.sprite.material.opacity = Math.max(0, 0.7 * (1 - puff.age));
        if (puff.age >= 1) {
          scene.remove(puff.sprite);
          puff.sprite.material.dispose();
          puffs.splice(i, 1);
        }
      }
      shake *= Math.exp(-7 * dt);
    },
    // Render with a jolt, then put the camera back so the controls do not drift.
    render(renderer, camera) {
      const { x, y } = camera.position;
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      renderer.render(scene, camera);
      camera.position.x = x;
      camera.position.y = y;
    },
  };
}
