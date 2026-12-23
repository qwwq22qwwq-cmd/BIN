// Small geometry helpers. Units: cm.

export const toPt = (p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });

/** squared distance from (px, py) to segment s = { ax, ay, bx, by } */
export function segDist2(px, py, s) {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - s.ax) * dx + (py - s.ay) * dy) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = s.ax + dx * t - px, ey = s.ay + dy * t - py;
  return ex * ex + ey * ey;
}

/** signed distance from a point to the surface of a capsule (negative = inside the wall) */
export const capsuleDist = (px, py, c) => Math.sqrt(segDist2(px, py, c)) - c.r;

export const capsuleBox = (c) => ({
  x1: Math.min(c.ax, c.bx) - c.r, y1: Math.min(c.ay, c.by) - c.r,
  x2: Math.max(c.ax, c.bx) + c.r, y2: Math.max(c.ay, c.by) + c.r,
});
export const boxesTouch = (a, b) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
export const inBox = (b, x, y) => x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2;
export const normBox = (b) => (Array.isArray(b)
  ? { x1: Math.min(b[0], b[2]), y1: Math.min(b[1], b[3]), x2: Math.max(b[0], b[2]), y2: Math.max(b[1], b[3]) }
  : { x1: Math.min(b.x1, b.x2), y1: Math.min(b.y1, b.y2), x2: Math.max(b.x1, b.x2), y2: Math.max(b.y1, b.y2) });
export const boxUnion = (a, b) => (a ? { x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) } : { ...b });

export function polyArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

/**
 * March a ray from p along unit direction d until it touches a capsule; returns the hit point or null.
 * Each step moves by the distance to the nearest capsule, so it never jumps over a wall.
 */
export function rayToWall(p, d, capsules, max = 5000) {
  const end = { x: p.x + d.x * max, y: p.y + d.y * max };
  const lane = { x1: Math.min(p.x, end.x), y1: Math.min(p.y, end.y), x2: Math.max(p.x, end.x), y2: Math.max(p.y, end.y) };
  const near = capsules.filter((c) => boxesTouch(capsuleBox(c), lane));
  let t = 0;
  for (let i = 0; i < 10000 && t <= max; i++) {
    const x = p.x + d.x * t, y = p.y + d.y * t;
    let best = Infinity;
    for (const c of near) best = Math.min(best, capsuleDist(x, y, c));
    if (best <= 0.25) return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, t };
    if (!Number.isFinite(best)) return null;
    t += Math.max(best, 0.5);
  }
  return null;
}
