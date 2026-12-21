// Plan document → a model the rules can query.
//
// Document format (all lengths in cm, y down):
//   walls:   [{ id, a:[x,y], b:[x,y], t }]                       centre line + thickness
//   rooms:   [{ id, name, type, poly:[[x,y],...] }]               type: living, kitchen, bath, bedroom, ...
//   doors:   [{ id, a, b, type:"swing"|"slide"|"open", hinge:"a"|"b", side:1|-1, entry? }]
//            side picks which way a swing door opens: +1 = to the left of a→b, -1 = to the right
//   items:   [{ id, sym, name?, box:[x1,y1,x2,y2], facing:"up"|"down"|"left"|"right", roughIn? }]
//   points:  [{ id?, kind:"power"|"power220"|"net"|"light"|"drain"|"gas"|"water", at:[x,y] }]
//   beams:   [{ id, a, b, width, bottom }]                        bottom = beam soffit height above floor
//   ceiling: 280

import { pt, add, sub, mul, unit, dist, area, centroid, inside, rect, thickSegment, toPt } from "./geom.js";

export const FACING = { up: pt(0, -1), down: pt(0, 1), left: pt(-1, 0), right: pt(1, 0) };

export const SYM_LABEL = {
  bed: "床", bedSingle: "單人床", nightstand: "床頭櫃", wardrobe: "衣櫃", desk: "書桌", dresser: "化妝台",
  sofa: "沙發", coffeeTable: "茶几", tvCabinet: "電視櫃", diningTable: "餐桌", shoeCabinet: "鞋櫃",
  counter: "流理台", sink: "水槽", stove: "瓦斯爐", fridge: "冰箱", island: "中島", washer: "洗衣機",
  toilet: "馬桶", basin: "洗手台", shower: "淋浴間", tub: "浴缸", waterHeater: "熱水器", dehumidifier: "除濕機",
};
export const POINT_LABEL = { power: "插座", power220: "220V 插座", net: "網路／電視出線", light: "燈", drain: "排水孔", gas: "瓦斯", water: "給水" };
export const ROOM_LABEL = { living: "客廳", dining: "餐廳", kitchen: "廚房", bath: "浴室", bedroom: "臥室", master: "主臥", study: "書房", entry: "玄關", corridor: "走道", balcony: "陽台", laundry: "工作陽台" };

const PUBLIC = new Set(["living", "dining", "entry", "corridor", "kitchen"]);
/** A door is named after the room it leads into (the more private side). */
function doorLabel(rooms) {
  const rs = rooms.filter(Boolean);
  const inner = rs.find((r) => !PUBLIC.has(r.type)) || rs.find((r) => r.type === "kitchen") || rs[0];
  return inner ? `${inner.name}門` : "門";
}

