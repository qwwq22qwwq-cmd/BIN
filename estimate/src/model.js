// Renovation plan → model. Same base format as health-check (walls, rooms, doors, items, points),
// plus the fields an estimate needs:
//
//   project: { region, grade, management, tax }      management = 0.1 for 10 %, tax = true for 5 % VAT
//   ceiling: 280                                     floor to slab, cm
//   walls[].stage:  "keep" (default) | "demolish" | "new";  walls[].build: "brick" | "lightweight" (new walls)
//   walls[].height: cm (default: ceiling)
//   windows: [{ a, b, height }]                      only used to subtract openings from wall areas
//   doors[].stage:  "keep" | "new" | "replace" | "demolish";  doors[].spec: "wood" | "slide" | "bath";  doors[].height
//   rooms[].floor:  { finish: "keep" | "tile" | "laminate" | "spc", demolish: bool }
//   rooms[].ceiling:{ type: "none" | "flat", height }
//   rooms[].walls:  { finish: "paint" | "tile" | "keep", tileHeight, demolishTile: bool, waterproofHeight }
//   items[].build:  "carpentry" | "system" | "kitchen" (anything else is loose furniture, not priced)
//   items[].height: cm (cabinets are priced by width in 台尺 and height class)
//   points[].stage: "new" | "move" (existing points are not priced)

import { pt, toPt, dist, area, perimeter, centroid, inset, footOn, inside } from "./geom.js";

const ROOM_LABEL = { living: "客廳", dining: "餐廳", kitchen: "廚房", bath: "浴室", bedroom: "臥室", master: "主臥", study: "書房", laundry: "工作陽台", entry: "玄關", corridor: "走道" };

export function loadModel(doc) {
  if (!doc || !Array.isArray(doc.walls) || !Array.isArray(doc.rooms)) throw new Error("平面圖至少要有 walls 和 rooms");
  const m = {
    name: doc.name || "plan",
    note: doc.note || "",
    ceiling: doc.ceiling || 280,
    project: { region: "north", grade: "standard", management: 0, tax: false, ...(doc.project || {}) },
  };
  const ids = new Set();
  const claim = (id) => {
    if (ids.has(id)) throw new Error(`id「${id}」重複了`);
    ids.add(id);
    return id;
  };

  m.walls = doc.walls.map((w, i) => {
    const a = toPt(w.a), b = toPt(w.b);
    return { id: claim(w.id || `w${i + 1}`), a, b, t: w.t || 12, len: dist(a, b), height: w.height || m.ceiling, stage: w.stage || "keep", build: w.build || null };
  });
  m.wallT = Math.max(...m.walls.map((w) => w.t));

  const openings = (list, kind, dflt) =>
    (list || []).map((o, i) => {
      const a = toPt(o.a), b = toPt(o.b);
      const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const wall = m.walls.find((w) => { const f = footOn(mid, w.a, w.b); return f.d <= w.t / 2 + 1 && f.t > 0 && f.t < 1; }) || null;
      return { id: claim(o.id || `${kind[0]}${i + 1}`), kind, a, b, mid, width: dist(a, b), height: o.height || dflt, wall, stage: o.stage || "keep", spec: o.spec || null, type: o.type || "swing", entry: !!o.entry, name: o.name };
    });
  m.doors = openings(doc.doors, "door", 210);
  m.windows = openings(doc.windows, "window", 150);
  m.openings = [...m.doors, ...m.windows];

  m.rooms = doc.rooms.map((r, i) => {
    const poly = r.poly.map(toPt);
    const net = inset(poly, m.wallT / 2);
    return {
      id: claim(r.id || `r${i + 1}`), type: r.type || "room", name: r.name || ROOM_LABEL[r.type] || "空間",
      poly, net, center: centroid(poly),
      floorM2: area(net) / 1e4, netPerimeter: perimeter(net),
      floor: { finish: "keep", demolish: false, ...(r.floor || {}) },
      ceilingSpec: { type: "none", ...(r.ceiling || {}) },
      wallSpec: { finish: "keep", ...(r.walls || {}) },
    };
  });
  // openings on each room's boundary (a door between two rooms counts for both faces)
  for (const r of m.rooms) {
    r.openings = m.openings.filter((o) => r.poly.some((p, i) => footOn(o.mid, p, r.poly[(i + 1) % r.poly.length]).d <= m.wallT / 2 + 1));
  }
  // length of room boundary that sits on a wall being demolished (that face disappears)
  for (const r of m.rooms) {
    r.removedEdge = m.walls
      .filter((w) => w.stage === "demolish")
      .filter((w) => r.poly.some((p, i) => {
        const q = r.poly[(i + 1) % r.poly.length];
        return footOn(w.a, p, q).d <= 1 && footOn(w.b, p, q).d <= 1;
      }))
      .reduce((s, w) => s + w.len, 0);
  }
  const roomAt = (p) => m.rooms.find((r) => inside(p, r.poly)) || null;
  for (const d of m.doors) {
    const along = pt((d.b.x - d.a.x) / d.width, (d.b.y - d.a.y) / d.width);
    const sides = [pt(d.mid.x + along.y * 30, d.mid.y - along.x * 30), pt(d.mid.x - along.y * 30, d.mid.y + along.x * 30)];
    const rooms = sides.map(roomAt).filter(Boolean);
    const inner = rooms.find((r) => !["living", "dining", "entry", "corridor"].includes(r.type)) || rooms[0];
    d.label = d.name || (d.entry ? "大門" : inner ? `${inner.name}門` : "門");
  }

  m.items = (doc.items || []).map((it, i) => {
    const [x1, y1, x2, y2] = it.box;
    const box = { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) };
    const facing = it.facing || "down";
    const along = facing === "up" || facing === "down" ? box.x2 - box.x1 : box.y2 - box.y1; // width along the wall
    const center = pt((box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2);
    return { id: claim(it.id || `i${i + 1}`), sym: it.sym, label: it.name || it.sym, box, facing, width: along, height: it.height ?? null, build: it.build || null, center, room: roomAt(center) };
  });

  m.points = (doc.points || []).map((p, i) => {
    const at = toPt(p.at);
    return { id: claim(p.id || `p${i + 1}`), kind: p.kind, at, stage: p.stage || "keep", note: p.note || "", room: roomAt(at) };
  });

  m.byId = new Map([...m.walls, ...m.openings, ...m.rooms, ...m.items, ...m.points].map((o) => [o.id, o]));
  return m;
}

/** Area (m²) of the openings in a list, optionally only up to a height (e.g. tile up to 240 cm). */
export function openingArea(list, upTo = Infinity) {
  return list.reduce((s, o) => s + (o.width * Math.min(o.height, upTo)) / 1e4, 0);
}
