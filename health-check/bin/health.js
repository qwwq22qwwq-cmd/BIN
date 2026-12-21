#!/usr/bin/env node
// Usage:
//   node bin/health.js <plan.json> [--rules my-rules.json] [--out dir] [--json]
//   node bin/health.js <plan.json> --author "我們的走道一律 90 公分" [--save my-rules.json]
//
// --rules  user overrides: { "overrides": { "<rule id>": { "enabled": false, "params": {...} } }, "custom": [rule, ...] }
// --author asks Claude to write one rule from a sentence, validates it and runs it on the plan;
//          with --save the rule is appended to that rules file's "custom" list.

import fs from "node:fs";
import path from "node:path";
import { loadPlan } from "../src/plan.js";
import { effectiveRules, runRules } from "../src/rules.js";
import { renderReport } from "../src/render.js";

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const flag = (name) => args.includes(name);
const VALUED = new Set(["--rules", "--out", "--author", "--save"]);
const file = args.find((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));
if (!file) {
  console.error("usage: node bin/health.js <plan.json> [--rules file] [--out dir] [--json] [--author \"句子\" [--save file]]");
  process.exit(2);
}

const plan = loadPlan(JSON.parse(fs.readFileSync(file, "utf8")));
const rulesFile = opt("--rules", null);
const user = rulesFile && fs.existsSync(rulesFile) ? JSON.parse(fs.readFileSync(rulesFile, "utf8")) : {};
const SEV = { error: "✗ 要改", warn: "! 建議改", info: "· 參考" };

const author = opt("--author", null);
if (author) {
  const { authorRule } = await import("../src/author.js");
  let res;
  try {
    res = await authorRule(author);
  } catch (err) {
    console.error(`呼叫 Claude 失敗：${err.message}`);
    console.error("需要 Anthropic API 憑證：執行 ant auth login，或設定 ANTHROPIC_API_KEY。");
    process.exit(1);
  }
  if (!res.rule) {
    console.log(`沒辦法寫成規則：${res.reason}`);
    process.exit(1);
  }
  console.log(`Claude：${res.reason}`);
  console.log(JSON.stringify(res.rule, null, 2));
  if (res.problems.length) {
    console.log(`規則沒通過驗證：${res.problems.join("；")}`);
    process.exit(1);
  }
  const trial = runRules(plan, [{ ...res.rule, enabled: true, custom: true }]);
  console.log(trial.findings.length ? `在 ${plan.name} 上找到 ${trial.findings.length} 處：` : `在 ${plan.name} 上沒有找到問題。`);
  for (const f of trial.findings) console.log(`  ${SEV[f.severity]}  ${f.detail}`);
  const save = opt("--save", null);
  if (save) {
    const data = fs.existsSync(save) ? JSON.parse(fs.readFileSync(save, "utf8")) : {};
    data.custom = [...(data.custom || []).filter((r) => r.id !== res.rule.id), res.rule];
    fs.writeFileSync(save, JSON.stringify(data, null, 2) + "\n");
    console.log(`已存到 ${save}`);
  }
  process.exit(0);
}

const { rules, skipped } = effectiveRules(user);
for (const s of skipped) console.error(`略過自訂規則 ${s.id ?? "?"}：${s.problems.join("；")}`);
const result = runRules(plan, rules);
for (const f of result.failed) console.error(`規則 ${f.id} 執行失敗：${f.error}`);

if (flag("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`${plan.name}：${result.score} 分（要改 ${result.counts.error}・建議改 ${result.counts.warn}・參考 ${result.counts.info}）`);
  result.findings.forEach((f, i) => {
    console.log(`${String(i + 1).padStart(2)}. ${SEV[f.severity]}  ${f.title}：${f.detail}${f.fix ? `  → ${f.fix.text}` : ""}`);
  });
}

const outDir = opt("--out", null);
if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const svg = path.join(outDir, `${plan.name}-health.svg`);
  fs.writeFileSync(svg, renderReport(plan, result));
  fs.writeFileSync(path.join(outDir, `${plan.name}-health.json`), JSON.stringify(result, null, 2));
  if (!flag("--json")) console.log(`報告：${svg}`);
}
