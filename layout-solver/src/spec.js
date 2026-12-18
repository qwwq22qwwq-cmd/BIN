// Room types, sizing rules, and the "spec": an abstract zoning plan (which room sits in which
// row/column band, its share of the floor area, and how rooms connect). A spec comes either
// from the LLM (see llm.js) or from the offline heuristic below.

import { COLS, ROWS, zoneAt } from "./site.js";

export const TYPES = ["entry", "living", "dining", "kitchen", "master", "bedroom", "bath", "corridor", "study", "storage"];

export const LABEL = {
  entry: "玄關", living: "客廳", dining: "餐廳", kitchen: "廚房", master: "主臥",
  bedroom: "臥室", bath: "衛浴", corridor: "走道", study: "書房", storage: "儲藏",
};

/** Minimum net area (m²) and minimum clear width (cm) per room type. */
export const MIN = {
  entry: { m2: 1.5, width: 110 },
  living: { m2: 11, width: 300 },
  dining: { m2: 4, width: 200 },
  kitchen: { m2: 4, width: 150 },
  master: { m2: 10, width: 290 },
  bedroom: { m2: 7, width: 250 },
  bath: { m2: 2.8, width: 140 },
  corridor: { m2: 0, width: 95 },
  study: { m2: 5, width: 210 },
  storage: { m2: 0.8, width: 70 },
};

/** Default share of the floor area (relative weights, normalised later). */
export const SHARE = {
  entry: 4, living: 22, dining: 10, kitchen: 8, master: 15,
  bedroom: 11, bath: 5, corridor: 7, study: 8, storage: 3,
};

/** Types that are open to each other and form one "public" zone. */
export const PUBLIC = new Set(["entry", "living", "dining", "corridor"]);
export const isPublic = (type, program) => PUBLIC.has(type) || (type === "kitchen" && program.openKitchen);

/** Column spans: [first, last+1] over the three columns. */
export const SPAN = {
  left: [0, 1], center: [1, 2], right: [2, 3],
  left_center: [0, 2], center_right: [1, 3], full: [0, 3],
};

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, n);

/**
 * Validate and normalise a raw spec (e.g. parsed LLM output). Unknown or malformed rooms are
 * dropped; links and order only keep references to rooms that survived.
 * Returns null when nothing usable is left.
 */
export function normalizeSpec(raw, index = 0) {
  if (!raw || !Array.isArray(raw.rooms)) return null;
  const ids = new Set();
  const rooms = [];
  raw.rooms.slice(0, 16).forEach((r, i) => {
    if (!r || !TYPES.includes(r.type) || !ROWS.includes(r.row) || !Object.hasOwn(SPAN, r.col)) return;
    let id = clean(r.id, 16) || `r${i + 1}`;
    while (ids.has(id)) id += "_";
    ids.add(id);
    const share = Number.isFinite(r.share) ? Math.max(1, Math.min(70, Math.round(r.share))) : SHARE[r.type];
    rooms.push({ id, type: r.type, name: clean(r.name, 8) || LABEL[r.type], row: r.row, col: r.col, share });
  });
  if (rooms.length < 2) return null;
  const links = (Array.isArray(raw.links) ? raw.links : [])
    .filter((l) => l && ids.has(l.a) && ids.has(l.b) && (l.kind === "door" || l.kind === "open"))
    .slice(0, 40)
    .map((l) => ({ a: l.a, b: l.b, kind: l.kind }));
  const order = (Array.isArray(raw.order) ? raw.order : []).filter((id) => ids.has(id)).slice(0, 20);
  return {
    title: clean(raw.title, 14) || `方案 ${index + 1}`,
    idea: clean(raw.idea, 60),
    source: raw.source || "llm",
    rooms,
    links,
    order,
  };
}

