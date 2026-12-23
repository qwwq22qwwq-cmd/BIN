// Zones: turn rooms found from walls, plus what the user marked, into "which zone owns each cell".
//
// The user can mark space three ways, from light to heavy:
//   labels  [{ id, name, at:[x,y] }]                  the whole enclosed room at that point has this name
//   blocks  [{ id, name, box:[x1,y1,x2,y2], color }]  part of an open room is this zone (smaller blocks win)
//   dividers[{ id, pts:[[x,y],...] }]                 an invisible partition; snapped to the walls, splits rooms
// Everything downstream (areas, estimates) reads the same ownership table.

import { toPt, normBox, inBox } from "./geom.js";
import { wallCapsules, doorBridges, snapDivider, dividerCapsules, GAP_MAX } from "./walls.js";
import { buildGrid, findRegions, cellsArea, outline, cellAt, centre, DIVIDER, MIN_ROOM_M2 } from "./grid.js";

export const M2_PER_PING = 3.3058;

export function partition(plan, opt = {}) {
  const walls = wallCapsules(plan.walls);
  const bridges = opt.bridges === false ? [] : doorBridges(walls, { gapMax: opt.gapMax ?? GAP_MAX });
  // dividers snap to walls and to dividers drawn before them
  const dividers = [];
  for (const [i, d] of (plan.dividers || []).entries()) {
    const others = walls.concat(bridges, dividers.flatMap((x) => x.caps)); // a door gap counts as a wall here
    const snap = snapDivider(d.pts, others);
    dividers.push({ id: d.id || `div${i + 1}`, pts: snap.pts, snapped: snap.ok, caps: dividerCapsules(snap.pts, d.id || `div${i + 1}`) });
  }
  const g = buildGrid(walls.concat(bridges, dividers.flatMap((d) => d.caps)), { cell: opt.cell ?? 5 });
  if (!g) return { rooms: [], zones: [], warnings: [{ type: "empty", text: "沒有牆" }], bridges, dividers };
  const { regions, label } = findRegions(g, { minM2: opt.minM2 ?? MIN_ROOM_M2 });

  // which region a point is in; a point that fell on a wall looks at the nearest free cell within 3 cells
  const regionAt = (p) => {
    const k = cellAt(g, p.x, p.y);
    if (k < 0) return -1;
    if (label[k] >= 0) return label[k];
    let best = -1, bd = Infinity;
    const i0 = k % g.cols, j0 = (k / g.cols) | 0;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) continue;
      const r = label[j * g.cols + i];
      if (r >= 0 && di * di + dj * dj < bd) { bd = di * di + dj * dj; best = r; }
    }
    return best;
  };

  const labels = (plan.labels || []).map((l, i) => ({ id: l.id || `lb${i + 1}`, name: l.name, at: toPt(l.at) }));
  const blocks = (plan.blocks || []).map((b, i) => ({ id: b.id || `bk${i + 1}`, name: b.name, color: b.color || null, box: normBox(b.box) }))
    .map((b) => ({ ...b, area: (b.box.x2 - b.box.x1) * (b.box.y2 - b.box.y1) }));

  // zones: one per block, then one "rest" zone per region
  const zones = [];
  for (const b of blocks) zones.push({ id: b.id, kind: "block", names: [b.name], labelIds: [b.id], color: b.color, box: b.box, region: null, regions: [], cells: [] });
  const restOf = regions.map((r) => {
    const z = { id: `room${r.id + 1}`, kind: "room", names: [], labelIds: [], color: null, region: r.id, regions: [r.id], cells: [] };
    zones.push(z);
    return z;
  });

  // a block claims the region it covers most, and any region it covers at least half of
  const claims = blocks.map(() => new Set());
  blocks.forEach((b, bi) => {
    const cover = new Map();
    for (const r of regions) for (const k of r.cells) {
      const p = centre(g, k);
      if (inBox(b.box, p.x, p.y)) cover.set(r.id, (cover.get(r.id) || 0) + 1);
    }
    let top = -1, topN = 0;
    for (const [rid, n] of cover) if (n > topN) { top = rid; topN = n; }
    for (const [rid, n] of cover) if (rid === top || n >= regions[rid].cells.length / 2) claims[bi].add(rid);
    zones[bi].covered = [...cover.values()].reduce((s, n) => s + n, 0);
  });

  // ownership, smallest block first
  const bySize = blocks.map((b, i) => i).sort((a, b) => blocks[a].area - blocks[b].area);
  const owner = new Int32Array(g.cols * g.rows).fill(-1);
  for (const r of regions) for (const k of r.cells) {
    const p = centre(g, k);
    let zi = blocks.length + r.id;
    for (const bi of bySize) if (claims[bi].has(r.id) && inBox(blocks[bi].box, p.x, p.y)) { zi = bi; break; }
    owner[k] = zi;
  }
  // cells under a divider go to the neighbouring zones, so drawing a divider does not eat floor area
  let todo = [];
  for (let k = 0; k < owner.length; k++) if (g.block[k] === DIVIDER) todo.push(k);
  for (let round = 0; round < 8 && todo.length; round++) {
    const left = [], set = [];
    for (const k of todo) {
      const i = k % g.cols;
      const n = [i > 0 ? k - 1 : -1, k - g.cols, i < g.cols - 1 ? k + 1 : -1, k + g.cols].find((m) => m >= 0 && m < owner.length && owner[m] >= 0);
      if (n === undefined) left.push(k); else set.push([k, owner[n]]);
    }
    if (!set.length) break;
    for (const [k, z] of set) owner[k] = z;
    todo = left;
  }
  for (let k = 0; k < owner.length; k++) if (owner[k] >= 0) zones[owner[k]].cells.push(k);
  blocks.forEach((b, bi) => { zones[bi].regions = [...claims[bi]]; });

  // point labels name the zone they stand in
  const zoneAt = (p) => {
    const k = cellAt(g, p.x, p.y);
    if (k >= 0 && owner[k] >= 0) return owner[k];
    const r = regionAt(p);
    if (r < 0) return -1;
    // on a wall: nearest owned cell of that region
    let best = -1, bd = Infinity;
    for (const c of regions[r].cells) {
      const q = centre(g, c), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d < bd) { bd = d; best = owner[c]; }
    }
    return best;
  };
  const warnings = [];
  for (const l of labels) {
    const zi = zoneAt(l.at);
    if (zi < 0) { warnings.push({ type: "outside", ids: [l.id], text: `「${l.name}」標在室外或牆裡，沒有對到任何空間` }); continue; }
    const z = zones[zi];
    z.labelIds.push(l.id);
    if (!z.names.includes(l.name)) z.names.push(l.name);
  }

  for (const z of zones) {
    z.areaM2 = Math.round(cellsArea(g, z.cells) / 100) / 100;
    z.ping = Math.round((z.areaM2 / M2_PER_PING) * 100) / 100;
    z.name = z.names.length ? z.names.join("／") : null;
    z.outline = z.cells.length ? outline(g, z.cells) : [];
    if (z.cells.length) {
      let x = 0, y = 0;
      for (const k of z.cells) { const p = centre(g, k); x += p.x; y += p.y; }
      // centroid may fall outside an L-shaped zone: use the zone cell closest to it
      const c = { x: x / z.cells.length, y: y / z.cells.length };
      let best = z.cells[0], bd = Infinity;
      for (const k of z.cells) { const p = centre(g, k), d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2; if (d < bd) { bd = d; best = k; } }
      z.anchor = centre(g, best);
    }
  }

  // warnings
  zones.forEach((z) => {
    if (z.kind === "block" && !z.covered) {
      z.outside = true;
      z.areaM2 = Math.round(((z.box.x2 - z.box.x1) * (z.box.y2 - z.box.y1)) / 100) / 100;
      warnings.push({ type: "outside", ids: z.labelIds, text: `色塊「${z.names[0]}」在室外，面積改用框的大小` });
    } else if (z.kind === "block" && !z.cells.length) {
      warnings.push({ type: "covered", ids: z.labelIds, text: `色塊「${z.names[0]}」被其他色塊整個蓋住了` });
    } else if (z.kind === "room" && z.names.length > 1) {
      warnings.push({ type: "multi", ids: z.labelIds, zone: z.id, text: `同一塊空間有 ${z.names.length} 個名字（${z.names.join("、")}），面積分不出各自多少` });
    } else if (z.kind === "room" && z.labelIds.length && !z.cells.length) {
      warnings.push({ type: "covered", ids: z.labelIds, text: `「${z.names.join("、")}」所在的空間整個被色塊蓋住了` });
    } else if (z.kind === "room" && !z.names.length && z.cells.length) {
      warnings.push({ type: "unnamed", ids: [], zone: z.id, text: `有一塊 ${z.areaM2} m² 的空間還沒命名` });
    }
  });
  for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
    const A = blocks[a].box, B = blocks[b].box;
    const w = Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1), h = Math.min(A.y2, B.y2) - Math.max(A.y1, B.y1);
    if (w <= 0 || h <= 0) continue;
    const contains = (P, Q) => P.x1 <= Q.x1 && P.y1 <= Q.y1 && P.x2 >= Q.x2 && P.y2 >= Q.y2;
    if (contains(A, B) || contains(B, A)) continue; // nesting is allowed: the smaller one wins
    warnings.push({ type: "overlap", ids: [blocks[a].id, blocks[b].id], text: `色塊「${blocks[a].name}」和「${blocks[b].name}」有部分重疊（約 ${Math.round((w * h) / 100) / 100} m²），重疊的部分算給比較小的那個` });
  }

  const rooms = regions.map((r) => ({ id: `room${r.id + 1}`, areaM2: Math.round(cellsArea(g, r.cells) / 100) / 100 }));
  return {
    grid: g, regions, rooms, zones: zones.filter((z) => z.cells.length || z.outside), allZones: zones, warnings, bridges, dividers, labels, blocks,
    owner, regionAt, zoneAt,
    /** zone object at a point, or null */
    zoneOf: (p) => { const i = zoneAt(toPt(p)); return i >= 0 ? zones[i] : null; },
  };
}
