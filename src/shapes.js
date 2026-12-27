// Turns 2D strokes (screen pixels) into a 3D mesh and matching physics colliders.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEPTH = 0.3;    // thickness of a filled shape, metres
const RADIUS = 0.09;  // radius of a drawn line, metres
const DENSITY = 150;  // kg per cubic metre
const MIN_STROKE = 12; // pixels; anything shorter is an accidental tap

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pathLength = (p) => p.reduce((sum, q, i) => (i ? sum + dist(p[i - 1], q) : 0), 0);

function bounds(points) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, size: Math.max(maxX - minX, maxY - minY) };
}

// Ramer-Douglas-Peucker: drop points that barely change the outline.
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const a = points[0], b = points.at(-1);
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (d > far) { far = d; at = i; }
  }
  if (far <= tolerance) return [a, b];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}

function crossing(a, b, c, d) {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (!den) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) } : null;
}

// Returns a clean polygon if the stroke is a closed outline, otherwise null.
export function asOutline(points) {
  const { size } = bounds(points);
  const length = pathLength(points);
  if (size < 25 || length < size * 2) return null;

  let loop = null;
  // People often overshoot the start point: cut the loop where the two ends cross.
  const tail = Math.floor(points.length * 0.25);
  for (let i = 0; i < tail && !loop; i++) {
    for (let j = points.length - 2; j >= points.length - 1 - tail && j > i + 2; j--) {
      const hit = crossing(points[i], points[i + 1], points[j], points[j + 1]);
      if (!hit) continue;
      const cut = [hit, ...points.slice(i + 1, j + 1)];
      if (pathLength(cut) > length * 0.7) { loop = cut; break; }
    }
  }
  // Or the end passes close by the start without crossing it: cut at the closest pair.
  if (!loop) {
    let best = size * 0.12;
    for (let i = 0; i < tail; i++) {
      for (let j = points.length - 1; j >= points.length - 1 - tail; j--) {
        const gap = dist(points[i], points[j]);
        if (gap >= best) continue;
        const cut = points.slice(i, j + 1);
        if (pathLength(cut) > length * 0.7) { loop = cut; best = gap; }
      }
    }
  }
  if (!loop && dist(points[0], points.at(-1)) < size * 0.25) loop = points;
  if (!loop) return null;

  const polygon = simplify(loop, size * 0.02);
  while (polygon.length > 3 && dist(polygon[0], polygon.at(-1)) < size * 0.06) polygon.pop();
  const n = polygon.length;
  if (n < 3) return null;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours
      if (crossing(polygon[i], polygon[(i + 1) % n], polygon[j], polygon[(j + 1) % n])) return null;
    }
  }
  const area = Math.abs(THREE.ShapeUtils.area(polygon.map((p) => new THREE.Vector2(p.x, p.y))));
  return area > size * size * 0.08 ? polygon : null;
}

function solidPart(polygon, colliders) {
  const contour = polygon.map((p) => new THREE.Vector2(p.x, p.y));
  const bevel = 0.035;
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(contour), {
    depth: DEPTH - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3,
  });
  geometry.translate(0, 0, -DEPTH / 2 + bevel);
  // One small prism per triangle, so hollow corners (stars, L shapes) collide correctly.
  for (const triangle of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const [a, b, c] = triangle.map((i) => contour[i]);
    if (Math.abs(THREE.ShapeUtils.area([a, b, c])) < 1e-4) continue;
    const corners = [a, b, c].flatMap((p) => [p.x, p.y, DEPTH / 2, p.x, p.y, -DEPTH / 2]);
    const collider = RAPIER.ColliderDesc.convexHull(new Float32Array(corners));
    if (collider) colliders.push(collider);
  }
  return geometry;
}

function rodPart(points, colliders) {
  const up = new THREE.Vector3(0, 1, 0);
  const pieces = points.map((p) => new THREE.SphereGeometry(RADIUS, 12, 8).translate(p.x, p.y, 0));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = dist(a, b);
    if (length < 1e-3) continue;
    const turn = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(b.x - a.x, b.y - a.y, 0).normalize());
    const mid = new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    pieces.push(new THREE.CylinderGeometry(RADIUS, RADIUS, length, 12, 1, true).applyQuaternion(turn).translate(mid.x, mid.y, 0));
    colliders.push(RAPIER.ColliderDesc.capsule(length / 2, RADIUS).setTranslation(mid.x, mid.y, 0).setRotation(turn));
  }
  const merged = mergeGeometries(pieces.map((g) => g.toNonIndexed()));
  pieces.forEach((g) => g.dispose());
  return merged;
}

// Long scribbles keep only evenly spread points, so physics stays fast.
function limited(points, tolerance, max = 80) {
  const result = simplify(points, tolerance);
  if (result.length <= max) return result;
  return Array.from({ length: max }, (_, i) => result[Math.round((i * (result.length - 1)) / (max - 1))]);
}

// strokes: arrays of {x, y} in pixels. screen: the shorter side of the screen in pixels.
export function buildShape(strokes, screen, forceMetres) {
  const used = strokes.filter((s) => s.length > 1 && pathLength(s) >= MIN_STROKE);
  if (!used.length) return null;
  const { cx, cy, size } = bounds(used.flat());
  const metres = forceMetres ?? THREE.MathUtils.clamp((size / screen) * 3.5, 0.6, 2.4);
  const scale = metres / size;
  const world = (p) => ({ x: (p.x - cx) * scale, y: (cy - p.y) * scale });

  const colliders = [];
  const geometries = used.map((stroke) => {
    const outline = asOutline(stroke);
    return outline
      ? solidPart(outline.map(world), colliders)
      : rodPart(limited(stroke, Math.max(2, size * 0.015)).map(world), colliders);
  });
  colliders.forEach((c) => c.setDensity(DENSITY).setFriction(0.7).setRestitution(0.25));
  return { geometries, colliders };
}
