// Check templates. A rule is data: { id, template, severity, title, advice, params }.
// Each template turns params + plan into findings { objIds, at, detail, fix? }.

import { pt, add, mul, dist, gap, overlaps, inside, thickSegment, bbox } from "./geom.js";
import { sideBand, backMid, POINT_LABEL } from "./plan.js";

const SIDE_LABEL = { front: "前方", back: "後方", left: "左側", right: "右側" };
const round = (v) => Math.round(v);

/** Pick objects: { types:["item"|"point"|"door"|"beam"], syms, kinds, roomTypes, notRoomTypes }. */
export function select(plan, sel = {}) {
  const types = sel.types?.length ? sel.types : sel.kinds?.length ? ["point"] : ["item"];
  const pool = [];
  if (types.includes("item")) pool.push(...plan.items);
  if (types.includes("point")) pool.push(...plan.points);
  if (types.includes("door")) pool.push(...plan.doors);
  if (types.includes("beam")) pool.push(...plan.beams);
  const roomTypesOf = (o) => (o.kind === "door" ? o.rooms.filter(Boolean).map((r) => r.type) : o.room ? [o.room.type] : []);
  return pool.filter((o) => {
    if (sel.syms?.length && o.kind === "item" && !sel.syms.includes(o.sym)) return false;
    if (sel.kinds?.length && o.kind === "point" && !sel.kinds.includes(o.pkind)) return false;
    if (sel.doorTypes?.length && o.kind === "door" && !sel.doorTypes.includes(o.type)) return false;
    const rt = roomTypesOf(o);
    if (sel.roomTypes?.length && !rt.some((t) => sel.roomTypes.includes(t))) return false;
    if (sel.notRoomTypes?.length && rt.some((t) => sel.notRoomTypes.includes(t))) return false;
    return true;
  });
}

const anchor = (o) => o.center || o.mid || o.at || o.a;

function blockers(plan, band, self, ignoreSyms = []) {
  const hits = [];
  for (const w of plan.walls) if (overlaps(band, w.poly)) hits.push(w);
  for (const it of plan.items) {
    if (it === self || it.low || ignoreSyms.includes(it.sym)) continue;
    if (overlaps(band, it.poly)) hits.push(it);
  }
  return hits;
}

const names = (objs) => [...new Set(objs.map((o) => o.label))].join("、");

