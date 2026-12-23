// What a zone is used for, read from the furniture in it, and where to split an open room
// that holds several uses (living + dining + kitchen).

import { normBox, boxUnion } from "./geom.js";

export const USES = ["玄關", "客廳", "餐廳", "廚房", "書房", "臥室", "衛浴", "洗衣"];

const BY_SYM = {
  sofa: "客廳", sofaL: "客廳", armchair: "客廳", coffeeTable: "客廳", tvCabinet: "客廳",
  diningTable: "餐廳", diningChair: "餐廳",
  fridge: "廚房", counter: "廚房", stove: "廚房", hood: "廚房", kitchenIsland: "廚房",
  desk: "書房", officeChair: "書房", bookshelf: "書房",
  bed: "臥室", bedSingle: "臥室", crib: "臥室", nightstand: "臥室", wardrobe: "臥室", vanity: "臥室",
  toilet: "衛浴", shower: "衛浴", bathtub: "衛浴", basin: "衛浴",
  shoeCabinet: "玄關", entryBench: "玄關",
  washer: "洗衣", dryer: "洗衣",
};
// symbols whose use depends on the name the user gave them
const BY_NAME = [
  [/餐桌/, "餐廳"], [/書桌|工作桌|電腦桌|書櫃/, "書房"], [/洗衣/, "洗衣"], [/爐|抽油煙|廚具|流理/, "廚房"], [/鞋櫃|玄關/, "玄關"],
];

export function useOf(item) {
  const name = String(item.name || "");
  for (const [re, use] of BY_NAME) if (re.test(name)) return use;
  if (item.sym === "sink") return "衛浴";
  return BY_SYM[item.sym] || null;
}

const MERGED = { "客廳+餐廳": "客餐廳", "餐廳+廚房": "餐廚", "客廳+餐廳+廚房": "客餐廚", "玄關+客廳": "玄關客廳", "書房+臥室": "臥室兼書房" };
// pairs that usually share one room on purpose: name them together, do not suggest a cut
export const KEEP_TOGETHER = new Set(["書房+臥室", "衛浴+洗衣", "玄關+客廳"]);
export const sortUses = (list) => list.slice().sort((a, b) => (USES.indexOf(a) + 99) % 99 - (USES.indexOf(b) + 99) % 99 || a.localeCompare(b));
/** 客廳+餐廳+廚房 → 客餐廚; with extras, the largest known combination is folded and the rest joined with ＋ */
export function mergedName(uses) {
  const s = sortUses(uses);
  if (MERGED[s.join("+")]) return MERGED[s.join("+")];
  const combos = Object.keys(MERGED).map((k) => k.split("+")).filter((c) => c.every((u) => s.includes(u))).sort((a, b) => b.length - a.length);
  if (!combos.length || combos[0].length < 2) return s.join("＋");
  const c = combos[0];
  const parts = [];
  let placed = false;
  for (const u of s) {
    if (!c.includes(u)) parts.push(u);
    else if (!placed) { parts.push(MERGED[c.join("+")]); placed = true; }
  }
  return parts.join("＋");
}

/**
 * Cut a box into one piece per group, guillotine style: at each step take the straight cut through
 * the widest empty gap between the groups' extents, then recurse on both sides.
 * Returns null when two groups overlap and no clean straight cut exists.
 */
export function guillotine(box, groups, cuts = [], snap = 5) {
  if (groups.length === 1) return [{ key: groups[0].key, box }];
  let best = null;
  for (const [lo, hi] of [["x1", "x2"], ["y1", "y2"]]) {
    const s = groups.slice().sort((a, b) => a.box[lo] + a.box[hi] - b.box[lo] - b.box[hi]);
    for (let n = 1; n < s.length; n++) {
      const edge = Math.max(...s.slice(0, n).map((q) => q.box[hi]));
      const next = Math.min(...s.slice(n).map((q) => q.box[lo]));
      const gap = next - edge;
      if (gap >= 0 && (!best || gap > best.gap)) best = { lo, hi, at: Math.round((edge + next) / 2 / snap) * snap, A: s.slice(0, n), B: s.slice(n), gap };
    }
  }
  if (!best || best.at <= box[best.lo] || best.at >= box[best.hi]) return null;
  const a = { ...box, [best.hi]: best.at }, b = { ...box, [best.lo]: best.at };
  cuts.push(best.lo === "x1" ? { a: { x: best.at, y: box.y1 }, b: { x: best.at, y: box.y2 }, gap: best.gap } : { a: { x: box.x1, y: best.at }, b: { x: box.x2, y: best.at }, gap: best.gap });
  const L = guillotine(a, best.A, cuts, snap), R = guillotine(b, best.B, cuts, snap);
  return L && R ? L.concat(R) : null;
}

