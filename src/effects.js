// Dust, smoke, fire trails, blast flashes and camera shake.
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

  function puff(position, { color, size, grow, life, speed, opacity = 0.8 }) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, depthWrite: false }));
    sprite.position.copy(position);
    sprite.scale.setScalar(size);
    scene.add(sprite);
    const velocity = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7 - 0.2, Math.random() - 0.5)
      .multiplyScalar(speed);
    puffs.push({ sprite, velocity, age: 0, size, grow, life, opacity });
  }

  const many = (count, position, options) => { for (let i = 0; i < count; i++) puff(position, options); };

  return {
    impact(position, strength) { // strength from 0 to 1
      shake = Math.max(shake, strength * 0.25);
      many(6 + strength * 14, position, { color: 0xb7a282, size: 0.2, grow: 1, life: 1, speed: 2 + strength * 3 });
    },
    explode(position, radius) {
      shake = Math.max(shake, radius * 0.18);
      puff(position, { color: 0xffffff, size: radius, grow: radius * 6, life: 0.25, speed: 0, opacity: 1 });
      many(30, position, { color: 0xffffff, size: 0.3, grow: 1, life: 0.5, speed: radius * 3 });
      many(30, position, { color: 0x222222, size: 0.5, grow: 1.4, life: 1.4, speed: radius * 1.8, opacity: 0.5 });
    },
    trail(position) {
      puff(position, { color: 0xffffff, size: 0.35, grow: 0.3, life: 0.35, speed: 0.5 });
      puff(position, { color: 0x444444, size: 0.25, grow: 1, life: 0.9, speed: 0.4, opacity: 0.5 });
    },
    update(dt) {
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        p.velocity.multiplyScalar(Math.exp(-3 * dt));
        p.sprite.position.addScaledVector(p.velocity, dt);
        p.sprite.scale.setScalar(p.size + p.grow * p.age);
        p.sprite.material.opacity = Math.max(0, p.opacity * (1 - p.age / p.life));
        if (p.age >= p.life) {
          scene.remove(p.sprite);
          p.sprite.material.dispose();
          puffs.splice(i, 1);
        }
      }
      shake *= Math.exp(-7 * dt);
    },
    // Render with a jolt, then put the camera back.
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
