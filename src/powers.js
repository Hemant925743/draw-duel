// Decides what a drawing becomes. Strokes are arrays of {x, y} in pixels.
import * as THREE from 'three';
import { asOutline } from './shapes.js';

export const POWERS = {
  bomb:   { name: 'BOMB',   gravity: 1,    damage: 35, radius: 3.2 },
  rocket: { name: 'ROCKET', gravity: 1,    damage: 28, radius: 2.2, thrust: 5 },
  spear:  { name: 'SPEAR',  gravity: 0.5,  damage: 25 },
  shield: { name: 'SHIELD', gravity: 1,    hp: 60 },
  rock:   { name: 'ROCK',   gravity: 1,    damage: 25 }, // damage is the maximum
};

const length = (p) => p.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
const area = (p) => Math.abs(THREE.ShapeUtils.area(p.map((q) => new THREE.Vector2(q.x, q.y))));

function hull(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

// Area of the smallest rectangle, at any angle, that holds the points.
function smallestBox(points) {
  let best = Infinity;
  for (let degrees = 0; degrees < 90; degrees += 3) {
    const c = Math.cos(THREE.MathUtils.degToRad(degrees)), s = Math.sin(THREE.MathUtils.degToRad(degrees));
    const us = points.map((p) => p.x * c + p.y * s), vs = points.map((p) => p.y * c - p.x * s);
    best = Math.min(best, (Math.max(...us) - Math.min(...us)) * (Math.max(...vs) - Math.min(...vs)));
  }
  return best;
}

export function classify(strokes) {
  const used = strokes.filter((s) => s.length > 1 && length(s) >= 12);
  if (used.length !== 1) return 'rock';
  const stroke = used[0];
  const outline = asOutline(stroke);
  if (!outline) {
    const chord = Math.hypot(stroke.at(-1).x - stroke[0].x, stroke.at(-1).y - stroke[0].y);
    return chord / length(stroke) > 0.9 ? 'spear' : 'rock';
  }
  const around = hull(outline);
  if (area(outline) / area(around) < 0.85) return 'rock'; // stars and other dented shapes
  const boxFill = area(outline) / smallestBox(around);    // square 1, circle 0.79, triangle 0.5
  const roundness = (4 * Math.PI * area(outline)) / length([...outline, outline[0]]) ** 2;
  if (boxFill < 0.63) return 'rocket'; // triangle
  if (boxFill > 0.86) return 'shield';
  return roundness > 0.82 ? 'bomb' : 'rock';
}
