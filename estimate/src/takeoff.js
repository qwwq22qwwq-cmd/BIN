// Quantity takeoff: model → work-item rows.
//
// Every row is { key, qty, unit, sources, notes, status, missing }:
//   sources  the objects (and which part of them) the quantity came from, so any number can be traced
//   status   "ok" | "estimate" (rule of thumb, check on site) | "needs_input" (something is not specified;
//            qty may still be known, but the row is not priced)
//   missing  what has to be specified before the row can be priced

import { openingArea } from "./model.js";
import { M2_PER_PING, CM_PER_CHI } from "./geom.js";

/** The work-item dictionary: key → trade, label, unit. Prices live elsewhere (rates). */
export const ITEMS = {
  "demo.wall": { trade: "拆除", label: "拆除隔間牆", unit: "m²" },
  "demo.floor": { trade: "拆除", label: "拆除地坪（打到底）", unit: "m²" },
  "demo.wallTile": { trade: "拆除", label: "拆除壁磚", unit: "m²" },
  "demo.door": { trade: "拆除", label: "拆除門（含門框）", unit: "樘" },
  "demo.debris": { trade: "拆除", label: "廢棄物清運", unit: "車" },
  "masonry.brick": { trade: "泥作", label: "新砌磚牆（含粉光）", unit: "m²" },
  "masonry.lightweight": { trade: "泥作", label: "輕隔間牆", unit: "m²" },
  "masonry.tbd": { trade: "泥作", label: "新作隔間（工法未定）", unit: "m²" },
  "masonry.opening": { trade: "泥作", label: "既有牆開門洞（含補強收邊）", unit: "處" },
  "wet.waterproof": { trade: "防水磁磚", label: "浴室防水", unit: "m²" },
  "wet.floorTile": { trade: "防水磁磚", label: "地磚（含材料）", unit: "m²" },
  "wet.wallTile": { trade: "防水磁磚", label: "壁磚（含材料）", unit: "m²" },
  "floor.laminate": { trade: "地坪", label: "超耐磨木地板", unit: "坪" },
  "floor.spc": { trade: "地坪", label: "SPC 石塑地板", unit: "坪" },
  "ceiling.flat": { trade: "天花", label: "平頂天花（矽酸鈣板）", unit: "坪" },
  "paint.wall": { trade: "油漆", label: "牆面乳膠漆（批土＋面漆）", unit: "坪" },
  "paint.ceiling": { trade: "油漆", label: "天花乳膠漆", unit: "坪" },
  "cab.tall": { trade: "木作櫃體", label: "木作高櫃（≥200 cm）", unit: "尺" },
  "cab.mid": { trade: "木作櫃體", label: "木作中櫃（100–200 cm）", unit: "尺" },
  "cab.low": { trade: "木作櫃體", label: "木作矮櫃（≤100 cm）", unit: "尺" },
  "cab.tbd": { trade: "木作櫃體", label: "木作櫃（高度未定）", unit: "尺" },
  "sys.tall": { trade: "系統櫃", label: "系統高櫃", unit: "尺" },
  "sys.low": { trade: "系統櫃", label: "系統矮櫃", unit: "尺" },
  "sys.tbd": { trade: "系統櫃", label: "系統櫃（高度未定）", unit: "尺" },
  "kitchen.set": { trade: "廚具", label: "一字型廚具（上下櫃＋檯面）", unit: "尺" },
  "door.tbd": { trade: "門", label: "新門（種類未定）", unit: "樘" },
  "door.wood": { trade: "門", label: "木作平開門（含門框五金）", unit: "樘" },
  "door.slide": { trade: "門", label: "推拉門（含軌道）", unit: "樘" },
  "door.bath": { trade: "門", label: "浴室門（防水材質）", unit: "樘" },
  "elec.outlet": { trade: "水電", label: "新增／移位插座", unit: "口" },
  "elec.light": { trade: "水電", label: "新增燈具出線", unit: "口" },
  "elec.data": { trade: "水電", label: "網路／電視出線", unit: "口" },
  "elec.circuit220": { trade: "水電", label: "220V 專用迴路", unit: "迴" },
  "plumb.point": { trade: "水電", label: "給排水新增／移位", unit: "處" },
  "misc.protect": { trade: "其他", label: "施工保護", unit: "坪" },
  "misc.clean": { trade: "其他", label: "完工細清", unit: "坪" },
};
export const TRADES = ["拆除", "泥作", "防水磁磚", "地坪", "天花", "油漆", "木作櫃體", "系統櫃", "廚具", "門", "水電", "其他"];

