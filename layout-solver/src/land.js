// Turns room rectangles (world coordinates) into a labelled grid, partition walls, an access
// tree and doors. Everything is computed on a 10 cm grid clipped to the shell.

import { pt, pointInPoly, dist } from "./geom.js";
import { isPublic } from "./spec.js";

export const CELL = 10;
const DOOR_W = { bath: 75, storage: 70, other: 85 };
const DOOR_EDGE = 10; // clearance from the door to a wall corner

/** Inside-mask of the shell, cached per site. */
const maskCache = new WeakMap();
export function gridOf(site) {
  let g = maskCache.get(site);
  if (g) return g;
  const x0 = Math.floor(site.box.x1 / CELL) * CELL;
  const y0 = Math.floor(site.box.y1 / CELL) * CELL;
  const cols = Math.ceil((site.box.x2 - x0) / CELL);
  const rows = Math.ceil((site.box.y2 - y0) / CELL);
  const inside = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (pointInPoly(pt(x0 + (c + 0.5) * CELL, y0 + (r + 0.5) * CELL), site.shell)) inside[r * cols + c] = 1;
  }
  g = { x0, y0, cols, rows, inside, center: (i) => pt(x0 + ((i % cols) + 0.5) * CELL, y0 + (Math.floor(i / cols) + 0.5) * CELL) };
  maskCache.set(site, g);
  return g;
}

function neighbours(g, i) {
  const c = i % g.cols;
  const r = (i - c) / g.cols;
  return [c > 0 ? i - 1 : -1, c < g.cols - 1 ? i + 1 : -1, r > 0 ? i - g.cols : -1, r < g.rows - 1 ? i + g.cols : -1];
}

/**
 * @param site   result of loadSite
 * @param spec   normalised spec (rooms carry type/name)
 * @param rects  world rectangles {x1,y1,x2,y2} per spec room (same order), or null for a room with no space
 */
