// reno-estimate: quantity takeoff and price bands from a renovation floor plan.
// Pure ES module, no dependencies and no Node-only APIs, so it runs in Node and in the browser.
//
//   import { estimate } from "reno-estimate";
//   const res = estimate(planDoc, { rates: myRates, region: "north", grade: "standard" });
//   if (!res.ok) console.log(res.errors);
//   else console.log(res.total, res.rows);

import { validatePlan } from "./validate.js";
import { loadModel } from "./model.js";
import { takeoff } from "./takeoff.js";
import { loadRates, price } from "./price.js";
import { DEMO_RATES } from "./rates-demo.js";

export const VERSION = "0.1.0";
/** Bumped whenever the shape of estimate()'s result changes in a way callers must handle. */
export const RESULT_SCHEMA_VERSION = 1;

/**
 * Plan document (+ optional rates and settings) → estimate.
 * Never throws for bad input: returns { ok: false, errors } instead.
 */
export function estimate(plan, options = {}) {
  const base = { schemaVersion: RESULT_SCHEMA_VERSION, engine: VERSION };
  const check = validatePlan(plan);
  if (!check.ok) return { ...base, ok: false, errors: check.errors, warnings: check.warnings };

  let rates;
  try {
    rates = loadRates(options.rates || DEMO_RATES);
  } catch (e) {
    return { ...base, ok: false, errors: [{ path: "rates", message: e.message }], warnings: check.warnings };
  }

  let model, t;
  try {
    model = loadModel(plan);
    t = takeoff(model);
  } catch (e) {
    return { ...base, ok: false, errors: [{ path: "", message: e.message }], warnings: check.warnings };
  }

  const project = model.project;
  const settings = {
    region: options.region ?? project.region,
    grade: options.grade ?? project.grade,
    management: options.management ?? project.management,
    tax: options.tax ?? project.tax,
    qtyOverrides: options.qtyOverrides || {},
  };
  if (!rates.regions[settings.region]) return { ...base, ok: false, errors: [{ path: "region", message: `價目檔沒有地區「${settings.region}」，可用：${Object.keys(rates.regions).join("、")}` }], warnings: check.warnings };
  if (!rates.grades[settings.grade]) return { ...base, ok: false, errors: [{ path: "grade", message: `價目檔沒有等級「${settings.grade}」，可用：${Object.keys(rates.grades).join("、")}` }], warnings: check.warnings };
  for (const k of Object.keys(settings.qtyOverrides)) {
    if (!t.rows.some((r) => r.key === k)) check.warnings.push({ path: `qtyOverrides.${k}`, message: "這張圖沒有這個工項，覆寫被忽略" });
  }

  const p = price(t, rates, settings);
  return {
    ...base,
    ok: true,
    name: model.name,
    settings: { region: settings.region, grade: settings.grade, management: settings.management, tax: settings.tax },
    rates: { version: rates.version, note: rates.note, demo: !options.rates, dropped: rates.dropped },
    rows: p.rows,
    subtotal: p.subtotal,
    management: p.management,
    tax: p.tax,
    total: p.total,
    priced: p.priced,
    unpriced: p.unpriced,
    flagged: t.flagged,
    stamp: p.stamp,
    warnings: check.warnings,
    model, // kept for renderHTML(); not part of the JSON contract
  };
}

/** The result without the in-memory model, safe to JSON.stringify and send over the wire. */
export function toJSON(result) {
  const { model, ...rest } = result;
  return rest;
}

export { validatePlan, ENUMS } from "./validate.js";
export { loadModel } from "./model.js";
export { takeoff, ITEMS, TRADES } from "./takeoff.js";
export { loadRates, price, fmtNT, fmtBand } from "./price.js";
export { DEMO_RATES } from "./rates-demo.js";
export { renderHTML } from "./report.js";
export { M2_PER_PING, CM_PER_CHI } from "./geom.js";
