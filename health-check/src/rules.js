// Built-in rules (data only) and the engine that runs them.
// Values are common rules of thumb for Taiwanese homes; treat them as defaults to tune, not code.

import { TEMPLATES } from "./templates.js";

export const SEVERITIES = ["error", "warn", "info"];

export const BUILTIN_RULES = [
  // circulation
  { id: "reach", template: "reach", severity: "error", title: "動線走不到", advice: "家具擋住了門口或通道。一般通道留 80 cm 以上，兩人錯身要 110 cm 左右。", params: { min: 80 } },
  { id: "door-swing", template: "doorSwing", severity: "error", title: "門打不開", advice: "把開啟範圍內的家具移開，或改用拉門、改變開門方向。", params: {} },
  { id: "door-width", template: "size", severity: "warn", title: "房門太窄", advice: "房門淨寬 75–90 cm 比較好用，冰箱、床墊、沙發也才搬得進來。", params: { target: { types: ["door"], doorTypes: ["swing", "slide"], notRoomTypes: ["bath"] }, prop: "width", min: 75 } },
  { id: "bath-door-width", template: "size", severity: "warn", title: "浴室門太窄", advice: "浴室門至少 65 cm，日後要換馬桶、坐輪椅或有人攙扶都比較方便。", params: { target: { types: ["door"], roomTypes: ["bath"] }, prop: "width", min: 65 } },

  // bedroom
  { id: "bed-side", template: "clearance", severity: "warn", title: "床邊下床空間不夠", advice: "床邊要留 60 cm 左右才好下床、鋪床、打掃；雙人床最好兩側都有。", params: { target: { syms: ["bed", "bedSingle"] }, sides: ["left", "right"], min: 60, mode: "any", ignore: ["nightstand"] } },
  { id: "bed-foot", template: "clearance", severity: "warn", title: "床尾走道太窄", advice: "床尾若要走人，至少留 60 cm；前面還有衣櫃要開門就要更寬。", params: { target: { syms: ["bed"] }, sides: ["front"], min: 60 } },
  { id: "wardrobe-front", template: "clearance", severity: "warn", title: "衣櫃前面打不開", advice: "平開衣櫃前要留門片寬度加上站立空間，約 90 cm；空間不夠就改拉門。", params: { target: { syms: ["wardrobe"] }, sides: ["front"], min: 90 } },
  { id: "bed-beam", template: "underBeam", severity: "warn", title: "床壓樑", advice: "床上方有樑會有壓迫感，可以把床挪開，或用天花把樑包起來。", params: { target: { syms: ["bed", "bedSingle"] }, below: 260 } },
  { id: "desk-seat", template: "clearance", severity: "warn", title: "書桌座位太擠", advice: "書桌前要留 75 cm 左右，椅子才拉得開、起身不撞到。", params: { target: { syms: ["desk", "dresser"] }, sides: ["front"], min: 75 } },

  // living / dining
  { id: "sofa-table", template: "distance", severity: "warn", title: "沙發和茶几的距離", advice: "沙發和茶几之間 35–50 cm 剛好：腳放得下、伸手拿得到東西。", params: { a: { syms: ["sofa"] }, b: { syms: ["coffeeTable"] }, min: 35, max: 60, sameRoom: true } },
  { id: "tv-distance", template: "distance", severity: "info", title: "電視離沙發太近", advice: "看電視的距離大約是螢幕對角線的 1.5–2.5 倍；常見 55 吋約需 2 公尺以上。", params: { a: { syms: ["sofa"] }, b: { syms: ["tvCabinet"] }, min: 200, sameRoom: true } },
  { id: "dining-seat", template: "clearance", severity: "warn", title: "餐桌拉不開椅子", advice: "餐桌入座邊要留 70 cm 左右讓椅子拉出、人坐下；至少一個長邊要做得到。", params: { target: { syms: ["diningTable"] }, sides: ["front", "back"], min: 70, mode: "any" } },

  // kitchen
  { id: "counter-front", template: "clearance", severity: "warn", title: "流理台前太窄", advice: "一個人做菜留 90 cm，兩個人要錯身約 110 cm。", params: { target: { syms: ["counter", "island"] }, sides: ["front"], min: 90, ignore: ["sink", "stove"] } },
  { id: "fridge-front", template: "clearance", severity: "warn", title: "冰箱門開不完全", advice: "冰箱前要留約 100 cm，門全開、抽屜拉出來時人還有地方站。", params: { target: { syms: ["fridge"] }, sides: ["front"], min: 100 } },
  { id: "stove-sink", template: "distance", severity: "warn", title: "瓦斯爐和水槽太近", advice: "爐子和水槽中間至少留 40 cm 備料檯面，也避免水濺到火。", params: { a: { syms: ["stove"] }, b: { syms: ["sink"] }, min: 40 } },
  { id: "stove-fridge", template: "distance", severity: "info", title: "瓦斯爐貼著冰箱", advice: "爐火的熱會讓冰箱更耗電，中間最好隔一段檯面或隔熱板。", params: { a: { syms: ["stove"] }, b: { syms: ["fridge"] }, min: 30 } },

  // bathroom
  { id: "toilet-front", template: "clearance", severity: "warn", title: "馬桶前空間不夠", advice: "馬桶前緣到牆或門至少 60 cm，起身、轉身才不會撞到。", params: { target: { syms: ["toilet"] }, sides: ["front"], min: 60 } },
  { id: "toilet-side", template: "clearance", severity: "warn", title: "馬桶兩側太擠", advice: "馬桶中心到側牆至少 40 cm，也就是桶身兩側各留 20 cm 左右。", params: { target: { syms: ["toilet"] }, sides: ["left", "right"], min: 20 } },
  { id: "basin-front", template: "clearance", severity: "warn", title: "洗手台前太窄", advice: "洗手台前至少 70 cm 才能彎腰洗臉；後面還要過人就留 90 cm 以上。", params: { target: { syms: ["basin"] }, sides: ["front"], min: 70 } },
  { id: "toilet-drain", template: "drainAlign", severity: "error", title: "馬桶對不上排水孔", advice: "馬桶的管距要和地上的排水孔對齊：換一個管距合的馬桶，或用偏心器、移位器（會影響沖水，盡量避免）。", params: { tol: 3, search: 60, options: [20, 25, 30, 40] } },
  { id: "outlet-water", template: "distance", severity: "warn", title: "插座太靠近水源", advice: "插座離水槽、洗手台、淋浴至少 60 cm；真的需要就用防水蓋並接漏電斷路器。", params: { a: { kinds: ["power", "power220"] }, b: { syms: ["sink", "basin", "shower", "tub"] }, min: 60 } },

  // electrical / lighting
  { id: "room-light", template: "perRoom", severity: "error", title: "房間沒有燈", advice: "每個空間至少要有一盞主照明。", params: { count: { kinds: ["light"] }, min: 1 } },
  { id: "room-outlets", template: "perRoom", severity: "warn", title: "插座太少", advice: "一般空間大約每 8–10 m² 一組插座，廚房、書桌、電視牆另外加。", params: { count: { kinds: ["power", "power220"] }, perM2: 10, min: 1, roomTypes: ["living", "dining", "bedroom", "master", "study", "kitchen"] } },
  {
    id: "appliance-power", template: "needsNearby", severity: "warn", title: "設備旁沒有預留電源", advice: "大型電器的插座要在裝修時就留好；高耗電的要用專用迴路或 220V。",
    params: {
      radius: 120,
      items: [
        { syms: ["fridge"], needs: ["power"], note: "冰箱建議專用插座" },
        { syms: ["washer"], needs: ["power", "water", "drain"], note: "洗衣機要電、進水和排水" },
        { syms: ["waterHeater"], needs: ["power220"], note: "電熱水器多半要 220V 專用迴路" },
        { syms: ["toilet"], needs: ["power"], note: "要裝免治馬桶座就先留電" },
      ],
    },
  },
  {
    id: "daily-power", template: "needsNearby", severity: "info", title: "常用位置可以考慮留插座", advice: "入住後最常抱怨的就是「這裡沒插座」，照生活習慣先想一遍。",
    params: {
      radius: 150,
      items: [
        { syms: ["nightstand"], needs: ["power"], note: "床頭充電" },
        { syms: ["desk"], needs: ["power"], note: "電腦、螢幕、充電器" },
        { syms: ["tvCabinet"], needs: ["power", "net"], note: "電視、機上盒、網路一起留" },
        { syms: ["sofa"], needs: ["power"], note: "沙發旁充電" },
      ],
    },
  },
];

