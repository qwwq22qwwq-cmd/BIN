// Rule checks on a landed plan. Each rule produces either a hard failure (the plan is not
// acceptable) or a warning, plus a continuous "shortfall" so the optimiser can tell a near miss
// from a disaster.

import { MIN } from "./spec.js";
import { CELL } from "./land.js";
import { dist, distToPolyEdge, pt } from "./geom.js";

/** Penalty per failure code; the optimiser minimises the sum plus shortfalls. */
export const WEIGHT = {
  COUNT: 3000, MISSING: 3000, ENTRY: 1500, ENTRY_ROOM: 1200, REACH: 800, NO_DOOR: 600,
  LIGHT: 400, WALL_WINDOW: 400, SIZE: 250, WIDTH: 250, WET: 300, DOOR_ENTRY: 200,
};

const WET_REACH = { bath: 160, kitchen: 320 };
const LIGHT_TYPES = new Set(["master", "bedroom", "living", "study"]);

export function check(site, spec, landed) {
  const fails = [];
  const warns = [];
  let shortfall = 0;
  const fail = (code, text, extra = 0) => { fails.push({ code, text }); shortfall += extra; };
  const program = site.program;
  const rooms = landed.rooms;

  // Counts and presence.
  const live = rooms.filter((r) => r.cells > 0);
  const count = (t) => live.filter((r) => r.type === t).length;
  const beds = count("master") + count("bedroom");
  if (beds !== program.bedrooms) fail("COUNT", `臥室排了 ${beds} 間（需求 ${program.bedrooms}）`);
  if (count("bath") !== program.baths) fail("COUNT", `衛浴排了 ${count("bath")} 間（需求 ${program.baths}）`);
  for (const t of ["kitchen", "living", "entry"]) if (!count(t)) fail("MISSING", `沒有${{ kitchen: "廚房", living: "客廳", entry: "玄關" }[t]}`);
  for (const r of rooms) if (!r.cells) shortfall += 500;

  // Size and clear width.
  for (const r of live) {
    const min = MIN[r.type];
    if (!min) continue;
    if (r.m2 < min.m2 - 0.05) fail("SIZE", `${r.name} ${r.m2.toFixed(1)} m²（至少 ${min.m2}）`, 40 * (min.m2 - r.m2));
    if (r.width < min.width - 5) fail("WIDTH", `${r.name} 淨寬 ${Math.round(r.width)} cm（至少 ${min.width}）`, (r.type === "corridor" ? 8 : 1.5) * (min.width - r.width));
    if (r.absorbedM2 > 3) warns.push({ code: "ABSORBED", text: `${r.name} 併入了約 ${r.absorbedM2.toFixed(1)} m² 沒規劃到的空間` });
  }

  // Entrance opens into a public group; every group is reachable.
  if (landed.root === null) fail("ENTRY", "大門進不到任何房間");
  else if (!landed.groups.get(landed.root)?.public) fail("ENTRY", "大門直接開進私人房間");
  if (landed.rootRoom >= 0 && rooms[landed.rootRoom].type !== "entry") {
    const e = rooms.find((r) => r.type === "entry" && r.center);
    fail("ENTRY_ROOM", `大門開進${rooms[landed.rootRoom].name}，不是玄關`, e ? 0.5 * dist(e.center, site.entry) : 100);
  }
  for (const gid of landed.unreached) {
    const names = landed.groups.get(gid).rooms.map((i) => rooms[i].name).join("、");
    fail("REACH", `${names} 到不了（沒有可以開門的公共空間相鄰）`, 200);
  }
  for (const issue of landed.issues) fail(issue.code, issue.text);

  // Light: rooms that need daylight must touch a window.
  for (const r of live) {
    if (!LIGHT_TYPES.has(r.type)) continue;
    if (!touchesWindow(landed, r.i, site.windows)) fail("LIGHT", `${r.name} 沒有窗`);
  }

  // Plumbing: wet rooms near a matching supply point.
  for (const r of live) {
    const reach = WET_REACH[r.type];
    if (!reach) continue;
    const points = site.wet.filter((w) => w.kind === "any" || w.kind === r.type);
    if (!points.length) { warns.push({ code: "NO_WET", text: `圖上沒有${r.type === "bath" ? "排污/給排水" : "瓦斯/給排水"}點，${r.name}位置沒檢查` }); continue; }
    const d = nearestCellDistance(landed, r.i, points);
    if (d > reach) {
      if (r.type === "bath") fail("WET", `${r.name} 離管道 ${Math.round(d)} cm（最多 ${reach}）`, 1.5 * (d - reach));
      else { warns.push({ code: "WET_K", text: `${r.name} 離管道 ${Math.round(d)} cm` }); shortfall += 0.3 * (d - reach); }
    }
  }

  // Partitions must not land on a window.
  let hits = 0;
  let escape = 0;
  for (const w of landed.walls) {
    for (const end of [w.a, w.b]) {
      if (distToPolyEdge(end, site.shell) > CELL) continue;
      for (const win of site.windows) {
        if (!onSpan(end, win, 12)) continue;
        hits++;
        // how far the wall would have to move to clear the window (plus margin)
        const along = win.a.y === win.b.y ? [end.x, win.a.x, win.b.x] : [end.y, win.a.y, win.b.y];
        escape += Math.min(Math.abs(along[0] - Math.min(along[1], along[2])), Math.abs(Math.max(along[1], along[2]) - along[0])) + 12;
      }
    }
  }
  if (hits) fail("WALL_WINDOW", `隔間牆撞到窗（${hits} 處）`, 1.5 * escape + 150 * (hits - 1));

  // Doors too close to the front door.
  for (const d of landed.doors) {
    const m = pt((d.a.x + d.b.x) / 2, (d.a.y + d.b.y) / 2);
    const gap = dist(m, site.entry);
    if (gap < 120) fail("DOOR_ENTRY", `${rooms[d.room].name}的門離大門只有 ${Math.round(gap)} cm`, 2 * (120 - gap));
  }

  const score = fails.reduce((s, f) => s + (WEIGHT[f.code] || 300), 0) + shortfall;
  return { ok: fails.length === 0, fails, warns, score };
}

