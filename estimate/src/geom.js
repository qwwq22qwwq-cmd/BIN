// Geometry helpers. Centimetres, y down.

export const pt = (x, y) => ({ x, y });
export const toPt = (p) => (Array.isArray(p) ? pt(p[0], p[1]) : pt(p.x, p.y));
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
export const area = (poly) => Math.abs(signedArea(poly));
export const perimeter = (poly) => poly.reduce((s, p, i) => s + dist(p, poly[(i + 1) % poly.length]), 0);
export const centroid = (poly) => pt(poly.reduce((s, p) => s + p.x, 0) / poly.length, poly.reduce((s, p) => s + p.y, 0) / poly.length);

/** Shrink a simple polygon by d on every edge (wall faces from wall centre lines). */
export function inset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const l = dist(a, b) || 1;
    const n = pt((-(b.y - a.y) / l) * s, ((b.x - a.x) / l) * s);
    return { p: pt(a.x + n.x * d, a.y + n.y * d), v: pt((b.x - a.x) / l, (b.y - a.y) / l) };
  });
  return lines.map((L1, i) => {
    const L0 = lines[(i - 1 + lines.length) % lines.length];
    const den = L0.v.x * L1.v.y - L0.v.y * L1.v.x;
    if (Math.abs(den) < 1e-9) return L1.p; // collinear edges
    const t = ((L1.p.x - L0.p.x) * L1.v.y - (L1.p.y - L0.p.y) * L1.v.x) / den;
    return pt(L0.p.x + L0.v.x * t, L0.p.y + L0.v.y * t);
  });
}

/** Distance from p to segment ab, and where along it (0..1) the foot falls. */
export function footOn(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  const tc = Math.max(0, Math.min(1, t));
  return { d: dist(p, pt(a.x + dx * tc, a.y + dy * tc)), t };
}

export function inside(p, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

export const M2_PER_PING = 3.3058; // 1 坪
export const CM_PER_CHI = 30.3; // 1 台尺
