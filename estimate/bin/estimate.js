#!/usr/bin/env node
// Usage:
//   reno-estimate <plan.json> [--rates rates.json] [--region north] [--grade standard]
//                 [--qty paint.wall=45 --qty ...] [--out dir] [--json]
// Without --rates the built-in demo price table is used; its numbers are NOT market prices.
// Exit codes: 0 ok, 1 the plan or rates are invalid, 2 bad command line.

import fs from "node:fs";
import path from "node:path";
import { estimate, toJSON, renderHTML, fmtBand } from "../src/index.js";

const args = process.argv.slice(2);
const VALUED = new Set(["--rates", "--region", "--grade", "--qty", "--out"]);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));
if (!file) {
  console.error("usage: reno-estimate <plan.json> [--rates file] [--region r] [--grade g] [--qty key=n ...] [--out dir] [--json]");
  process.exit(2);
}
const readJSON = (f) => {
  try { return JSON.parse(fs.readFileSync(f, "utf8")); }
  catch (e) { console.error(`讀不到 ${f}：${e.message}`); process.exit(2); }
};

const qtyOverrides = {};
args.forEach((a, i) => {
  if (a !== "--qty") return;
  const [k, v] = String(args[i + 1] || "").split("=");
  if (k && Number.isFinite(Number(v))) qtyOverrides[k] = Number(v);
  else { console.error(`--qty 要寫成 key=數量，收到「${args[i + 1]}」`); process.exit(2); }
});

const ratesFile = opt("--rates");
const res = estimate(readJSON(file), {
  rates: ratesFile ? readJSON(ratesFile) : undefined,
  region: opt("--region"),
  grade: opt("--grade"),
  qtyOverrides,
});

if (args.includes("--json")) {
  console.log(JSON.stringify(toJSON(res), null, 2));
  process.exit(res.ok ? 0 : 1);
}
for (const w of res.warnings || []) console.error(`提醒 ${w.path}：${w.message}`);
if (!res.ok) {
  for (const e of res.errors) console.error(`錯誤 ${e.path || "(整份)"}：${e.message}`);
  process.exit(1);
}
for (const d of res.rates.dropped) console.error(`價目檔略過 ${d.key}：${d.why}`);

console.log(`${res.name}：總計 ${fmtBand(res.total)}（${res.stamp}）`);
let trade = null;
for (const r of res.rows) {
  if (r.trade !== trade) { trade = r.trade; console.log(`【${trade}】`); }
  const tag = r.status === "needs_input" ? "  ⚠ 待補" : r.status === "estimate" ? "  （估）" : "";
  const qty = r.overridden ? `${r.qty}（算出 ${r.qtyBase}）` : `${r.qty}`;
  console.log(`  ${r.label.padEnd(16, "　")} ${qty.padStart(8)} ${r.unit.padEnd(2)}  ${r.band ? fmtBand(r.band) : r.why}${tag}`);
}
console.log(`小計 ${fmtBand(res.subtotal)}${res.management.rate ? `　管理費 ${fmtBand(res.management)}` : ""}${res.tax.on ? `　稅 ${fmtBand(res.tax)}` : ""}`);
if (res.unpriced.length) console.log(`還不能計價：${res.unpriced.map((u) => `${u.label}（${u.why}）`).join("；")}`);
for (const f of res.flagged) console.log(`注意：${f.text}`);

const out = opt("--out");
if (out) {
  fs.mkdirSync(out, { recursive: true });
  const html = path.join(out, `${res.name}-estimate.html`);
  fs.writeFileSync(html, renderHTML(res.model, res));
  fs.writeFileSync(path.join(out, `${res.name}-estimate.json`), JSON.stringify(toJSON(res), null, 2));
  const csv = [["工種", "工項", "key", "數量", "單位", "單價低", "單價高", "小計低", "小計高", "狀態", "說明"]]
    .concat(res.rows.map((r) => [r.trade, r.label, r.key, r.qty, r.unit, r.band?.unitLow ?? "", r.band?.unitHigh ?? "", r.band?.low ?? "", r.band?.high ?? "", r.status, r.why || r.notes.join("；")]))
    .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  fs.writeFileSync(path.join(out, `${res.name}-estimate.csv`), "\ufeff" + csv + "\n");
  console.log(`報告：${html}`);
}
