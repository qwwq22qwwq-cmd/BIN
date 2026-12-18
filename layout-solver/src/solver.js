// Spec -> rectangles -> landed plan, searched with simulated annealing.
//
// The spec says which row band (front/middle/back) and which column span each room occupies.
// That fixes a *slicing structure*: rows stacked by depth, each row cut into slots across the
// width, and each slot shared by one or more rooms (split side by side or front to back).
// The free variables are the relative sizes at every level; the annealer tunes them against
// the rule checks.

import { ROWS } from "./site.js";
import { SPAN, MIN, specProblems } from "./spec.js";
import { land } from "./land.js";
import { check } from "./check.js";
import { rng, gauss } from "./geom.js";

const SNAP = 10;
const snap = (x) => Math.round(x / SNAP) * SNAP;

/** Build the slicing structure for a spec. */
export function structure(spec, site, opts = {}) {
  const orderIdx = (id) => {
    const k = spec.order.indexOf(id);
    return k < 0 ? 100 : k;
  };
  const rowsUsed = ROWS.filter((row) => spec.rooms.some((r) => r.row === row));
  const nominalDepth = site.frame.D / Math.max(1, rowsUsed.length);
  return rowsUsed.map((row) => {
    const members = spec.rooms.map((r, i) => ({ r, i })).filter((m) => m.r.row === row);
    // cells[c]: rooms covering column c
    let cells = [0, 1, 2].map((c) => members.filter((m) => SPAN[m.r.col][0] <= c && c < SPAN[m.r.col][1]).map((m) => m.i));
    // Empty columns borrow their neighbour's rooms (the neighbour stretches over them).
    for (let pass = 0; pass < 2; pass++) {
      cells = cells.map((set, c) => (set.length ? set : (cells[c - 1]?.length ? cells[c - 1] : cells[c + 1] || []).slice()));
    }
    // A room present in several columns forces those columns to share the same set of rooms.
    for (let changed = true, guard = 0; changed && guard < 6; guard++) {
      changed = false;
      for (const m of members) {
        const where = [0, 1, 2].filter((c) => cells[c].includes(m.i));
        if (where.length < 2) continue;
        const lo = where[0];
        const hi = where[where.length - 1];
        const union = [...new Set(cells.slice(lo, hi + 1).flat())].sort((a, b) => a - b);
        for (let c = lo; c <= hi; c++) if (cells[c].join() !== union.join()) { cells[c] = union.slice(); changed = true; }
      }
    }
    const slots = [];
    for (let c = 0; c < 3; c++) {
      const key = cells[c].slice().sort((a, b) => a - b).join(",");
      const last = slots[slots.length - 1];
      if (last && last.key === key) last.c1 = c + 1;
      else slots.push({ key, c0: c, c1: c + 1, rooms: cells[c].slice() });
    }
    for (const s of slots) {
      s.rooms.sort((a, b) => orderIdx(spec.rooms[a].id) - orderIdx(spec.rooms[b].id) || a - b);
      if (opts.reverse) s.rooms.reverse();
      const width = ((s.c1 - s.c0) / 3) * site.frame.W;
      s.dir = width >= 0.9 * nominalDepth ? "side" : "stack"; // split across the longer side
      if (opts.flip && s.rooms.length > 1) s.dir = s.dir === "side" ? "stack" : "side";
    }
    return { row, slots: slots.filter((s) => s.rooms.length) };
  });
}

/** Initial weights: every level is split in proportion to the area shares beneath it. */
export function initialParams(spec, struct) {
  const share = (i) => spec.rooms[i].share;
  const slotShare = (s) => s.rooms.reduce((t, i) => t + share(i), 0);
  return {
    rows: struct.map((row) => {
      const total = row.slots.reduce((t, s) => t + slotShare(s), 0);
      // a row's depth is its area divided by the width it spans (rooms per column matter)
      const cols = row.slots.reduce((t, s) => t + (s.c1 - s.c0), 0) || 3;
      return (total * 3) / cols;
    }),
    slots: struct.map((row) => row.slots.map((s) => slotShare(s))), // same depth, so width follows area
    subs: struct.map((row) => row.slots.map((s) => s.rooms.map(share))),
  };
}

/**
 * Start the front row with the entry slot already framing the front door, so the door opens
 * into the 玄關 instead of whatever room happens to be there.
 */