export const TEMPLATES = {
  clearance: {
    label: "淨空",
    doc: "物件某幾面要留出 min cm 的空地。mode all＝每一面都要；any＝至少一面。ignore 列出不算擋路的物件種類。",
    params: { target: "selector", sides: "sides", min: "number", mode: "mode?", ignore: "strings?" },
    run(plan, p) {
      const out = [];
      const sides = p.sides?.length ? p.sides : ["front"];
      for (const it of select(plan, p.target)) {
        if (it.kind !== "item") continue;
        const blocked = [];
        const by = [];
        for (const s of sides) {
          const hits = blockers(plan, sideBand(it, s, p.min), it, p.ignore || []);
          if (hits.length) { blocked.push(s); by.push(...hits); }
        }
        const bad = p.mode === "any" ? blocked.length === sides.length : blocked.length > 0;
        if (!bad) continue;
        const need = p.mode === "any" && sides.length > 1 ? "（至少要有一面留出來）" : "";
        out.push({
          objIds: [it.id, ...new Set(by.filter((o) => o.kind === "item").map((o) => o.id))],
          at: it.center,
          detail: `${it.label}${blocked.map((s) => SIDE_LABEL[s]).join("、")}不到 ${p.min} cm，擋到的是${names(by)}${need}`,
        });
      }
      return out;
    },
  },

  distance: {
    label: "距離",
    doc: "a 類物件和最近的 b 類物件之間（邊到邊）至少 min、至多 max cm。sameRoom 只比同一個空間裡的。",
    params: { a: "selector", b: "selector", min: "number?", max: "number?", sameRoom: "boolean?" },
    run(plan, p) {
      const out = [];
      const bs = select(plan, p.b);
      for (const a of select(plan, p.a)) {
        let best = null;
        for (const b of bs) {
          if (b === a) continue;
          if (p.sameRoom && a.room && b.room && a.room !== b.room) continue;
          const g = gap(a.poly, b.poly);
          if (!best || g < best.g) best = { b, g };
        }
        if (!best) continue;
        const g = round(best.g);
        if (p.min != null && best.g < p.min) out.push({ objIds: [a.id, best.b.id], at: anchor(a), detail: `${a.label}和${best.b.label}只隔 ${g} cm（至少 ${p.min}）` });
        else if (p.max != null && best.g > p.max) out.push({ objIds: [a.id, best.b.id], at: anchor(a), detail: `${a.label}和${best.b.label}隔了 ${g} cm（最多 ${p.max}）` });
      }
      return out;
    },
  },

  size: {
    label: "尺寸範圍",
    doc: "物件或門的尺寸在範圍內。prop：width（門寬／物件沿牆寬）、depth（物件深）。",
    params: { target: "selector", prop: "prop", min: "number?", max: "number?" },
    run(plan, p) {
      const out = [];
      for (const o of select(plan, p.target)) {
        let v;
        if (o.kind === "door") v = o.width;
        else if (o.kind === "item") {
          const w = o.box.x2 - o.box.x1, h = o.box.y2 - o.box.y1;
          const vertical = o.facing.x === 0;
          v = p.prop === "depth" ? (vertical ? h : w) : vertical ? w : h;
        } else continue;
        const what = o.kind === "door" ? `${o.label}寬` : `${o.label}${p.prop === "depth" ? "深" : "寬"}`;
        if (p.min != null && v < p.min - 0.5) out.push({ objIds: [o.id], at: anchor(o), detail: `${what} ${round(v)} cm（至少 ${p.min}）` });
        if (p.max != null && v > p.max + 0.5) out.push({ objIds: [o.id], at: anchor(o), detail: `${what} ${round(v)} cm（最多 ${p.max}）` });
      }
      return out;
    },
  },

  perRoom: {
    label: "每室數量",
    doc: "每個空間裡 count 類物件至少 min 個，或每 perM2 平方公尺至少一個（取大的）。roomTypes 限定空間種類。",
    params: { count: "selector", min: "number?", perM2: "number?", roomTypes: "strings?" },
    run(plan, p) {
      const out = [];
      const things = select(plan, p.count);
      for (const r of plan.rooms) {
        if (p.roomTypes?.length && !p.roomTypes.includes(r.type)) continue;
        const need = Math.max(p.min || 0, p.perM2 ? Math.ceil(r.m2 / p.perM2) : 0);
        if (!need) continue;
        const have = things.filter((o) => (o.room ? o.room === r : inside(anchor(o), r.poly))).length;
        if (have < need) out.push({ objIds: [r.id], at: r.center, detail: `${r.name}（${r.m2.toFixed(1)} m²）有 ${have} 個，建議至少 ${need} 個` });
      }
      return out;
    },
  },

  needsNearby: {
    label: "附近要有設備",
    doc: "符合 items[].syms 的物件，radius cm 內要有 needs 列的點位（power、power220、net、water、drain、gas）。",
    params: { items: "needsList", radius: "number?" },
    run(plan, p) {
      const out = [];
      for (const spec of p.items || []) {
        const r = spec.radius ?? p.radius ?? 120;
        for (const it of select(plan, { syms: spec.syms })) {
          const missing = (spec.needs || []).filter((k) => !plan.points.some((pt0) => pt0.pkind === k && gap(it.poly, pt0.poly) <= r));
          if (!missing.length) continue;
          out.push({
            objIds: [it.id],
            at: it.center,
            detail: `${it.label} ${r} cm 內沒有${missing.map((k) => POINT_LABEL[k] || k).join("、")}${spec.note ? `——${spec.note}` : ""}`,
          });
        }
      }
      return out;
    },
  },

  doorSwing: {
    label: "門扇開啟",
    doc: "平開門的開啟範圍裡不能有家具或櫃體。",
    params: {},
    run(plan) {
      const out = [];
      for (const d of plan.doors) {
        if (!d.swing) continue;
        const hit = plan.items.filter((it) => !it.low && overlaps(d.swing, it.poly, 1));
        if (hit.length) {
          out.push({
            objIds: [d.id, ...hit.map((h) => h.id)],
            at: d.mid,
            detail: `${d.label}開到一半會撞到${names(hit)}`,
            fix: { kind: "doorType", doorId: d.id, to: "slide", text: "改成拉門，或改成往另一側開" },
          });
        }
      }
      return out;
    },
  },

  underBeam: {
    label: "壓樑",
    doc: "目標物件上方有樑底低於 below cm 的樑。",
    params: { target: "selector", below: "number?" },
    run(plan, p) {
      const out = [];
      const below = p.below ?? plan.ceiling;
      for (const it of select(plan, p.target)) {
        const over = plan.beams.filter((b) => b.bottom < below && overlaps(b.poly, it.poly, 1));
        for (const b of over) out.push({ objIds: [it.id, b.id], at: it.center, detail: `${it.label}正上方有樑（樑底 ${b.bottom} cm，天花 ${plan.ceiling} cm）` });
      }
      return out;
    },
  },

  drainAlign: {
    label: "管距對位",
    doc: "馬桶的管距（背牆到排水中心）要對準排水孔。tol 容差 cm；search 在多遠內找排水孔；options 可換的標準管距。",
    params: { target: "selector?", tol: "number?", search: "number?", options: "numbers?" },
    run(plan, p) {
      const out = [];
      const tol = p.tol ?? 3;
      const search = p.search ?? 60;
      const options = p.options?.length ? p.options : [20, 25, 30, 40];
      for (const it of select(plan, p.target || { syms: ["toilet"] })) {
        const back = backMid(it);
        const roughIn = it.roughIn ?? 30;
        const expected = add(back, mul(it.facing, roughIn));
        const drains = plan.points.filter((q) => q.pkind === "drain" && dist(q.at, expected) <= search);
        if (!drains.length) {
          out.push({ objIds: [it.id], at: expected, detail: `${it.label}附近 ${search} cm 內找不到排水孔` });
          continue;
        }
        const d = drains.reduce((m, q) => (dist(q.at, expected) < dist(m.at, expected) ? q : m));
        const off = dist(d.at, expected);
        if (off <= tol) continue;
        // where the drain actually is, measured from the back wall along the facing direction
        const actual = (d.at.x - back.x) * it.facing.x + (d.at.y - back.y) * it.facing.y;
        const side = Math.abs((d.at.x - back.x) * it.facing.y - (d.at.y - back.y) * it.facing.x);
        const fit = side <= tol ? options.find((o) => Math.abs(o - actual) <= tol) : undefined;
        out.push({
          objIds: [it.id, d.id],
          at: d.at,
          detail: `${it.label}（管距 ${roughIn}）的排水中心和排水孔差 ${round(off)} cm`,
          fix: fit ? { kind: "roughIn", itemId: it.id, to: fit, text: `換成管距 ${fit} cm 的馬桶` } : { kind: "move", itemId: it.id, text: `把馬桶移到排水孔前方（排水孔離背牆 ${round(actual)} cm）` },
        });
      }
      return out;
    },
  },

  reach: {
    label: "動線",
    doc: "從大門出發，用淨寬 min cm 的通道走得到每一道門（門洞本身不算寬度）。",
    params: { min: "number" },
    run(plan, p) {
      return reach(plan, p.min || 80);
    },
  },
};

