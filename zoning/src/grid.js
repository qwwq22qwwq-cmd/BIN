// Raster room detection. Every cell knows what blocks it (wall, bridge, divider) or is free;
// free cells that cannot reach the edge of the grid are inside a room.

import { segDist2, capsuleBox } from "./geom.js";

export const FREE = 0, WALL = 1, BRIDGE = 2, DIVIDER = 3;
export const MIN_ROOM_M2 = 0.8;

/**
 * cell size: `cell` cm (default 5), coarsened so the grid is never much larger than ~maxCells per side.
 * A cell is blocked when its centre lies inside a capsule. Real walls win over bridges and dividers.
 */
export function buildGrid(caps, { cell = 5, maxCells = 400, margin = 60 } = {}) {
  if (!caps.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const c of caps) {
    const b = capsuleBox(c);
    x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2);
  }
  const size = Math.max(cell, Math.ceil(Math.max(x2 - x1, y2 - y1) / maxCells));
  const x0 = x1 - margin, y0 = y1 - margin;
  const cols = Math.ceil((x2 - x1 + 2 * margin) / size), rows = Math.ceil((y2 - y1 + 2 * margin) / size);
  const block = new Uint8Array(cols * rows);
  const rank = { wall: WALL, bridge: BRIDGE, divider: DIVIDER };
  // bridges and dividers are thin; make sure they are at least one cell wide so nothing leaks past them
  const order = caps.slice().sort((a, b) => rank[b.kind] - rank[a.kind]); // dividers first, walls last (walls overwrite)
  for (const c of order) {
    const r = c.kind === "wall" ? c.r : Math.max(c.r, size / 2 + 0.5);
    const b = capsuleBox({ ...c, r });
    const i1 = Math.max(0, Math.floor((b.x1 - x0) / size)), i2 = Math.min(cols - 1, Math.floor((b.x2 - x0) / size));
    const j1 = Math.max(0, Math.floor((b.y1 - y0) / size)), j2 = Math.min(rows - 1, Math.floor((b.y2 - y0) / size));
    for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) {
      if (segDist2(x0 + (i + 0.5) * size, y0 + (j + 0.5) * size, c) <= r * r) block[j * cols + i] = rank[c.kind];
    }
  }
  return { x0, y0, cols, rows, size, block, caps };
}

export const cellAt = (g, x, y) => {
  const i = Math.floor((x - g.x0) / g.size), j = Math.floor((y - g.y0) / g.size);
  return i >= 0 && j >= 0 && i < g.cols && j < g.rows ? j * g.cols + i : -1;
};
export const centre = (g, k) => ({ x: g.x0 + ((k % g.cols) + 0.5) * g.size, y: g.y0 + (((k / g.cols) | 0) + 0.5) * g.size });

function* neighbours(g, k) {
  const i = k % g.cols;
  if (i > 0) yield k - 1;
  if (i < g.cols - 1) yield k + 1;
  if (k >= g.cols) yield k - g.cols;
  if (k < g.cols * (g.rows - 1)) yield k + g.cols;
}

/** All enclosed regions, largest first. Regions smaller than minM2 are dropped (gaps in wall corners). */
export function findRegions(g, { minM2 = MIN_ROOM_M2 } = {}) {
  const label = new Int32Array(g.cols * g.rows).fill(-1);
  const regions = [];
  const OUT = -2;
  for (let s = 0; s < label.length; s++) {
    if (label[s] !== -1 || g.block[s]) continue;
    const cells = [s];
    let open = false;
    label[s] = -3; // visiting
    for (let n = 0; n < cells.length; n++) {
      const k = cells[n];
      const i = k % g.cols, j = (k / g.cols) | 0;
      if (i === 0 || j === 0 || i === g.cols - 1 || j === g.rows - 1) open = true;
      for (const m of neighbours(g, k)) if (label[m] === -1 && !g.block[m]) { label[m] = -3; cells.push(m); }
    }
    const tooSmall = cells.length * g.size * g.size < minM2 * 1e4;
    const id = open || tooSmall ? OUT : regions.length;
    for (const k of cells) label[k] = id;
    if (id >= 0) regions.push({ id, cells });
  }
  // largest first, relabelled
  regions.sort((a, b) => b.cells.length - a.cells.length);
  regions.forEach((r, i) => { r.id = i; for (const k of r.cells) label[k] = i; });
  return { regions, label };
}

/**
 * Area of a set of cells, in cm². Raw cell count is off by up to half a cell along every wall;
 * along real walls the true wall face is measured and the difference added back.
 */
export function cellsArea(g, cells) {
  const s = g.size;
  const walls = g.caps.filter((c) => c.kind === "wall");
  const faceGap = (x, y) => {
    let best = Infinity;
    for (const c of walls) best = Math.min(best, Math.sqrt(segDist2(x, y, c)) - c.r);
    return Math.max(-s / 2, Math.min(s, best));
  };
  let extra = 0;
  for (const k of cells) {
    const p = centre(g, k);
    const i = k % g.cols;
    if (i > 0 && g.block[k - 1] === WALL) extra += faceGap(p.x - s / 2, p.y);
    if (i < g.cols - 1 && g.block[k + 1] === WALL) extra += faceGap(p.x + s / 2, p.y);
    if (k >= g.cols && g.block[k - g.cols] === WALL) extra += faceGap(p.x, p.y - s / 2);
    if (k < g.cols * (g.rows - 1) && g.block[k + g.cols] === WALL) extra += faceGap(p.x, p.y + s / 2);
  }
  return cells.length * s * s + extra * s;
}

/** Outline(s) of a cell set as polygons on cell edges (outer loops counter-clockwise, holes clockwise). */
export function outline(g, cells) {
  const set = new Set(cells);
  const s = g.size;
  const key = (x, y) => `${x},${y}`;
  const next = new Map(); // vertex "i,j" → outgoing boundary edges (each cell edge walked once, region on one side)
  const add = (ax, ay, bx, by) => {
    const k = key(ax, ay);
    if (!next.has(k)) next.set(k, []);
    next.get(k).push([bx, by]);
  };
  for (const k of cells) {
    const i = k % g.cols, j = (k / g.cols) | 0;
    if (j === 0 || !set.has(k - g.cols)) add(i + 1, j, i, j);
    if (j === g.rows - 1 || !set.has(k + g.cols)) add(i, j + 1, i + 1, j + 1);
    if (i === 0 || !set.has(k - 1)) add(i, j, i, j + 1);
    if (i === g.cols - 1 || !set.has(k + 1)) add(i + 1, j + 1, i + 1, j);
  }
  const loops = [];
  for (const [start, outs] of next) {
    while (outs.length) {
      const loop = [];
      let [cx, cy] = start.split(",").map(Number);
      let cur = start;
      do {
        loop.push({ x: cx, y: cy });
        const list = next.get(cur);
        [cx, cy] = list.pop();
        cur = key(cx, cy);
      } while (cur !== start && next.get(cur)?.length);
      // drop collinear points
      const simple = loop.filter((p, i) => {
        const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length];
        return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) !== 0;
      });
      loops.push(simple.map((p) => ({ x: g.x0 + p.x * s, y: g.y0 + p.y * s })));
    }
  }
  return loops;
}