export function land(site, spec, rects) {
  const g = gridOf(site);
  const n = g.cols * g.rows;
  const label = new Int16Array(n).fill(-1);
  const painted = new Uint8Array(n);

  // 1. Paint rectangles; when two overlap the smaller room wins so it is not swallowed.
  const order = rects.map((r, i) => ({ i, a: r ? (r.x2 - r.x1) * (r.y2 - r.y1) : 0 })).filter((o) => o.a > 0).sort((p, q) => q.a - p.a);
  for (const { i } of order) {
    const r = rects[i];
    const c1 = Math.max(0, Math.round((r.x1 - g.x0) / CELL));
    const c2 = Math.min(g.cols, Math.round((r.x2 - g.x0) / CELL));
    const r1 = Math.max(0, Math.round((r.y1 - g.y0) / CELL));
    const r2 = Math.min(g.rows, Math.round((r.y2 - g.y0) / CELL));
    for (let y = r1; y < r2; y++) for (let x = c1; x < c2; x++) {
      const k = y * g.cols + x;
      if (g.inside[k]) { label[k] = i; painted[k] = 1; }
    }
  }

  // 2. Keep only the largest connected piece of each room, then grow rooms into every empty cell.
  for (let pass = 0; pass < 3; pass++) {
    keepLargestPieces(g, label);
    growInto(g, label);
  }

  // 3. Per-room statistics.
  const rooms = spec.rooms.map((room, i) => ({ i, id: room.id, type: room.type, name: room.name, cells: 0, sx: 0, sy: 0, absorbed: 0 }));
  for (let k = 0; k < n; k++) {
    const i = label[k];
    if (i < 0) continue;
    const c = g.center(k);
    rooms[i].cells++; rooms[i].sx += c.x; rooms[i].sy += c.y;
    if (!painted[k]) rooms[i].absorbed++;
  }
  const width = clearWidths(g, label, rooms.length);
  for (const r of rooms) {
    r.m2 = (r.cells * CELL * CELL) / 1e4;
    r.absorbedM2 = (r.absorbed * CELL * CELL) / 1e4;
    r.width = width[r.i];
    r.center = r.cells ? pt(r.sx / r.cells, r.sy / r.cells) : null;
  }

  // 4. Groups: public rooms that touch each other share one open space (no wall between them).
  const program = site.program;
  const parent = rooms.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touching = adjacency(g, label, rooms.length);
  for (const [key] of touching) {
    const [a, b] = key.split(",").map(Number);
    if (isPublic(rooms[a].type, program) && isPublic(rooms[b].type, program)) parent[find(a)] = find(b);
  }
  const groupOf = rooms.map((r) => find(r.i));
  const groups = new Map();
  for (const r of rooms) {
    if (!r.cells) continue;
    const gid = groupOf[r.i];
    if (!groups.has(gid)) groups.set(gid, { id: gid, rooms: [], public: false });
    const grp = groups.get(gid);
    grp.rooms.push(r.i);
    if (isPublic(r.type, program)) grp.public = true;
  }

  // 5. Partition walls: grid edges between cells of different groups, merged into straight runs.
  const walls = partitionWalls(g, label, groupOf);

  // 6. Access tree from the group just inside the front door.
  const inward = site.frame.inward;
  const door0 = pt(site.entry.x + inward.x * 25, site.entry.y + inward.y * 25);
  const k0 = Math.floor((door0.y - g.y0) / CELL) * g.cols + Math.floor((door0.x - g.x0) / CELL);
  const rootRoom = k0 >= 0 && k0 < label.length ? label[k0] : -1;
  const root = rootRoom >= 0 ? groupOf[rootRoom] : null;
  const groupEdges = new Map(); // "ga,gb" -> shared boundary edges
  for (const [key, edges] of touching) {
    const [a, b] = key.split(",").map(Number);
    const ga = groupOf[a];
    const gb = groupOf[b];
    if (ga === gb) continue;
    const gk = ga < gb ? `${ga},${gb}` : `${gb},${ga}`;
    if (!groupEdges.has(gk)) groupEdges.set(gk, []);
    groupEdges.get(gk).push(...edges.map((e) => ({ ...e, roomA: a, roomB: b })));
  }
  const shared = (ga, gb) => groupEdges.get(ga < gb ? `${ga},${gb}` : `${gb},${ga}`) || [];
  const kindOf = (gid) => {
    const grp = groups.get(gid);
    if (grp.public) return "public";
    return rooms[grp.rooms[0]].type;
  };
  // Which parent may a private room open into?
  const allowed = (child, par) => {
    const pk = kindOf(par);
    const ck = kindOf(child);
    if (pk === "public") return 1;
    if (pk === "master" && (ck === "bath" || ck === "storage")) return 2; // en-suite
    if ((pk === "bedroom" || pk === "kitchen") && ck === "storage") return 3;
    if (pk === "kitchen" && ck === "public") return 3;
    return 0;
  };
  const reached = new Set(root !== null ? [root] : []);
  const tree = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const gid of groups.keys()) {
      if (reached.has(gid)) continue;
      let best = null;
      for (const pid of reached) {
        const pri = allowed(gid, pid);
        const len = shared(gid, pid).length * CELL;
        if (!pri || len < 75) continue;
        if (!best || pri < best.pri || (pri === best.pri && len > best.len)) best = { pid, pri, len };
      }
      if (best) { tree.push({ child: gid, parent: best.pid }); reached.add(gid); grew = true; }
    }
  }
  const unreached = [...groups.keys()].filter((gid) => !reached.has(gid));

  // 7. Doors on the shared boundary of each tree edge.
  const doors = [];
  const issues = [];
  for (const { child, parent: par } of tree) {
    const childRoom = rooms[groups.get(child).rooms[0]];
    const w = DOOR_W[childRoom.type] || DOOR_W.other;
    const door = placeDoor(g, label, groupOf, child, shared(child, par), w, doors, site);
    if (door) doors.push({ ...door, child, parent: par, room: childRoom.i });
    else issues.push({ code: "NO_DOOR", text: `${childRoom.name} 找不到開門的位置` });
  }

  return { g, label, rooms, groups, groupOf, root, rootRoom, tree, unreached, walls, doors, issues };
}

function keepLargestPieces(g, label) {
  const seen = new Uint8Array(label.length);
  const best = new Map(); // room -> largest component cells
  const comps = [];
  for (let k = 0; k < label.length; k++) {
    if (label[k] < 0 || seen[k]) continue;
    const room = label[k];
    const cells = [k];
    seen[k] = 1;
    for (let q = 0; q < cells.length; q++) for (const m of neighbours(g, cells[q])) {
      if (m >= 0 && !seen[m] && label[m] === room) { seen[m] = 1; cells.push(m); }
    }
    comps.push({ room, cells });
    if (!best.has(room) || best.get(room).length < cells.length) best.set(room, cells);
  }
  for (const c of comps) if (best.get(c.room) !== c.cells) for (const k of c.cells) label[k] = -1;
}

