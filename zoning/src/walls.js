// Walls → capsules, plus automatic "bridges" that close door gaps.
//
// A wall end that touches no other wall is a free end. Walk straight ahead from it, up to GAP_MAX;
// if another wall is met, the gap in between is treated as a doorway and closed with an invisible
// wall of the same thickness. Wider openings stay open (a living room running into a dining room).

import { toPt, segDist2, capsuleBox, boxesTouch, rayToWall } from "./geom.js";

export const GAP_MAX = 150;

export function wallCapsules(walls) {
  const caps = [];
  for (const w of walls || []) {
    const pts = (w.pts || [w.a, w.b]).map(toPt);
    const r = (w.t || 12) / 2;
    for (let i = 0; i + 1 < pts.length; i++) {
      caps.push({ ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y, r, id: w.id, kind: "wall",
        // only the two ends of the whole polyline can be free
        endA: i === 0, endB: i === pts.length - 2 });
    }
  }
  return caps;
}

function touches(x, y, others, slack) {
  return others.some((o) => segDist2(x, y, o) <= (o.r + slack) ** 2);
}

/** Bridges for door gaps. Each bridge records the free end it came from and the gap width. */
export function doorBridges(caps, { gapMax = GAP_MAX } = {}) {
  const ends = [];
  caps.forEach((c, k) => {
    if (c.endA) ends.push({ k, x: c.ax, y: c.ay, ux: c.ax - c.bx, uy: c.ay - c.by, r: c.r, id: c.id });
    if (c.endB) ends.push({ k, x: c.bx, y: c.by, ux: c.bx - c.ax, uy: c.by - c.ay, r: c.r, id: c.id });
  });
  const bridges = [];
  for (const e of ends) {
    const len = Math.hypot(e.ux, e.uy);
    if (len < 1e-6) continue;
    const d = { x: e.ux / len, y: e.uy / len };
    const n = { x: -d.y, y: d.x };
    const others = caps.filter((_, i) => i !== e.k);
    // the end face: centre and both corners. If any of them sits on another wall, it is a joint, not a free end
    const side = Math.max(0, e.r - 1);
    const face = [0, side, -side].map((s) => ({ x: e.x + n.x * s, y: e.y + n.y * s }));
    if (face.some((p) => touches(p.x, p.y, others, 2))) continue;
    // walk the three lines ahead; the nearest hit wins
    let hit = null;
    for (const p of face) {
      const start = { x: p.x + d.x * (e.r + 1), y: p.y + d.y * (e.r + 1) };
      const h = rayToWall(start, d, others, gapMax);
      if (h && (!hit || h.t < hit.t)) hit = { ...h, off: p };
    }
    if (!hit) continue;
    const gap = Math.round(hit.t + 1);
    const bx = e.x + d.x * (e.r + 1 + hit.t), by = e.y + d.y * (e.r + 1 + hit.t);
    // two free ends facing each other find the same gap: keep one
    const dup = bridges.some((b) => Math.hypot(b.bx - e.x, b.by - e.y) <= b.r + e.r + 3 && Math.hypot(b.ax - bx, b.ay - by) <= b.r + e.r + 3);
    if (!dup) bridges.push({ ax: e.x, ay: e.y, bx, by, r: e.r, kind: "bridge", from: e.id, gap });
  }
  return bridges;
}

/**
 * Snap a hand-drawn divider to the walls: extend it from its middle (or, for a polyline, from its
 * first and last segments) until both ends touch a wall or another divider.
 */
export function snapDivider(pts, obstacles, { max = 5000 } = {}) {
  const P = pts.map(toPt);
  if (P.length < 2) return { pts: P, ok: false };
  const unit = (a, b) => { const L = Math.hypot(b.x - a.x, b.y - a.y); return L > 1e-6 ? { x: (b.x - a.x) / L, y: (b.y - a.y) / L } : null; };
  const inside = (p) => obstacles.some((c) => segDist2(p.x, p.y, c) < c.r * c.r);
  if (P.length === 2) {
    const mid = { x: (P[0].x + P[1].x) / 2, y: (P[0].y + P[1].y) / 2 };
    const u = unit(P[0], P[1]);
    if (!u || inside(mid)) return { pts: P, ok: false };
    const a = rayToWall(mid, { x: -u.x, y: -u.y }, obstacles, max);
    const b = rayToWall(mid, u, obstacles, max);
    return { pts: [a ? { x: a.x, y: a.y } : P[0], b ? { x: b.x, y: b.y } : P[1]], ok: !!(a && b), hitA: !!a, hitB: !!b };
  }
  const n = P.length;
  const u0 = unit(P[1], P[0]), u1 = unit(P[n - 2], P[n - 1]);
  if (!u0 || !u1 || inside(P[1]) || inside(P[n - 2])) return { pts: P, ok: false };
  const a = rayToWall(P[1], u0, obstacles, max);
  const b = rayToWall(P[n - 2], u1, obstacles, max);
  const out = P.slice();
  if (a) out[0] = { x: a.x, y: a.y };
  if (b) out[n - 1] = { x: b.x, y: b.y };
  return { pts: out, ok: !!(a && b), hitA: !!a, hitB: !!b };
}

export const dividerCapsules = (pts, id) => {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push({ ax: pts[i].x, ay: pts[i].y, bx: pts[i + 1].x, by: pts[i + 1].y, r: 3, kind: "divider", id });
  return out;
};

export { capsuleBox, boxesTouch };
