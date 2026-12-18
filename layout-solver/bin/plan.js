#!/usr/bin/env node
// Usage: node bin/plan.js <site.json> [--llm] [--out dir] [--seed n] [--evals n]
//   Without --llm, three offline heuristic specs are solved (no API key needed).
//   With --llm, Claude proposes the zoning specs (see src/llm.js); the heuristic "balanced"
//   spec is always added as a fallback.

import fs from "node:fs";
import path from "node:path";
import { loadSite } from "../src/site.js";
import { heuristicSpec, STYLES } from "../src/spec.js";
import { solve } from "../src/solver.js";
import { renderSVG } from "../src/render.js";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, d) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out" && args[args.indexOf(a) - 1] !== "--seed" && args[args.indexOf(a) - 1] !== "--evals");
if (!file) {
  console.error("usage: node bin/plan.js <site.json> [--llm] [--out dir] [--seed n] [--evals n]");
  process.exit(2);
}
const outDir = opt("--out", "out");
const seed = Number(opt("--seed", 7));
const evals = Number(opt("--evals", 900));

const site = loadSite(JSON.parse(fs.readFileSync(file, "utf8")));
console.log(`${site.name}: ${site.areaM2.toFixed(1)} m², 深 ${site.frame.D} × 寬 ${site.frame.W} cm, ${site.zones.rows.length} 排, 需求 ${site.program.bedrooms} 房 ${site.program.baths} 衛${site.program.openKitchen ? "（開放廚房）" : ""}`);

let specs = [];
if (flag("--llm")) {
  const { proposeSpecs } = await import("../src/llm.js");
  try {
    const got = await proposeSpecs(site, { log: (m) => console.log(m) });
    console.log(`Claude 提出 ${got.length} 個方案`);
    specs.push(...got);
  } catch (err) {
    console.error(`LLM 失敗，改用離線方案：${err.message}`);
  }
  specs.push(heuristicSpec(site, "balanced"));
} else {
  specs = Object.keys(STYLES).map((k) => heuristicSpec(site, k));
}

fs.mkdirSync(outDir, { recursive: true });
const summary = [];
specs.forEach((spec, n) => {
  const res = solve(site, spec, { evals, seed: seed + n });
  const name = `${site.name}-${n + 1}`;
  const title = `${spec.title}（${spec.source === "llm" ? "AI" : "離線"}）${res.variant && res.variant !== "照規劃" ? ` · 修補：${res.variant}` : ""}`;
  if (res.landed) fs.writeFileSync(path.join(outDir, `${name}.svg`), renderSVG(site, res, { title }));
  const line = {
    file: res.landed ? `${name}.svg` : null,
    title: spec.title,
    source: spec.source,
    ok: res.ok,
    variant: res.variant || null,
    ms: res.ms,
    fails: res.check ? res.check.fails.map((f) => f.text) : res.why,
    warns: res.check ? res.check.warns.map((w) => w.text) : [],
    rooms: res.landed ? res.landed.rooms.filter((r) => r.cells).map((r) => ({ name: r.name, m2: +r.m2.toFixed(1), width: Math.round(r.width) })) : [],
    walls: res.landed ? res.landed.walls.length : 0,
    doors: res.landed ? res.landed.doors.length : 0,
    tries: res.tries,
  };
  summary.push(line);
  console.log(`  ${line.ok ? "✓" : "✗"} ${spec.title.padEnd(6)} ${String(res.ms).padStart(5)} ms  ${line.variant || ""}  ${line.ok ? `${line.walls} 段牆 ${line.doors} 樘門` : line.fails.slice(0, 2).join("；")}`);
});
fs.writeFileSync(path.join(outDir, `${site.name}.json`), JSON.stringify(summary, null, 2));