export function seatEntry(site, spec, struct, params) {
  const ri = struct.findIndex((row) => row.slots.some((s) => s.rooms.length === 1 && spec.rooms[s.rooms[0]].type === "entry"));
  if (ri < 0) return params;
  const row = struct[ri];
  const si = row.slots.findIndex((s) => s.rooms.length === 1 && spec.rooms[s.rooms[0]].type === "entry");
  const { W } = site.frame;
  const eu = site.frame.toFrame(site.entry).u;
  let a = Math.max(0, eu - 80);
  let b = Math.min(W, eu + 80);
  if (si === 0) a = 0;
  if (si === row.slots.length - 1) b = W;
  const left = row.slots.slice(0, si);
  const right = row.slots.slice(si + 1);
  if ((left.length && a < 120 * left.length) || (right.length && W - b < 120 * right.length)) return params;
  const share = (s) => s.rooms.reduce((t, i) => t + spec.rooms[i].share, 0);
  const sumL = left.reduce((t, s) => t + share(s), 0) || 1;
  const sumR = right.reduce((t, s) => t + share(s), 0) || 1;
  const next = { ...params, slots: params.slots.slice() };
  next.slots[ri] = row.slots.map((s, k) => (k < si ? (share(s) / sumL) * a : k === si ? b - a : (share(s) / sumR) * (W - b)));
  return next;
}

const cumulate = (weights, total) => {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const cuts = [0];
  let acc = 0;
  for (const w of weights) { acc += (w / sum) * total; cuts.push(snap(acc)); }
  cuts[cuts.length - 1] = total;
  return cuts;
};

/** Rectangles (world coordinates) for every spec room, from structure + params. */
export function rectsOf(site, spec, struct, params) {
  const { W, D, toWorld } = site.frame;
  const rects = spec.rooms.map(() => null);
  const vCuts = cumulate(params.rows, D);
  struct.forEach((row, ri) => {
    const v0 = vCuts[ri];
    const v1 = vCuts[ri + 1];
    const uCuts = cumulate(params.slots[ri], W);
    row.slots.forEach((slot, si) => {
      const u0 = uCuts[si];
      const u1 = uCuts[si + 1];
      const span = slot.dir === "side" ? u1 - u0 : v1 - v0;
      const inner = cumulate(params.subs[ri][si], span);
      slot.rooms.forEach((roomIdx, k) => {
        const f = slot.dir === "side"
          ? { u0: u0 + inner[k], u1: u0 + inner[k + 1], v0, v1 }
          : { u0, u1, v0: v0 + inner[k], v1: v0 + inner[k + 1] };
        if (f.u1 - f.u0 < SNAP || f.v1 - f.v0 < SNAP) return;
        const p = toWorld(f.u0, f.v0);
        const q = toWorld(f.u1, f.v1);
        rects[roomIdx] = { x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) };
      });
    });
  });
  return rects;
}

export function evaluate(site, spec, struct, params) {
  const rects = rectsOf(site, spec, struct, params);
  const landed = land(site, spec, rects);
  const result = check(site, spec, landed);
  // Soft preference: stay close to the requested shares (small next to any rule).
  const totalShare = spec.rooms.reduce((t, r) => t + r.share, 0) || 1;
  let soft = 0;
  for (const r of landed.rooms) {
    const target = (spec.rooms[r.i].share / totalShare) * site.areaM2;
    soft += 0.8 * Math.abs(r.m2 - Math.max(target, MIN[r.type]?.m2 || 0));
  }
  return { rects, landed, check: result, score: result.score + soft };
}

const cloneParams = (p) => ({ rows: p.rows.slice(), slots: p.slots.map((s) => s.slice()), subs: p.subs.map((r) => r.map((s) => s.slice())) });

