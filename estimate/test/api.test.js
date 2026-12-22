import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as api from "../src/index.js";

const { estimate, toJSON, validatePlan, renderHTML, DEMO_RATES } = api;
const reno = () => JSON.parse(fs.readFileSync(new URL("../examples/reno-a.json", import.meta.url)));

test("estimate(): one call, plain-data result, same numbers as the steps", () => {
  const res = estimate(reno());
  assert.equal(res.ok, true);
  assert.equal(res.schemaVersion, 1);
  assert.equal(res.rates.demo, true);
  assert.deepEqual(res.total, { low: 602800, high: 994400 });
  assert.deepEqual(res.unpriced.map((u) => u.key).sort(), ["cab.tbd", "door.tbd"]);
  const json = JSON.parse(JSON.stringify(toJSON(res)));
  assert.equal(json.model, undefined);
  assert.equal(json.rows.length, res.rows.length);
  assert.match(renderHTML(res.model, res), /<svg/);
});

test("estimate(): options override the plan's project settings", () => {
  const a = estimate(reno(), { region: "south", grade: "fine", management: 0, tax: false });
  assert.deepEqual(a.settings, { region: "south", grade: "fine", management: 0, tax: false });
  assert.deepEqual(a.total, a.subtotal);
  const own = estimate(reno(), { rates: { version: "mine", rows: { "paint.wall": { unit: "坪", low: 1000, high: 1000 } } } });
  assert.equal(own.rates.demo, false);
  assert.equal(own.priced, 1);
});

test("estimate(): bad input comes back as errors with paths, never a throw", () => {
  assert.deepEqual(estimate(null).errors.map((e) => e.path), [""]);
  const doc = reno();
  doc.walls[2].a = [0];
  doc.rooms[0].floor.finish = "marble";
  doc.items[1].id = "tv";
  const res = estimate(doc);
  assert.equal(res.ok, false);
  assert.deepEqual(res.errors.map((e) => e.path).sort(), ["items[1].id", "rooms[0].floor.finish", "walls[2].a"]);
  assert.equal(estimate(reno(), { region: "mars" }).errors[0].path, "region");
  assert.equal(estimate(reno(), { rates: { nope: 1 } }).errors[0].path, "rates");
});

test("validatePlan(): warnings for what will end up unpriced or ignored", () => {
  const doc = reno();
  doc.colour = "red";
  const v = validatePlan(doc);
  assert.equal(v.ok, true);
  assert.deepEqual(v.warnings.map((w) => w.path).sort(), ["colour", "doors[3].spec", "items[5].height"]);
  const res = estimate(reno(), { qtyOverrides: { "made.up": 3 } });
  assert.ok(res.warnings.some((w) => w.path === "qtyOverrides.made.up"));
});

test("the module itself uses no Node-only APIs (runs in a browser)", () => {
  for (const f of fs.readdirSync(new URL("../src/", import.meta.url))) {
    const src = fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /from\s+["']node:|require\(|process\./, f);
  }
});

test("every name the type declarations promise is exported", () => {
  const dts = fs.readFileSync(new URL("../index.d.ts", import.meta.url), "utf8");
  const names = [...dts.matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1]);
  for (const n of names) assert.ok(n in api, n);
  assert.ok(DEMO_RATES.rows["paint.wall"]);
});
