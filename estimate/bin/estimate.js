#!/usr/bin/env node
// Usage:
//   node bin/estimate.js <plan.json> [--rates rates.json] [--region north] [--grade standard]
//                        [--qty paint.wall=45 --qty ...] [--out dir]
// Without --rates the demo price table (examples/rates-demo.json) is used; its numbers are not market prices.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModel } from "../src/model.js";
import { takeoff } from "../src/takeoff.js";
import { loadRates, price, fmtBand } from "../src/price.js";
import { renderHTML } from "../src/report.js";

const args = process.argv.slice(2);
const VALUED = new Set(["--rates", "--region", "--grade", "--qty", "--out"]);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const file = args.find((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));
if (!file) {
  console.error("usage: node bin/estimate.js <plan.json> [--rates file] [--region r] [--grade g] [--qty key=n ...] [--out dir]");
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const m = loadModel(JSON.parse(fs.readFileSync(file, "utf8")));
const ratesFile = opt("--rates", path.join(here, "../examples/rates-demo.json"));
const rates = loadRates(JSON.parse(fs.readFileSync(ratesFile, "utf8")));
for (const d of rates.dropped) console.error(`價目檔略過 ${d.key}：${d.why}`);

const qtyOverrides = {};
args.forEach((a, i) => {
  if (a !== "--qty") return;
  const [k, v] = String(args[i + 1] || "").split("=");
  if (k && Number.isFinite(Number(v))) qtyOverrides[k] = Number(v);
});

const t = takeoff(m);
const p = price(t, rates, {
  ...m.project,
  region: opt("--region", m.project.region),
  grade: opt("--grade", m.project.grade),
  qtyOverrides,
});

console.log(`${m.name}：總計 ${fmtBand(p.total)}（${p.stamp}）`);
let trade = null;
for (const r of p.rows) {
  if (r.trade !== trade) { trade = r.trade; console.log(`【${trade}】`); }
  const tag = r.status === "needs_input" ? "  ⚠ 待補" : r.status === "estimate" ? "  （估）" : "";
  const qty = r.overridden ? `${r.qty}（算出 ${r.qtyBase}）` : `${r.qty}`;
  console.log(`  ${r.label.padEnd(16, "　")} ${qty.padStart(8)} ${r.unit.padEnd(2)}  ${r.band ? fmtBand(r.band) : r.why}${tag}`);
}
console.log(`小計 ${fmtBand(p.subtotal)}${p.management.rate ? `　管理費 ${fmtBand(p.management)}` : ""}${p.tax.on ? `　稅 ${fmtBand(p.tax)}` : ""}`);
if (p.unpriced.length) console.log(`還不能計價：${p.unpriced.map((u) => `${u.label}（${u.why}）`).join("；")}`);
for (const f of t.flagged) console.log(`注意：${f.text}`);

const out = opt("--out", null);
if (out) {
  fs.mkdirSync(out, { recursive: true });
  const html = path.join(out, `${m.name}-estimate.html`);
  fs.writeFileSync(html, renderHTML(m, p));
  fs.writeFileSync(path.join(out, `${m.name}-estimate.json`), JSON.stringify({ ...p, flagged: t.flagged }, null, 2));
  const csv = [["工種", "工項", "key", "數量", "單位", "單價低", "單價高", "小計低", "小計高", "狀態", "說明"]]
    .concat(p.rows.map((r) => [r.trade, r.label, r.key, r.qty, r.unit, r.band?.unitLow ?? "", r.band?.unitHigh ?? "", r.band?.low ?? "", r.band?.high ?? "", r.status, r.why || r.notes.join("；")]))
    .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  fs.writeFileSync(path.join(out, `${m.name}-estimate.csv`), "\ufeff" + csv + "\n");
  console.log(`報告：${html}`);
}