/** Simulated annealing over the relative sizes. Deterministic for a given seed. */
export function anneal(site, spec, struct, params, { evals = 240, seed = 1, deadline = Infinity } = {}) {
  const rand = rng(seed);
  // All weight vectors that have something to trade.
  const handles = [];
  if (params.rows.length > 1) handles.push((p) => p.rows);
  params.slots.forEach((s, ri) => { if (s.length > 1) handles.push((p) => p.slots[ri]); });
  params.subs.forEach((row, ri) => row.forEach((s, si) => { if (s.length > 1) handles.push((p) => p.subs[ri][si]); }));

  let cur = { params, ...evaluate(site, spec, struct, params) };
  let best = cur;
  let used = 1;
  let sinceBest = 0;
  while (used < evals && handles.length && Date.now() < deadline) {
    const t = used / evals;
    const sigma = 0.35 * (1 - t) + 0.03;
    const temp = 300 * Math.pow(1 - t, 2) + 1;
    const next = cloneParams(cur.params);
    const vec = handles[Math.floor(rand() * handles.length)](next);
    const k = Math.floor(rand() * vec.length);
    vec[k] = Math.max(0.2, vec[k] * Math.exp(sigma * gauss(rand)));
    const cand = { params: next, ...evaluate(site, spec, struct, next) };
    used++;
    if (cand.score < cur.score || rand() < Math.exp((cur.score - cand.score) / temp)) cur = cand;
    if (cur.score < best.score - 1e-6) { best = cur; sinceBest = 0; } else sinceBest++;
    if (best.check.ok && sinceBest > 60) break;
  }
  return { ...best, evals: used };
}

/** Structural variants tried when the plan as given cannot be made to pass. */
export function variants(spec, site) {
  const out = [{ label: "照規劃", spec, opts: {} }];
  out.push({ label: "換切分方向", spec, opts: { flip: true } });
  out.push({ label: "換前後順序", spec, opts: { reverse: true } });
  const hasCorridor = spec.rooms.some((r) => r.type === "corridor");
  const rowsUsed = new Set(spec.rooms.map((r) => r.row));
  if (!hasCorridor && rowsUsed.size >= 2) {
    const id = "auto_corr";
    const extra = { id, type: "corridor", name: "走道", row: "middle", col: "full", share: 6 };
    const moved = spec.rooms.map((r) => (r.row === "middle" ? { ...r, row: ["master", "bedroom", "bath", "study", "storage"].includes(r.type) ? "back" : "front" } : r));
    out.push({ label: "補一條走道", spec: { ...spec, rooms: [...moved, extra], links: spec.links.slice(), order: spec.order.slice() }, opts: {} });
  }
  if (site.zones.rows.length === 2 && spec.rooms.some((r) => r.row === "middle" && r.type !== "corridor")) {
    const rooms = spec.rooms.map((r) => (r.row === "middle" && r.type !== "corridor" ? { ...r, row: ["master", "bedroom", "bath", "study", "storage"].includes(r.type) ? "back" : "front" } : r));
    out.push({ label: "深度不夠：中排併入前後", spec: { ...spec, rooms }, opts: {} });
  }
  return out;
}

/**
 * Solve one spec: try each structural variant with a share of the budget, keep the best.
 * Stops trying further variants once one passes every rule.
 */
export function solve(site, spec, { evals = 900, seed = 7, timeMs = 15000 } = {}) {
  const started = Date.now();
  const problems = specProblems(spec, site.program);
  if (problems.length) return { ok: false, spec, why: problems.map((p) => `規劃不可行：${p}`), tries: [], ms: 0 };
  const list = variants(spec, site);
  const per = Math.max(80, Math.floor(evals / list.length));
  const tries = [];
  let best = null;
  for (const [n, v] of list.entries()) {
    const struct = structure(v.spec, site, v.opts);
    const res = anneal(site, v.spec, struct, seatEntry(site, v.spec, struct, initialParams(v.spec, struct)), { evals: per, seed: seed + n * 101, deadline: started + timeMs });
    tries.push({ label: v.label, score: Math.round(res.score), ok: res.check.ok, evals: res.evals, fails: res.check.fails.map((f) => f.code) });
    if (!best || res.score < best.score) best = { ...res, variant: v.label, spec: v.spec, struct };
    if (res.check.ok) break;
    if (Date.now() > started + timeMs) break;
  }
  // No variant passed: polish the best one a few more rounds from where it stopped.
  for (let round = 1; round <= 3 && !best.check.ok && Date.now() < started + timeMs; round++) {
    const res = anneal(site, best.spec, best.struct, best.params, { evals: per, seed: seed + 7919 * round, deadline: started + timeMs });
    tries.push({ label: `${best.variant}（再磨 ${round}）`, score: Math.round(res.score), ok: res.check.ok, evals: res.evals, fails: res.check.fails.map((f) => f.code) });
    if (res.score < best.score) best = { ...res, variant: best.variant, spec: best.spec, struct: best.struct };
  }
  return {
    ok: best.check.ok,
    spec: best.spec,
    variant: best.variant,
    rects: best.rects,
    landed: best.landed,
    check: best.check,
    tries,
    ms: Date.now() - started,
  };
}