/** Multi-source BFS: every unlabelled inside cell joins the nearest labelled room. */
function growInto(g, label) {
  let frontier = [];
  for (let k = 0; k < label.length; k++) if (label[k] >= 0) frontier.push(k);
  while (frontier.length) {
    const next = [];
    for (const k of frontier) for (const m of neighbours(g, k)) {
      if (m >= 0 && g.inside[m] && label[m] < 0) { label[m] = label[k]; next.push(m); }
    }
    frontier = next;
  }
}

/**
 * Clear width of each room: twice the largest Chebyshev distance from a room cell to a cell
 * outside the room, i.e. the side of the biggest axis-aligned square that fits inside.
 */
function clearWidths(g, label, count) {
  const { cols, rows } = g;
  const d = new Float32Array(cols * rows);
  const BIG = 1e6;
  for (let k = 0; k < d.length; k++) d[k] = label[k] < 0 ? 0 : BIG;
  const same = (k, m) => m >= 0 && label[m] === label[k];
  // forward pass
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const k = r * cols + c;
    if (!d[k]) continue;
    let v = d[k];
    for (const [dc, dr] of [[-1, 0], [-1, -1], [0, -1], [1, -1]]) {
      const cc = c + dc, rr = r + dr;
      const m = cc >= 0 && cc < cols && rr >= 0 ? rr * cols + cc : -1;
      v = Math.min(v, same(k, m) ? d[m] + 1 : 1);
    }
    d[k] = v;
  }
  for (let r = rows - 1; r >= 0; r--) for (let c = cols - 1; c >= 0; c--) {
    const k = r * cols + c;
    if (!d[k]) continue;
    let v = d[k];
    for (const [dc, dr] of [[1, 0], [1, 1], [0, 1], [-1, 1]]) {
      const cc = c + dc, rr = r + dr;
      const m = cc >= 0 && cc < cols && rr < rows ? rr * cols + cc : -1;
      v = Math.min(v, same(k, m) ? d[m] + 1 : 1);
    }
    d[k] = v;
  }
  const out = new Array(count).fill(0);
  for (let k = 0; k < d.length; k++) if (label[k] >= 0) out[label[k]] = Math.max(out[label[k]], d[k]);
  // d counts cells to the outside (1 = touches it): a room 2d cells wide (even) or 2d-1 (odd)
  // has peak d, so 2d cells minus half a cell is within half a cell of the true width.
  return out.map((v) => Math.max(0, 2 * v * CELL - CELL / 2));
}

/** Map "a,b" (a<b room indices) -> list of unit grid edges they share. */
function adjacency(g, label, count) {
  void count;
  const out = new Map();
  const add = (a, b, e) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(e);
  };
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const k = r * g.cols + c;
    const a = label[k];
    if (a < 0) continue;
    if (c + 1 < g.cols) { const b = label[k + 1]; if (b >= 0 && b !== a) add(a, b, { o: "V", line: c + 1, at: r, cellA: k, cellB: k + 1 }); }
    if (r + 1 < g.rows) { const b = label[k + g.cols]; if (b >= 0 && b !== a) add(a, b, { o: "H", line: r + 1, at: c, cellA: k, cellB: k + g.cols }); }
  }
  return out;
}

/** Straight partition runs in world coordinates. */
function partitionWalls(g, label, groupOf) {
  const diff = (k, m) => label[k] >= 0 && label[m] >= 0 && groupOf[label[k]] !== groupOf[label[m]];
  const walls = [];
  // vertical walls on grid line x = c
  for (let c = 1; c < g.cols; c++) {
    let start = -1;
    for (let r = 0; r <= g.rows; r++) {
      const on = r < g.rows && diff(r * g.cols + c - 1, r * g.cols + c);
      if (on && start < 0) start = r;
      if (!on && start >= 0) {
        walls.push({ a: pt(g.x0 + c * CELL, g.y0 + start * CELL), b: pt(g.x0 + c * CELL, g.y0 + r * CELL) });
        start = -1;
      }
    }
  }
  for (let r = 1; r < g.rows; r++) {
    let start = -1;
    for (let c = 0; c <= g.cols; c++) {
      const on = c < g.cols && diff((r - 1) * g.cols + c, r * g.cols + c);
      if (on && start < 0) start = c;
      if (!on && start >= 0) {
        walls.push({ a: pt(g.x0 + start * CELL, g.y0 + r * CELL), b: pt(g.x0 + c * CELL, g.y0 + r * CELL) });
        start = -1;
      }
    }
  }
  return walls;
}