/** Problems that make a spec infeasible regardless of geometry. */
export function specProblems(spec, program) {
  const n = (t) => spec.rooms.filter((r) => r.type === t).length;
  const out = [];
  const beds = n("master") + n("bedroom");
  if (beds !== program.bedrooms) out.push(`臥室 ${beds} 間，需求 ${program.bedrooms} 間`);
  if (n("bath") !== program.baths) out.push(`衛浴 ${n("bath")} 間，需求 ${program.baths} 間`);
  if (!n("kitchen")) out.push("沒有廚房");
  if (!n("living")) out.push("沒有客廳");
  if (!n("entry")) out.push("沒有玄關");
  return out;
}

// ---------------------------------------------------------------------------------------------
// Offline heuristic: assign each room to the zone with the lowest cost, greedily, in priority
// order. Different "styles" change the weights so the three results differ in character.

export const STYLES = {
  balanced: { title: "均衡配置", idea: "公共空間在前、臥室在後，衛浴貼管道", publicFront: 3, windowPull: 4, wetPull: 12, clusterPrivate: 1 },
  bigPublic: { title: "大客廳", idea: "客餐廳佔滿前排、橫跨兩欄，臥室縮到接近最小", publicFront: 6, windowPull: 6, wetPull: 10, clusterPrivate: 2, livingSpan: true },
  wetCluster: { title: "管道集中", idea: "衛浴與廚房擠在同一側管道邊，走道最短", publicFront: 2, windowPull: 3, wetPull: 20, clusterPrivate: 3, wetTogether: true },
};

