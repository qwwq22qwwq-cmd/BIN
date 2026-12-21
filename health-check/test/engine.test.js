import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadPlan } from "../src/plan.js";
import { BUILTIN_RULES, effectiveRules, runRules, validateRule } from "../src/rules.js";
import { TEMPLATES } from "../src/templates.js";
import { renderReport } from "../src/render.js";

const home = () => loadPlan(JSON.parse(fs.readFileSync(new URL("../examples/home-a.json", import.meta.url))));

test("every built-in rule is valid and unique", () => {
  const ids = new Set();
  for (const r of BUILTIN_RULES) {
    assert.deepEqual(validateRule(r), [], r.id);
    assert.ok(!ids.has(r.id), `duplicate ${r.id}`);
    ids.add(r.id);
  }
});

test("validateRule explains what is wrong", () => {
  assert.match(validateRule({ id: "x", template: "nope" }).join(), /nope/);
  const p = validateRule({ id: "x", template: "clearance", severity: "fatal", params: { sides: ["up"], min: "60", colour: 1 } });
  assert.ok(p.some((s) => /嚴重度/.test(s)));
  assert.ok(p.some((s) => /target 必填/.test(s)));
  assert.ok(p.some((s) => /sides/.test(s)));
  assert.ok(p.some((s) => /min/.test(s)));
  assert.ok(p.some((s) => /colour/.test(s)));
});

test("example plan: the planted problems are found", () => {
  const res = runRules(home(), effectiveRules().rules);
  const fired = new Set(res.findings.map((f) => f.ruleId));
  for (const id of ["reach", "door-swing", "toilet-drain", "room-light", "bath-door-width", "bed-foot", "wardrobe-front", "bed-beam", "sofa-table", "stove-sink", "outlet-water", "appliance-power"]) {
    assert.ok(fired.has(id), `expected ${id}`);
  }
  // things that are fine in the plan stay quiet
  for (const id of ["fridge-front", "counter-front", "toilet-front", "toilet-side", "basin-front", "dining-seat", "tv-distance", "desk-seat", "bed-side"]) {
    assert.ok(!fired.has(id), `unexpected ${id}`);
  }
  assert.deepEqual(res.failed, []);
  assert.equal(res.findings[0].severity, "error");
});

test("fixing the plan raises the score", () => {
  const doc = JSON.parse(fs.readFileSync(new URL("../examples/home-a.json", import.meta.url)));
  const before = runRules(loadPlan(doc), effectiveRules().rules).score;
  doc.items.find((i) => i.id === "toilet").roughIn = 40;
  doc.items = doc.items.filter((i) => i.id !== "ns-r");
  doc.points.push({ kind: "light", at: [650, 550] });
  doc.items.find((i) => i.id === "sofa").box = [100, 304, 290, 394];
  const res = runRules(loadPlan(doc), effectiveRules().rules);
  assert.equal(res.counts.error, 0, JSON.stringify(res.findings.filter((f) => f.severity === "error")));
  assert.ok(res.score > before);
});

test("overrides: disable a rule, change a number, add a custom rule", () => {
  const user = {
    overrides: { "sofa-table": { enabled: false }, "door-width": { params: { min: 70 } } },
    custom: [
      { id: "walkway-90", template: "reach", severity: "warn", title: "走道 90", params: { min: 90 } },
      { id: "broken", template: "clearance", params: {} },
    ],
  };
  const { rules, skipped } = effectiveRules(user);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].id, "broken");
  const res = runRules(home(), rules);
  const fired = res.findings.map((f) => f.ruleId);
  assert.ok(!fired.includes("sofa-table"));
  assert.ok(!fired.includes("door-width")); // the 70 cm laundry door now passes
  assert.ok(res.findings.some((f) => f.ruleId === "walkway-90" && f.custom));
});

test("a rule that throws is reported, the rest still run", () => {
  TEMPLATES.boom = { label: "x", doc: "", params: {}, run() { throw new Error("kaboom"); } };
  try {
    const res = runRules(home(), [{ id: "b", template: "boom" }, ...effectiveRules().rules]);
    assert.equal(res.failed[0].id, "b");
    assert.ok(res.findings.length > 0);
  } finally {
    delete TEMPLATES.boom;
  }
});

test("duplicate ids are rejected", () => {
  const doc = JSON.parse(fs.readFileSync(new URL("../examples/home-a.json", import.meta.url)));
  doc.items[0].id = "living";
  assert.throws(() => loadPlan(doc), /重複/);
});

test("report renders", () => {
  const plan = home();
  const svg = renderReport(plan, runRules(plan, effectiveRules().rules));
  assert.match(svg, /^<svg/);
  assert.match(svg, /門打不開/);
});