/**
 * For each zone: the uses found in it, a suggested name, and — for an open room holding several
 * uses — where to cut it. Only rooms that are close to rectangular (≥ fill of their bounding box)
 * get cuts; an L-shaped room cannot be cut cleanly with straight lines from wall to wall.
 */
export function suggest(plan, part, { fill = 0.85 } = {}) {
  const g = part.grid;
  const byZone = new Map();
  for (const it of plan.items || []) {
    const use = useOf(it);
    if (!use || !it.box) continue;
    const box = normBox(it.box);
    const z = part.zoneOf({ x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 });
    if (!z) continue;
    if (!byZone.has(z.id)) byZone.set(z.id, new Map());
    const m = byZone.get(z.id);
    const grp = m.get(use) || { key: use, ids: [], box: null };
    grp.ids.push(it.id);
    grp.box = boxUnion(grp.box, box);
    m.set(use, grp);
  }
  const out = [];
  for (const z of part.zones) {
    if (!z.cells.length) continue;
    const groups = byZone.get(z.id) ? [...byZone.get(z.id).values()] : [];
    const uses = sortUses(groups.map((q) => q.key));
    const s = { zone: z.id, names: z.names.slice(), uses, groups: groups.map((q) => ({ use: q.key, ids: q.ids, box: q.box })) };
    s.suggestedName = uses.length ? (uses.length === 1 ? uses[0] : mergedName(uses)) : null;
    const pieces = uses.length >= 2 ? groups : null;
    if (pieces && KEEP_TOGETHER.has(uses.join("+"))) s.why = `${s.suggestedName}通常不分開算`;
    else if (pieces && z.kind === "room") {
      const region = part.regions[z.region];
      const whole = region && z.cells.length >= region.cells.length;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const k of z.cells) {
        const i = k % g.cols, j = (k / g.cols) | 0;
        x1 = Math.min(x1, i); y1 = Math.min(y1, j); x2 = Math.max(x2, i + 1); y2 = Math.max(y2, j + 1);
      }
      const ratio = z.cells.length / ((x2 - x1) * (y2 - y1));
      const box = { x1: g.x0 + x1 * g.size, y1: g.y0 + y1 * g.size, x2: g.x0 + x2 * g.size, y2: g.y0 + y2 * g.size };
      s.fill = Math.round(ratio * 100) / 100;
      if (!whole) s.why = "這塊空間已經有色塊，不自動切";
      else if (ratio < fill) s.why = `形狀不夠方正（只佔外框 ${Math.round(ratio * 100)}%），直線切不乾淨`;
      else {
        const cuts = [];
        const split = guillotine(box, pieces.map((q) => ({ key: q.key, box: q.box })), cuts);
        if (!split) s.why = "傢俱群彼此重疊，找不到乾淨的切線";
        else {
          s.cuts = cuts.map((c) => ({ a: c.a, b: c.b, gap: Math.round(c.gap) }));
          // keep the user's own names where a point label falls into a piece
          s.split = split.map((p) => {
            const l = part.labels.find((lb) => z.labelIds.includes(lb.id) && lb.at.x >= p.box.x1 && lb.at.x <= p.box.x2 && lb.at.y >= p.box.y1 && lb.at.y <= p.box.y2);
            return { use: p.key, name: l ? l.name : p.key, labelId: l ? l.id : null, box: p.box };
          });
        }
      }
    }
    // worth reporting: several uses or names, or an unnamed zone we can name
    if (s.uses.length >= 2 || s.names.length > 1 || (!s.names.length && s.uses.length)) out.push(s);
  }
  return out;
}

/** Apply one suggestion: add its cuts as dividers and put a name label in every piece. Returns a new plan. */
export function applySplit(plan, s) {
  if (!s.cuts || !s.split) throw new Error("這個建議沒有切線");
  const next = structuredClone(plan);
  next.dividers = next.dividers || [];
  next.labels = next.labels || [];
  const n0 = next.dividers.length;
  s.cuts.forEach((c, i) => next.dividers.push({ id: `${s.zone}-cut${n0 + i + 1}`, pts: [[c.a.x, c.a.y], [c.b.x, c.b.y]] }));
  for (const p of s.split) {
    const at = [Math.round((p.box.x1 + p.box.x2) / 2), Math.round((p.box.y1 + p.box.y2) / 2)];
    const old = p.labelId ? next.labels.find((l) => l.id === p.labelId) : null;
    if (old) old.at = at;
    else next.labels.push({ id: `${s.zone}-${p.use}`, name: p.name, at });
  }
  return next;
}