const TYPE_CHECK = {
  number: (v) => typeof v === "number" && Number.isFinite(v),
  boolean: (v) => typeof v === "boolean",
  strings: (v) => Array.isArray(v) && v.every((s) => typeof s === "string"),
  numbers: (v) => Array.isArray(v) && v.every((n) => typeof n === "number"),
  sides: (v) => Array.isArray(v) && v.length > 0 && v.every((s) => ["front", "back", "left", "right"].includes(s)),
  mode: (v) => v === "all" || v === "any",
  prop: (v) => v === "width" || v === "depth",
  selector: (v) => v && typeof v === "object" && !Array.isArray(v),
  needsList: (v) => Array.isArray(v) && v.every((x) => x && Array.isArray(x.syms) && Array.isArray(x.needs)),
};

/** Problems with a rule, as human-readable strings (empty when the rule is usable). */
export function validateRule(rule) {
  const out = [];
  if (!rule || typeof rule !== "object") return ["規則不是物件"];
  if (!rule.id || typeof rule.id !== "string") out.push("缺 id");
  const t = TEMPLATES[rule.template];
  if (!t) return [...out, `沒有「${rule.template}」這種檢查模板`];
  if (rule.severity && !SEVERITIES.includes(rule.severity)) out.push(`嚴重度只能是 ${SEVERITIES.join("／")}`);
  const params = rule.params || {};
  for (const [name, spec] of Object.entries(t.params)) {
    const optional = spec.endsWith("?");
    const type = spec.replace("?", "");
    if (params[name] === undefined || params[name] === null) {
      if (!optional) out.push(`參數 ${name} 必填`);
      continue;
    }
    if (!TYPE_CHECK[type](params[name])) out.push(`參數 ${name} 應該是 ${type}`);
  }
  for (const name of Object.keys(params)) if (!(name in t.params)) out.push(`模板 ${rule.template} 沒有參數 ${name}`);
  return out;
}