/**
 * Pick a door position on the boundary between a child group and its parent.
 * The leaf swings into the child room; its quarter-circle must stay inside the child and must
 * not overlap another door's swing.
 */
function placeDoor(g, label, groupOf, child, edges, width, placed, site) {
  // Group unit edges into straight runs (same orientation and grid line, contiguous).
  const runs = [];
  const sorted = edges.slice().sort((p, q) => (p.o === q.o ? (p.line === q.line ? p.at - q.at : p.line - q.line) : p.o < q.o ? -1 : 1));
  for (const e of sorted) {
    const last = runs[runs.length - 1];
    if (last && last.o === e.o && last.line === e.line && last.to === e.at) { last.to = e.at + 1; last.edges.push(e); }
    else runs.push({ o: e.o, line: e.line, from: e.at, to: e.at + 1, edges: [e] });
  }
  const inChild = (p) => {
    const c = Math.floor((p.x - g.x0) / CELL);
    const r = Math.floor((p.y - g.y0) / CELL);
    if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return false;
    const l = label[r * g.cols + c];
    return l >= 0 && groupOf[l] === child;
  };
  let best = null;
  for (const run of runs) {
    const len = (run.to - run.from) * CELL;
    if (len < width + 2 * DOOR_EDGE) continue;
    // Which side of the line is the child? Check the first edge's cells.
    const e0 = run.edges[0];
    const childIsB = groupOf[label[e0.cellB]] === child;
    const sign = childIsB ? 1 : -1; // +: towards increasing x (V) or y (H)
    const along = run.o === "V" ? pt(0, 1) : pt(1, 0);
    const across = run.o === "V" ? pt(sign, 0) : pt(0, sign);
    const base = run.o === "V" ? pt(g.x0 + run.line * CELL, g.y0 + run.from * CELL) : pt(g.x0 + run.from * CELL, g.y0 + run.line * CELL);
    for (let s = DOOR_EDGE; s + width + DOOR_EDGE <= len + 1e-6; s += CELL) {
      for (const hingeAtStart of [true, false]) {
        const p1 = pt(base.x + along.x * s, base.y + along.y * s);
        const p2 = pt(base.x + along.x * (s + width), base.y + along.y * (s + width));
        const hinge = hingeAtStart ? p1 : p2;
        const tip = hingeAtStart ? p2 : p1;
        const fan = [hinge];
        for (let t = 0; t <= 6; t++) {
          const ang = (Math.PI / 2) * (t / 6);
          const dx = (tip.x - hinge.x) / width;
          const dy = (tip.y - hinge.y) / width;
          fan.push(pt(hinge.x + width * (Math.cos(ang) * dx + Math.sin(ang) * across.x), hinge.y + width * (Math.cos(ang) * dy + Math.sin(ang) * across.y)));
        }
        const probes = fan.slice(1).map((p) => pt(p.x + across.x * 3, p.y + across.y * 3)).concat([pt((hinge.x + tip.x) / 2 + across.x * width * 0.5, (hinge.y + tip.y) / 2 + across.y * width * 0.5)]);
        if (!probes.every(inChild)) continue;
        if (placed.some((d) => fansClash(d.fan, fan))) continue;
        const toCorner = Math.min(s, len - s - width);
        const mid = pt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        const fromEntry = dist(mid, site.entry);
        // Prefer: hinge near the closer corner, door near a corner, away from the front door.
        let score = toCorner;
        score += (hingeAtStart ? s : len - s - width) > toCorner + 1 ? 15 : 0;
        if (fromEntry < 150) score += 400 + (150 - fromEntry) * 2;
        if (!best || score < best.score) best = { score, a: p1, b: p2, hinge, tip, fan, width, o: run.o };
      }
    }
  }
  return best;
}

function fansClash(f1, f2) {
  const box = (f) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of f) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
    return { x1, y1, x2, y2 };
  };
  const a = box(f1);
  const b = box(f2);
  return a.x1 < b.x2 - 2 && b.x1 < a.x2 - 2 && a.y1 < b.y2 - 2 && b.y1 < a.y2 - 2;
}
