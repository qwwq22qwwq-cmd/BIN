#!/usr/bin/env node
// Usage: node bin/zone.js <plan.json> [--apply all|<zoneId>] [--cell 5] [--gap 150] [--out dir] [--json]
//   --apply  apply the split suggestion(s) and also write <name>-applied.json (the plan with dividers and names added)

import fs from "node:fs";
import path from "node:path";
import { zone, toJSON, applySplit } from "../src/index.js";
import { renderHTML } from "../src/render.js";

const args = process.argv.slice(2);
const VALUED = new Set(["--apply", "--cell", "--gap", "--out"]);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));
if (!file) { console.error("usage: node bin/zone.js <plan.json> [--apply all|zoneId] [--cell cm] [--gap cm] [--out dir] [--json]"); process.exit(2); }

let plan = JSON.parse(fs.readFileSync(file, "utf8"));
const o = { cell: opt("--cell") ? Number(opt("--cell")) : undefined, gapMax: opt("--gap") ? Number(opt("--gap")) : undefined };
let res = zone(plan, o);
const before = res;

const apply = opt("--apply");
if (apply) {
  const todo = res.suggestions.filter((s) => s.cuts && (apply === "all" || s.zone === apply));
  if (!todo.length) { console.error(apply === "all" ? "沒有可以切開的建議" : `${apply} 沒有切開建議`); process.exit(1); }
  for (const s of todo) plan = applySplit(plan, s); // cuts are in plan coordinates, so they do not depend on each other
  res = zone(plan, o);
}

if (args.includes("--json")) { console.log(JSON.stringify(toJSON(res), null, 2)); process.exit(0); }

console.log(`${plan.name || file}：偵測到 ${res.regions.length} 個封閉空間，自動封口 ${res.bridges.length} 處（${res.bridges.map((b) => `${b.gap} cm`).join("、")}）`);
for (const z of res.zones) console.log(`  ${(z.name || "（未命名）").padEnd(8, "　")} ${String(z.areaM2).padStart(6)} m²  ${String(z.ping).padStart(5)} 坪${z.kind === "block" ? "  色塊" : ""}`);
for (const w of res.warnings) console.log(`提醒：${w.text}`);
for (const s of res.suggestions) {
  const z = res.zones.find((q) => q.id === s.zone);
  console.log(`建議：${z?.name || s.zone} 有 ${s.uses.join("、")} 的傢俱 → 「${s.suggestedName}」${s.split ? `，可切成 ${s.split.map((p) => p.name).join("｜")}（--apply ${s.zone}）` : s.why ? `；${s.why}` : ""}`);
}

const out = opt("--out");
if (out) {
  fs.mkdirSync(out, { recursive: true });
  const base = path.join(out, plan.name || "plan");
  if (apply) {
    fs.writeFileSync(`${base}-before.html`, renderHTML(JSON.parse(fs.readFileSync(file, "utf8")), before));
    fs.writeFileSync(`${base}-applied.json`, JSON.stringify(plan, null, 2));
  }
  fs.writeFileSync(`${base}-zones.html`, renderHTML(plan, res, { showCuts: !apply }));
  fs.writeFileSync(`${base}-zones.json`, JSON.stringify(toJSON(res), null, 2));
  console.log(`報告：${base}-zones.html`);
}
