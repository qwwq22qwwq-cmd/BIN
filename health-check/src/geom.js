// Small 2D geometry kit. Units are centimetres, y points down (screen / plan coordinates).

export const pt = (x, y) => ({ x, y });
export const add = (a, b) => pt(a.x + b.x, a.y + b.y);
export const sub = (a, b) => pt(a.x - b.x, a.y - b.y);
export const mul = (a, k) => pt(a.x * k, a.y * k);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const unit = (a) => { const l = len(a) || 1; return pt(a.x / l, a.y / l); };
export const toPt = (p) => (Array.isArray(p) ? pt(p[0], p[1]) : pt(p.x, p.y));

export function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

export function centroid(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p.x; y += p.y; }
  return pt(x / poly.length, y / poly.length);
}

export function inside(p, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

export function rect(x1, y1, x2, y2) {
  const [l, r] = x1 < x2 ? [x1, x2] : [x2, x1];
  const [t, b] = y1 < y2 ? [y1, y2] : [y2, y1];
  return [pt(l, t), pt(r, t), pt(r, b), pt(l, b)];
}

/** A segment thickened into a quadrilateral (used for walls and beams). */
export function thickSegment(a, b, width) {
  const n = unit(pt(-(b.y - a.y), b.x - a.x));
  const h = mul(n, width / 2);
  return [add(a, h), add(b, h), sub(b, h), sub(a, h)];
}

function project(poly, axis) {
  let lo = Infinity, hi = -Infinity;
  for (const p of poly) { const v = dot(p, axis); if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

/**
 * Do two convex polygons overlap by more than `tol` cm along every separating axis?
 * (Touching shapes do not count as overlapping.) Degenerate shapes (points, segments) work too.
 */
export function overlaps(A, B, tol = 0.5) {
  for (const poly of [A, B]) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const e = sub(b, a);
      if (!len(e)) continue;
      const axis = unit(pt(-e.y, e.x));
      const [a0, a1] = project(A, axis);
      const [b0, b1] = project(B, axis);
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tol) return false;
    }
  }
  return true;
}

export function segDist(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return dist(p, add(a, mul(ab, t)));
}

/** Gap between two convex shapes (0 when they overlap). */
export function gap(A, B) {
  if (A.length > 2 && B.length > 2 && overlaps(A, B, 0)) return 0;
  if (A.length > 2 && B.some((p) => inside(p, A))) return 0;
  if (B.length > 2 && A.some((p) => inside(p, B))) return 0;
  let best = Infinity;
  const edges = (P) => (P.length === 1 ? [[P[0], P[0]]] : P.map((p, i) => [p, P[(i + 1) % P.length]]));
  for (const p of A) for (const [a, b] of edges(B)) best = Math.min(best, segDist(p, a, b));
  for (const p of B) for (const [a, b] of edges(A)) best = Math.min(best, segDist(p, a, b));
  return best;
}

export function bbox(points) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of points) {
    if (p.x < x1) x1 = p.x;
    if (p.y < y1) y1 = p.y;
    if (p.x > x2) x2 = p.x;
    if (p.y > y2) y2 = p.y;
  }
  return { x1, y1, x2, y2 };
}