const r2 = (v) => Math.round(v * 100) / 100;
const ping = (m2) => m2 / M2_PER_PING;

export function takeoff(m) {
  const rows = new Map();
  const add = (key, qty, source, note) => {
    if (!(key in ITEMS)) throw new Error(`未知工項 ${key}`);
    if (!rows.has(key)) rows.set(key, { key, ...ITEMS[key], qty: 0, sources: [], notes: [], status: "ok", missing: [] });
    const row = rows.get(key);
    row.qty += qty;
    if (source) row.sources.push({ ...source, qty: r2(qty) });
    if (note && !row.notes.includes(note)) row.notes.push(note);
    return row;
  };
  const flagged = []; // things that could not be turned into any row

  // walls
  for (const w of m.walls) {
    const holes = m.openings.filter((o) => o.wall === w);
    const net = (w.len * w.height) / 1e4 - openingArea(holes);
    if (w.stage === "demolish") add("demo.wall", net, { id: w.id, part: "wall" }, "以牆中心線長 × 牆高，扣門窗洞");
    if (w.stage === "new") {
      if (w.build === "brick") add("masonry.brick", net, { id: w.id, part: "wall" }, "以牆中心線長 × 牆高，扣門洞");
      else if (w.build === "lightweight") add("masonry.lightweight", net, { id: w.id, part: "wall" }, "以牆中心線長 × 牆高，扣門洞");
      else {
        const row = add("masonry.tbd", net, { id: w.id, part: "wall", missing: "牆的工法" });
        row.status = "needs_input";
        if (!row.missing.includes("牆的工法（brick／lightweight）")) row.missing.push("牆的工法（brick／lightweight）");
      }
    }
  }

  // doors
  const DOOR_KEY = { wood: "door.wood", slide: "door.slide", bath: "door.bath" };
  for (const d of m.doors) {
    if (d.stage === "keep") continue;
    if (d.stage === "demolish" || d.stage === "replace") add("demo.door", 1, { id: d.id, part: "door" });
    if (d.stage === "new" && d.wall && d.wall.stage === "keep") add("masonry.opening", 1, { id: d.id, part: "door" }, "在既有牆上開新門洞");
    if (d.stage === "new" || d.stage === "replace") {
      const key = DOOR_KEY[d.spec];
      if (key) add(key, 1, { id: d.id, part: "door" });
      else {
        const row = add("door.tbd", 1, { id: d.id, part: "door", missing: "門的種類" });
        row.status = "needs_input";
        const what = `${d.label}的種類（wood／slide／bath）`;
        if (!row.missing.includes(what)) row.missing.push(what);
      }
    }
  }

  // rooms: floors, wet areas, ceilings, paint
  for (const r of m.rooms) {
    const src = { id: r.id, part: "room" };
    const fl = r.floor;
    if (fl.demolish) add("demo.floor", r.floorM2, { ...src, part: "floor" }, "以牆面內緣淨面積");
    if (fl.finish === "tile") add("wet.floorTile", r.floorM2 * 1.05, { ...src, part: "floor" }, "淨面積加 5% 損耗");
    else if (fl.finish === "laminate") add("floor.laminate", ping(r.floorM2) * 1.05, { ...src, part: "floor" }, "淨面積加 5% 損耗");
    else if (fl.finish === "spc") add("floor.spc", ping(r.floorM2) * 1.05, { ...src, part: "floor" }, "淨面積加 5% 損耗");
    else if (fl.finish !== "keep") flagged.push({ id: r.id, text: `${r.name}的地坪做法「${fl.finish}」不在工項裡`, need: "地坪做法" });

    const ws = r.wallSpec;
    // wall faces that are being demolished get no finish
    const wallsUpTo = (h) => ((r.netPerimeter - r.removedEdge) * h) / 1e4 - openingArea(r.openings, h);
    if (ws.demolishTile) add("demo.wallTile", wallsUpTo(ws.tileHeight || 240), { ...src, part: "walls" });
    if (r.type === "bath" && (fl.demolish || ws.demolishTile || fl.finish === "tile")) {
      const wpH = ws.waterproofHeight || 180;
      add("wet.waterproof", r.floorM2 + wallsUpTo(wpH), { ...src, part: "walls" }, `地面＋牆面做到 ${wpH} cm`);
    }
    const ceilH = r.ceilingSpec.type === "flat" ? r.ceilingSpec.height || m.ceiling - 20 : m.ceiling;
    if (ws.finish === "tile") {
      add("wet.wallTile", wallsUpTo(Math.min(ws.tileHeight || ceilH, ceilH)) * 1.08, { ...src, part: "walls" }, "扣門窗，加 8% 損耗");
    } else if (ws.finish === "paint") {
      add("paint.wall", ping(wallsUpTo(ceilH)), { ...src, part: "walls" }, "牆面展開面積換算坪，扣門窗");
    }
    if (r.ceilingSpec.type === "flat") {
      add("ceiling.flat", ping(r.floorM2), { ...src, part: "ceiling" }, "以室內淨面積計，不含造型與燈槽");
      add("paint.ceiling", ping(r.floorM2), { ...src, part: "ceiling" });
    }
  }

  // cabinets
  for (const it of m.items) {
    if (!it.build) continue;
    const src = { id: it.id, part: "item" };
    const chi = it.width / CM_PER_CHI;
    if (it.build === "kitchen") { add("kitchen.set", chi, src, "以檯面長度計"); continue; }
    if (it.height == null) {
      // keep the width (it is known) but leave the row unpriced until the height is given
      const row = add(it.build === "system" ? "sys.tbd" : "cab.tbd", chi, { ...src, missing: "高度" });
      row.status = "needs_input";
      row.missing.push(`${it.label}的高度`);
      continue;
    }
    const cls = it.height >= 200 ? "tall" : it.height > 100 ? "mid" : "low";
    if (it.build === "system") add(cls === "low" ? "sys.low" : "sys.tall", chi, src, "以櫃寬換算台尺");
    else add(`cab.${cls}`, chi, src, "以櫃寬換算台尺");
  }

  // points
  const POINT_KEY = { power: "elec.outlet", light: "elec.light", net: "elec.data", power220: "elec.circuit220", water: "plumb.point", drain: "plumb.point" };
  for (const p of m.points) {
    if (p.stage !== "new" && p.stage !== "move") continue;
    const key = POINT_KEY[p.kind];
    if (key) add(key, 1, { id: p.id, part: "point" }, p.stage === "move" ? "含移位" : undefined);
  }

  // derived rows
  const demoWall = rows.get("demo.wall")?.qty || 0;
  const demoFloor = rows.get("demo.floor")?.qty || 0;
  const demoTile = rows.get("demo.wallTile")?.qty || 0;
  if (demoWall + demoFloor + demoTile > 0) {
    const trucks = Math.ceil((demoWall / 15 + (demoFloor + demoTile) / 40) * 2) / 2;
    const row = add("demo.debris", trucks, null, "經驗值：一車約 15 m² 磚牆或 40 m² 地坪／壁磚，現場再確認");
    row.status = "estimate";
    const seen = new Set();
    row.sources = ["demo.wall", "demo.floor", "demo.wallTile"].flatMap((k) => rows.get(k)?.sources || [])
      .map((s) => ({ id: s.id, part: s.part }))
      .filter((s) => !seen.has(`${s.id}/${s.part}`) && seen.add(`${s.id}/${s.part}`));
  }
  const floorPing = ping(m.rooms.reduce((s, r) => s + r.floorM2, 0));
  const allRooms = m.rooms.map((r) => ({ id: r.id, part: "floor" }));
  add("misc.protect", floorPing, null, "全室淨面積").sources = allRooms;
  add("misc.clean", floorPing, null, "全室淨面積").sources = allRooms;

  const list = [...rows.values()]
    .map((row) => ({ ...row, qty: r2(row.qty) }))
    .filter((row) => row.qty > 0 || row.status === "needs_input");
  list.sort((a, b) => TRADES.indexOf(a.trade) - TRADES.indexOf(b.trade) || Object.keys(ITEMS).indexOf(a.key) - Object.keys(ITEMS).indexOf(b.key));
  return { rows: list, flagged };
}