export function heuristicSpec(site, styleKey = "balanced") {
  const style = STYLES[styleKey] || STYLES.balanced;
  const program = site.program;
  const rows = site.zones.rows;
  const deep = rows.length === 3;
  const backRow = rows[rows.length - 1];
  const occupancy = new Map();
  const occ = (row, c) => occupancy.get(`${row}:${c}`) || 0;
  const rooms = [];
  let seq = 0;
  const put = (type, row, cols, name) => {
    const id = `${type[0]}${++seq}`;
    const [c0, c1] = cols;
    for (let c = c0; c < c1; c++) occupancy.set(`${row}:${c}`, occ(row, c) + 1);
    const key = Object.keys(SPAN).find((k) => SPAN[k][0] === c0 && SPAN[k][1] === c1);
    rooms.push({ id, type, name: name || LABEL[type], row, col: key, share: SHARE[type] });
    return id;
  };

  const entranceCol = Math.max(0, COLS.findIndex((c) => zoneAt(site, "front", c)?.entrance));
  const entryId = put("entry", "front", [entranceCol, entranceCol + 1]);
  const corridorId = deep ? put("corridor", "middle", [0, 3]) : null;

  const cost = (type, row, c) => {
    const z = zoneAt(site, row, COLS[c]);
    if (!z || z.insidePct < 35) return 1e6;
    let k = occ(row, c) * 18 + (occ(row, c) >= 2 ? 1e5 : 0);
    // a cell covered by a room spanning several columns is full
    if (rooms.some((r) => r.row === row && SPAN[r.col][1] - SPAN[r.col][0] > 1 && r.type !== "corridor" && SPAN[r.col][0] <= c && c < SPAN[r.col][1])) k += 1e5;
    // the master bedroom keeps its cell to itself when possible
    if (rooms.some((r) => r.row === row && r.type === "master" && SPAN[r.col][0] === c)) k += 12;
    const priv = ["master", "bedroom", "bath", "study", "storage"].includes(type);
    if (row === "middle") k += 1e4; // the middle row is the corridor; rooms there would cut off the back row
    if (priv && row === "front") k += style.publicFront * 3;
    if (!priv && row === backRow) k += style.publicFront * 3;
    const needsLight = ["master", "bedroom", "living", "study"].includes(type);
    if (needsLight) k += z.windows.length ? -style.windowPull : style.windowPull * 2;
    if (type === "bath") k += z.plumbing.some((p) => p === "bath" || p === "any") ? -style.wetPull : style.wetPull * 3;
    if (type === "kitchen") k += z.plumbing.some((p) => p === "kitchen" || p === "any") ? -style.wetPull : style.wetPull;
    if (style.wetTogether && (type === "bath" || type === "kitchen")) {
      const nearWet = rooms.some((r) => (r.type === "bath" || r.type === "kitchen") && Math.abs(SPAN[r.col][0] - c) <= 1);
      if (nearWet) k -= 6;
    }
    if (priv && style.clusterPrivate) {
      const sameSide = rooms.filter((r) => ["master", "bedroom"].includes(r.type) && r.row === row).length;
      k -= sameSide * style.clusterPrivate;
    }
    if (type === "living" && c === entranceCol && row === "front") k += 6;
    return k;
  };
  const place = (type, rowsAllowed, name) => {
    let best = null;
    for (const row of rowsAllowed) for (let c = 0; c < 3; c++) {
      const k = cost(type, row, c);
      if (!best || k < best.k) best = { k, row, c };
    }
    let cols = [best.c, best.c + 1];
    if (type === "living" && style.livingSpan) {
      const nb = [best.c - 1, best.c + 1].find((x) => x >= 0 && x < 3 && occ(best.row, x) === 0);
      if (nb !== undefined) cols = [Math.min(nb, best.c), Math.max(nb, best.c) + 1];
    }
    return put(type, best.row, cols, name);
  };

  const pubRows = deep ? ["front", "middle"] : ["front"];
  const privRows = deep ? ["back", "middle"] : ["back", "front"];
  const living = place("living", pubRows);
  const kitchen = place("kitchen", deep ? ["front", "middle", "back"] : ["front", "back"]);
  const dining = place("dining", pubRows);
  const master = place("master", [backRow]);
  // Baths go before the other bedrooms so they get the cells next to the plumbing.
  const masterCol = SPAN[rooms.find((r) => r.id === master).col][0];
  const baths = [];
  for (let i = 0; i < program.baths; i++) {
    const ensuite = i === 1;
    const bathRows = deep ? ["middle", "back", "front"] : ["back", "front"];
    if (!ensuite) { baths.push(place("bath", bathRows, program.baths > 1 ? "客浴" : "浴室")); continue; }
    // the en-suite bath stays next to the master bedroom
    let best = null;
    for (const row of bathRows) for (let c = 0; c < 3; c++) {
      const k = cost("bath", row, c) + (row === backRow ? Math.abs(c - masterCol) * 15 : 60);
      if (!best || k < best.k) best = { k, row, c };
    }
    baths.push(put("bath", best.row, [best.c, best.c + 1], i === 1 ? "主浴" : `衛浴${i + 1}`));
  }
  const beds = [master];
  const bedNames = ["次臥", "小孩房", "客房", "臥室5"];
  for (let i = 1; i < program.bedrooms; i++) beds.push(place("bedroom", privRows, bedNames[i - 1]));

  // The corridor gives up the end column a middle-row room took (it must stay one strip).
  if (corridorId) {
    const corridor = rooms.find((r) => r.id === corridorId);
    const taken = rooms.filter((r) => r.row === "middle" && r.id !== corridorId).map((r) => SPAN[r.col][0]);
    if (taken.includes(0) && taken.includes(2)) {
      // both ends taken: keep the left one, push the other to the back row
      rooms.filter((r) => r.row === "middle" && r.id !== corridorId && SPAN[r.col][0] === 2).forEach((r) => { r.row = backRow; });
      corridor.col = "center_right";
    } else if (taken.includes(0)) corridor.col = "center_right";
    else if (taken.includes(2)) corridor.col = "left_center";
  }

  const hub = corridorId || living;
  const links = [
    { a: entryId, b: living, kind: "open" },
    { a: dining, b: living, kind: "open" },
    { a: kitchen, b: dining, kind: program.openKitchen ? "open" : "door" },
    ...beds.map((b) => ({ a: b, b: hub, kind: "door" })),
    ...baths.map((b, i) => ({ a: b, b: i === 1 ? master : hub, kind: "door" })),
  ];
  if (corridorId) links.push({ a: living, b: corridorId, kind: "open" });
  return normalizeSpec({ title: style.title, idea: style.idea, source: "heuristic", rooms, links, order: [entryId, living, hub, ...beds] });
}