/**
 * Built-ins with the user's changes applied.
 * user = { overrides: { [id]: { enabled?, severity?, params? } }, custom: [rule, ...] }
 */
export function effectiveRules(user = {}, base = BUILTIN_RULES) {
  const overrides = user.overrides || {};
  const rules = base.map((r) => {
    const o = overrides[r.id];
    const merged = { enabled: true, ...r };
    if (!o) return merged;
    return { ...merged, ...o, params: { ...r.params, ...(o.params || {}) } };
  });
  const skipped = [];
  for (const c of user.custom || []) {
    const problems = validateRule(c);
    if (problems.length) { skipped.push({ id: c?.id, problems }); continue; }
    rules.push({ enabled: true, severity: "warn", params: {}, ...c, custom: true });
  }
  return { rules, skipped };
}

const ORDER = { error: 0, warn: 1, info: 2 };
const PENALTY = { error: 12, warn: 4, info: 1 };

export function runRules(plan, rules) {
  const findings = [];
  const failed = [];
  for (const rule of rules) {
    if (rule.enabled === false) continue;
    const t = TEMPLATES[rule.template];
    if (!t) continue;
    let got = [];
    try {
      got = t.run(plan, rule.params || {}) || [];
    } catch (err) {
      failed.push({ id: rule.id, error: err.message });
      continue;
    }
    for (const f of got) {
      findings.push({ ruleId: rule.id, severity: rule.severity || "warn", title: rule.title, advice: rule.advice || "", custom: !!rule.custom, ...f });
    }
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  // each rule costs once, however many places it fires, so one repeated habit doesn't sink the score
  const fired = new Map();
  for (const f of findings) fired.set(f.ruleId, f.severity);
  const score = Math.max(0, 100 - [...fired.values()].reduce((s, sev) => s + PENALTY[sev], 0));
  return { findings, counts, score, failed };
}
