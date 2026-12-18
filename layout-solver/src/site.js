// Reads a site description and builds an entrance-relative frame plus a coarse zone summary.
//
// Site JSON (centimetres, y grows downward):
// {
//   "name": "...",
//   "shell": [[x, y], ...],            // inner face of the exterior walls, axis-aligned polygon
//   "entry": { "x": 0, "y": 0 },       // a point on the shell where the front door is
//   "windows": [{ "a": [x, y], "b": [x, y] }],
//   "wet": [{ "x": 0, "y": 0, "kind": "bath" | "kitchen" | "any" }],
//   "program": { "bedrooms": 3, "baths": 2, "openKitchen": true }
// }

import { pt, bbox, signedArea, pointInPoly, segDist2 } from "./geom.js";

export const ROWS = ["front", "middle", "back"];
export const COLS = ["left", "center", "right"];
/** Depth below which only two rows (front/back) are used. */
export const THREE_ROW_MIN_DEPTH = 760;

export function normalizeProgram(p = {}) {
  const clampInt = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  return {
    bedrooms: clampInt(p.bedrooms, 1, 5, 2),
    baths: clampInt(p.baths, 1, 3, 1),
    openKitchen: p.openKitchen === true,
  };
}

export function loadSite(raw) {
  if (!raw || !Array.isArray(raw.shell) || raw.shell.length < 4) throw new Error("site.shell needs at least 4 points");
  let shell = raw.shell.map(([x, y]) => pt(x, y));
  if (signedArea(shell) < 0) shell = shell.reverse();
  for (let i = 0; i < shell.length; i++) {
    const a = shell[i];
    const b = shell[(i + 1) % shell.length];
    if (a.x !== b.x && a.y !== b.y) throw new Error(`shell edge ${i} is not axis-aligned (prototype supports orthogonal shells only)`);
  }
  if (!raw.entry) throw new Error("site.entry is required");
  const entry = pt(raw.entry.x, raw.entry.y);
  const windows = (raw.windows || []).map((w) => ({ a: pt(...w.a), b: pt(...w.b) }));
  const wet = (raw.wet || []).filter((w) => ["bath", "kitchen", "any"].includes(w.kind)).map((w) => ({ x: w.x, y: w.y, kind: w.kind }));
  const box = bbox(shell);
  const areaM2 = Math.abs(signedArea(shell)) / 1e4;
  const frame = makeFrame(shell, entry);
  const site = {
    name: String(raw.name || "untitled"),
    shell,
    box,
    areaM2,
    entry,
    windows,
    wet,
    frame,
    program: normalizeProgram(raw.program),
  };
  site.zones = zoneSummary(site);
  return site;
}

/**
 * Entrance-relative frame. v = depth measured from the entrance wall inward,
 * u = left-to-right as seen standing at the door looking in.
 */
export function makeFrame(shell, entry) {
  let best = null;
  for (let i = 0; i < shell.length; i++) {
    const a = shell[i];
    const b = shell[(i + 1) % shell.length];
    const d2 = segDist2(entry, a, b);
    if (!best || d2 < best.d2) best = { d2, a, b };
  }
  const horizontal = best.a.y === best.b.y;
  // Inward direction: probe both sides of the entry wall.
  const probe = 30;
  const cands = horizontal ? [pt(0, 1), pt(0, -1)] : [pt(1, 0), pt(-1, 0)];
  const inward = cands.find((d) => pointInPoly(pt(entry.x + d.x * probe, entry.y + d.y * probe), shell));
  if (!inward) throw new Error("entry is not on the shell boundary");
  const d = inward;
  const right = pt(-d.y, d.x); // facing d with y down, the right hand points to (-dy, dx)
  const proj = (p) => ({ u: p.x * right.x + p.y * right.y, v: p.x * d.x + p.y * d.y });
  const us = shell.map((p) => proj(p).u);
  const vs = shell.map((p) => proj(p).v);
  const u0 = Math.min(...us);
  const v0 = Math.min(...vs);
  const W = Math.max(...us) - u0;
  const D = Math.max(...vs) - v0;
  const toFrame = (p) => {
    const q = proj(p);
    return { u: q.u - u0, v: q.v - v0 };
  };
  // Inverse: p = right * (u + u0) + d * (v + v0)  (right and d are orthonormal)
  const toWorld = (u, v) => pt(right.x * (u + u0) + d.x * (v + v0), right.y * (u + u0) + d.y * (v + v0));
  return { inward: d, right, W, D, toFrame, toWorld };
}

/** Rows x 3 columns summary of the shell: how much is inside, windows, plumbing, entrance. */
export function zoneSummary(site) {
  const { frame, shell } = site;
  const rows = frame.D < THREE_ROW_MIN_DEPTH ? ["front", "back"] : ROWS;
  const zoneOf = (u, v) => ({
    r: Math.max(0, Math.min(rows.length - 1, Math.floor((v / frame.D) * rows.length))),
    c: Math.max(0, Math.min(2, Math.floor((u / frame.W) * 3))),
  });
  const zones = [];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < 3; c++) zones.push({ row: rows[r], col: COLS[c], samples: 0, inside: 0, windows: new Set(), plumbing: new Set(), entrance: false });
  }
  const at = ({ r, c }) => zones[r * 3 + c];
  const step = 20;
  for (let v = step / 2; v < frame.D; v += step) {
    for (let u = step / 2; u < frame.W; u += step) {
      const z = at(zoneOf(u, v));
      z.samples++;
      if (pointInPoly(frame.toWorld(u, v), shell)) z.inside++;
    }
  }
  const clampF = (f) => ({ u: Math.min(frame.W - 1, Math.max(1, f.u)), v: Math.min(frame.D - 1, Math.max(1, f.v)) });
  for (const w of site.windows) {
    const fa = frame.toFrame(w.a);
    const fb = frame.toFrame(w.b);
    const mid = clampF({ u: (fa.u + fb.u) / 2, v: (fa.v + fb.v) / 2 });
    const alongU = Math.abs(fa.u - fb.u) >= Math.abs(fa.v - fb.v);
    const side = alongU ? (mid.v < frame.D / 2 ? "front" : "back") : mid.u < frame.W / 2 ? "left" : "right";
    at(zoneOf(mid.u, mid.v)).windows.add(side);
  }
  for (const p of site.wet) {
    const f = clampF(frame.toFrame(p));
    at(zoneOf(f.u, f.v)).plumbing.add(p.kind);
  }
  const fe = clampF(frame.toFrame(site.entry));
  at(zoneOf(fe.u, fe.v)).entrance = true;
  return {
    rows,
    cells: zones.map((z) => ({
      row: z.row,
      col: z.col,
      insidePct: z.samples ? Math.round((z.inside / z.samples) * 100) : 0,
      windows: [...z.windows],
      plumbing: [...z.plumbing],
      entrance: z.entrance,
    })),
  };
}

export function zoneAt(site, row, col) {
  return site.zones.cells.find((z) => z.row === row && z.col === col);
}
