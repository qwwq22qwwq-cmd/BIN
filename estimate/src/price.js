// Pricing: takeoff rows × rate bands × region and grade factors → a price range, never a single number.

import { ITEMS } from "./takeoff.js";

/** Check a rates file. Unknown keys and broken bands are dropped and reported, not guessed. */
export function loadRates(raw) {
  if (!raw || typeof raw !== "object" || !raw.rows) throw new Error("價目檔格式不對：要有 rows");
  const rows = {};
  const dropped = [];
  for (const [key, r] of Object.entries(raw.rows)) {
    if (!(key in ITEMS)) { dropped.push({ key, why: "工項字典裡沒有這個 key" }); continue; }
    if (!(r?.low > 0) || !(r?.high >= r.low)) { dropped.push({ key, why: "區間不合理（low > 0 且 high ≥ low）" }); continue; }
    if (r.unit && r.unit !== ITEMS[key].unit) { dropped.push({ key, why: `單位是 ${r.unit}，工項用的是 ${ITEMS[key].unit}` }); continue; }
    rows[key] = { low: r.low, high: r.high, withMaterial: !!r.withMaterial, note: r.note || "" };
  }
  return {
    version: raw.version || "?",
    note: raw.note || "",
    regions: raw.regions || { north: { label: "北部", k: 1 } },
    grades: raw.grades || { standard: { label: "標準", k: 1 } },
    rows,
    dropped,
  };
}

const round100 = (v) => Math.round(v / 100) * 100;
const round10 = (v) => Math.round(v / 10) * 10;

/**
 * Price the takeoff. `qtyOverrides` maps key → quantity the user typed; the computed quantity is
 * kept next to it so the two can be compared.
 */
export function price(takeoffResult, rates, { region = "north", grade = "standard", management = 0, tax = false, qtyOverrides = {} } = {}) {
  const reg = rates.regions[region];
  const grd = rates.grades[grade];
  if (!reg) throw new Error(`價目檔沒有地區「${region}」`);
  if (!grd) throw new Error(`價目檔沒有等級「${grade}」`);
  const k = reg.k * grd.k;
  let low = 0, high = 0;
  const unpriced = [];
  const rows = takeoffResult.rows.map((row) => {
    const qtyBase = row.qty;
    const qty = qtyOverrides[row.key] ?? qtyBase;
    const rate = rates.rows[row.key];
    let band = null;
    let why = null;
    if (row.status === "needs_input") why = `缺：${row.missing.join("、")}`;
    else if (!rate) why = "價目檔沒有這一項";
    else {
      band = { unitLow: round10(rate.low * k), unitHigh: round10(rate.high * k), low: round100(qty * rate.low * k), high: round100(qty * rate.high * k), withMaterial: rate.withMaterial };
      low += band.low;
      high += band.high;
    }
    if (why) unpriced.push({ key: row.key, label: row.label, why });
    return { ...row, qtyBase, qty, overridden: qty !== qtyBase, band, why };
  });
  const sub = { low, high };
  const fee = { low: round100(low * management), high: round100(high * management) };
  const pre = { low: sub.low + fee.low, high: sub.high + fee.high };
  const vat = tax ? { low: round100(pre.low * 0.05), high: round100(pre.high * 0.05) } : { low: 0, high: 0 };
  return {
    rows,
    subtotal: sub,
    management: { rate: management, ...fee },
    tax: { on: !!tax, ...vat },
    total: { low: pre.low + vat.low, high: pre.high + vat.high },
    priced: rows.filter((r) => r.band).length,
    unpriced,
    stamp: `價目 ${rates.version}・${reg.label}・${grd.label}${rates.note ? `・${rates.note.replace(/[。．.]+$/, "")}` : ""}`,
    factor: k,
  };
}

/** 123456 → "12.3 萬"; small numbers stay as NT$. */
export function fmtNT(v) {
  if (v >= 10000) return `${(Math.round(v / 1000) / 10).toLocaleString("zh-TW")} 萬`;
  return `${Math.round(v).toLocaleString("zh-TW")}`;
}
export const fmtBand = (b) => (b ? `${fmtNT(b.low)}–${fmtNT(b.high)}` : "—");