// ── reach: grid flood fill on floor eroded by half the walkway width ────────────────────────

const CELL = 5;

function reach(plan, min) {
  const entry = plan.doors.find((d) => d.entry);
  if (!entry) return [{ objIds: [], at: plan.rooms[0]?.center, detail: "圖上沒有標大門（entry），動線沒辦法檢查" }];
  const all = plan.walls.flatMap((w) => w.poly).concat(plan.rooms.flatMap((r) => r.poly));
  const bb = bbox(all);
  const x0 = bb.x1 - CELL, y0 = bb.y1 - CELL;
  const cols = Math.ceil((bb.x2 - x0) / CELL) + 2;
  const rows = Math.ceil((bb.y2 - y0) / CELL) + 2;
  const N = cols * rows;
  const center = (i) => pt(x0 + ((i % cols) + 0.5) * CELL, y0 + (Math.floor(i / cols) + 0.5) * CELL);
  const cellOf = (q) => Math.floor((q.y - y0) / CELL) * cols + Math.floor((q.x - x0) / CELL);

  const free = new Uint8Array(N);
  const portal = new Uint8Array(N);
  const solids = [...plan.walls.map((w) => w.poly), ...plan.items.filter((i) => !i.low).map((i) => i.poly)];
  const solidBoxes = solids.map(bbox);
  const wallT = Math.max(...plan.walls.map((w) => w.t), 12);
  const portals = plan.doors.map((d) => thickSegment(add(d.a, mul(sub1(d.b, d.a), 2)), add(d.b, mul(sub1(d.a, d.b), 2)), wallT + min + 20));
  for (let i = 0; i < N; i++) {
    const c = center(i);
    if (portals.some((q) => inside(c, q))) { portal[i] = 1; free[i] = 1; continue; }
    if (!plan.rooms.some((r) => inside(c, r.poly))) continue;
    let solid = false;
    for (let k = 0; k < solids.length && !solid; k++) {
      const b = solidBoxes[k];
      if (c.x < b.x1 || c.x > b.x2 || c.y < b.y1 || c.y > b.y2) continue;
      solid = inside(c, solids[k]);
    }
    if (!solid) free[i] = 1;
  }
  // portals stay open through walls and furniture only where the door leaf can actually be passed:
  // furniture inside a portal still blocks it
  for (let i = 0; i < N; i++) {
    if (!portal[i]) continue;
    const c = center(i);
    if (plan.items.some((it) => !it.low && inside(c, it.poly))) { portal[i] = 0; free[i] = 0; }
  }

  // chamfer distance (cm) from each free cell to the nearest blocked cell
  const INF = 1e9;
  const dt = new Float64Array(N);
  for (let i = 0; i < N; i++) dt[i] = free[i] ? INF : 0;
  const D1 = CELL, D2 = CELL * Math.SQRT2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (!dt[i]) continue;
    if (c > 0) dt[i] = Math.min(dt[i], dt[i - 1] + D1);
    if (r > 0) {
      dt[i] = Math.min(dt[i], dt[i - cols] + D1);
      if (c > 0) dt[i] = Math.min(dt[i], dt[i - cols - 1] + D2);
      if (c < cols - 1) dt[i] = Math.min(dt[i], dt[i - cols + 1] + D2);
    }
  }
  for (let r = rows - 1; r >= 0; r--) for (let c = cols - 1; c >= 0; c--) {
    const i = r * cols + c;
    if (!dt[i]) continue;
    if (c < cols - 1) dt[i] = Math.min(dt[i], dt[i + 1] + D1);
    if (r < rows - 1) {
      dt[i] = Math.min(dt[i], dt[i + cols] + D1);
      if (c < cols - 1) dt[i] = Math.min(dt[i], dt[i + cols + 1] + D2);
      if (c > 0) dt[i] = Math.min(dt[i], dt[i + cols - 1] + D2);
    }
  }
  const ok = (i) => free[i] && (portal[i] || dt[i] + CELL / 2 >= min / 2);

  const seen = new Uint8Array(N);
  const start = entry.sides.map(cellOf).filter((i) => i >= 0 && i < N && ok(i));
  const queue = [...start];
  start.forEach((i) => { seen[i] = 1; });
  while (queue.length) {
    const i = queue.pop();
    const c = i % cols;
    for (const j of [i - 1, i + 1, i - cols, i + cols]) {
      if (j < 0 || j >= N || seen[j] || !ok(j)) continue;
      if ((j === i - 1 && c === 0) || (j === i + 1 && c === cols - 1)) continue;
      seen[j] = 1;
      queue.push(j);
    }
  }

  const out = [];
  for (const d of plan.doors) {
    if (d === entry) continue;
    const reached = d.sides.some((s) => { const i = cellOf(s); return i >= 0 && i < N && seen[i]; });
    if (reached) continue;
    const near = plan.items.filter((it) => !it.low && d.sides.some((s) => gap(it.poly, [s]) < min / 2));
    out.push({
      objIds: [d.id, ...near.map((n) => n.id)],
      at: d.mid,
      detail: `從大門走到${d.label}，沒有一條淨寬 ${min} cm 的通道${near.length ? `（門口附近有${names(near)}）` : ""}`,
    });
  }
  return out;
}

function sub1(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const l = Math.hypot(dx, dy) || 1;
  return pt(dx / l, dy / l);
}