export function loadPlan(doc) {
  if (!doc || !Array.isArray(doc.walls) || !Array.isArray(doc.rooms)) throw new Error("平面圖至少要有 walls 和 rooms");
  const plan = { name: doc.name || "plan", ceiling: doc.ceiling || 280 };

  plan.walls = doc.walls.map((w, i) => {
    const a = toPt(w.a), b = toPt(w.b);
    return { id: w.id || `w${i + 1}`, kind: "wall", a, b, t: w.t || 12, poly: thickSegment(a, b, w.t || 12), label: "牆" };
  });

  plan.rooms = doc.rooms.map((r, i) => {
    const poly = r.poly.map(toPt);
    return { id: r.id || `r${i + 1}`, kind: "room", type: r.type || "room", name: r.name || ROOM_LABEL[r.type] || "空間", poly, m2: area(poly) / 1e4, center: centroid(poly) };
  });
  const roomAt = (p) => plan.rooms.find((r) => inside(p, r.poly)) || null;
  plan.roomAt = roomAt;

  plan.doors = (doc.doors || []).map((d, i) => {
    const a = toPt(d.a), b = toPt(d.b);
    const along = unit(sub(b, a));
    const normal = pt(along.y, -along.x); // left of a→b in a y-down plane
    const mid = mul(add(a, b), 0.5);
    const width = dist(a, b);
    const sides = [add(mid, mul(normal, 30)), add(mid, mul(normal, -30))];
    const rooms = sides.map(roomAt);
    const door = {
      id: d.id || `d${i + 1}`, kind: "door", type: d.type || "swing", entry: !!d.entry, a, b, mid, width, normal, sides, rooms,
      label: d.name || (d.entry ? "大門" : doorLabel(rooms)),
      poly: [a, b],
    };
    if (door.type === "swing") {
      const hinge = d.hinge === "b" ? b : a;
      const closed = unit(sub(d.hinge === "b" ? a : b, hinge));
      const open = mul(normal, d.side === -1 ? -1 : 1);
      const fan = [hinge];
      for (let k = 0; k <= 6; k++) {
        const th = (k / 6) * (Math.PI / 2);
        fan.push(add(hinge, mul(add(mul(closed, Math.cos(th)), mul(open, Math.sin(th))), width)));
      }
      door.hinge = hinge;
      door.swing = fan;
      door.swingRoom = roomAt(add(mid, mul(open, 30)));
    }
    return door;
  });

  plan.items = (doc.items || []).map((it, i) => {
    const [x1, y1, x2, y2] = it.box;
    const poly = rect(x1, y1, x2, y2);
    const f = FACING[it.facing] || FACING.down;
    const item = {
      id: it.id || `i${i + 1}`, kind: "item", sym: it.sym, label: it.name || SYM_LABEL[it.sym] || it.sym,
      poly, box: { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) },
      facing: f, center: centroid(poly), roughIn: it.roughIn, low: !!it.low,
    };
    item.room = roomAt(item.center);
    return item;
  });

  plan.points = (doc.points || []).map((p, i) => {
    const at = toPt(p.at);
    return { id: p.id || `p${i + 1}`, kind: "point", pkind: p.kind, label: POINT_LABEL[p.kind] || p.kind, at, poly: [at], room: roomAt(at) };
  });

  plan.beams = (doc.beams || []).map((bm, i) => {
    const a = toPt(bm.a), b = toPt(bm.b);
    return { id: bm.id || `b${i + 1}`, kind: "beam", a, b, width: bm.width || 40, bottom: bm.bottom ?? plan.ceiling - 40, poly: thickSegment(a, b, bm.width || 40), label: "樑" };
  });

  plan.byId = new Map();
  for (const o of [...plan.walls, ...plan.rooms, ...plan.doors, ...plan.items, ...plan.points, ...plan.beams]) {
    if (plan.byId.has(o.id)) throw new Error(`id「${o.id}」重複了：每個牆、空間、門、物件、點位的 id 都要不一樣`);
    plan.byId.set(o.id, o);
  }
  return plan;
}

/** Directions of an item's four sides; left/right are as seen looking the way the item faces. */
export function sideDir(item, side) {
  const f = item.facing;
  return { front: f, back: mul(f, -1), right: pt(-f.y, f.x), left: pt(f.y, -f.x) }[side];
}

/** The strip of floor `depth` cm deep along one side of an item (ends trimmed 2 cm so corners don't count). */
export function sideBand(item, side, depth) {
  const d = sideDir(item, side);
  const { x1, y1, x2, y2 } = item.box;
  if (d.x > 0) return rect(x2, y1 + 2, x2 + depth, y2 - 2);
  if (d.x < 0) return rect(x1 - depth, y1 + 2, x1, y2 - 2);
  if (d.y > 0) return rect(x1 + 2, y2, x2 - 2, y2 + depth);
  return rect(x1 + 2, y1 - depth, x2 - 2, y1);
}

/** Midpoint of an item's back edge (where a toilet's outlet distance is measured from). */
export function backMid(item) {
  const b = sideDir(item, "back");
  const { x1, y1, x2, y2 } = item.box;
  const c = item.center;
  if (b.x > 0) return pt(x2, c.y);
  if (b.x < 0) return pt(x1, c.y);
  if (b.y > 0) return pt(c.x, y2);
  return pt(c.x, y1);
}