function touchesWindow(landed, roomIndex, windows) {
  const { g, label } = landed;
  for (const win of windows) {
    const len = dist(win.a, win.b);
    const steps = Math.max(1, Math.ceil(len / CELL));
    for (let s = 0; s <= steps; s++) {
      const p = pt(win.a.x + ((win.b.x - win.a.x) * s) / steps, win.a.y + ((win.b.y - win.a.y) * s) / steps);
      // look one cell to either side of the window line
      for (const [dx, dy] of [[CELL / 2, 0], [-CELL / 2, 0], [0, CELL / 2], [0, -CELL / 2]]) {
        const c = Math.floor((p.x + dx - g.x0) / CELL);
        const r = Math.floor((p.y + dy - g.y0) / CELL);
        if (c >= 0 && r >= 0 && c < g.cols && r < g.rows && label[r * g.cols + c] === roomIndex) return true;
      }
    }
  }
  return false;
}

function nearestCellDistance(landed, roomIndex, points) {
  const { g, label } = landed;
  let best = Infinity;
  for (let k = 0; k < label.length; k++) {
    if (label[k] !== roomIndex) continue;
    const c = g.center(k);
    for (const p of points) best = Math.min(best, Math.hypot(c.x - p.x, c.y - p.y));
  }
  return best;
}

function onSpan(p, win, tol) {
  const minX = Math.min(win.a.x, win.b.x) - tol;
  const maxX = Math.max(win.a.x, win.b.x) + tol;
  const minY = Math.min(win.a.y, win.b.y) - tol;
  const maxY = Math.max(win.a.y, win.b.y) + tol;
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}
