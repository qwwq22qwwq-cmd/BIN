import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadModel } from "../src/model.js";
import { takeoff } from "../src/takeoff.js";
import { loadRates, price, fmtNT } from "../src/price.js";
import { renderHTML } from "../src/report.js";

const demoRates = () => loadRates(JSON.parse(fs.readFileSync(new URL("../examples/rates-demo.json", import.meta.url))));
const fake = (rows) => ({ rows: rows.map((r) => ({ sources: [], notes: [], missing: [], status: "ok", ...r })), flagged: [] });

test("bands multiply by region and grade", () => {
  const rates = loadRates({ rows: { "paint.wall": { unit: "坪", low: 1000, high: 2000 } }, regions: { x: { label: "X", k: 0.9 } }, grades: { g: { label: "G", k: 1.5 } } });
  const p = price(fake([{ key: "paint.wall", label: "油漆", unit: "坪", qty: 10 }]), rates, { region: "x", grade: "g" });
  assert.deepEqual([p.rows[0].band.low, p.rows[0].band.high], [13500, 27000]);
  assert.deepEqual([p.rows[0].band.unitLow, p.rows[0].band.unitHigh], [1350, 2700]);
  assert.deepEqual(p.total, { low: 13500, high: 27000 });
});

test("unpriced rows are listed and left out of the total, never counted as zero silently", () => {
  const rates = loadRates({ rows: { "paint.wall": { unit: "坪", low: 1000, high: 1000 } } });
  const p = price(fake([
    { key: "paint.wall", label: "油漆", unit: "坪", qty: 1 },
    { key: "door.wood", label: "門", unit: "樘", qty: 1 },
    { key: "cab.tbd", label: "櫃", unit: "尺", qty: 3, status: "needs_input", missing: ["高度"] },
  ]), rates);
  assert.equal(p.priced, 1);
  assert.deepEqual(p.unpriced.map((u) => u.key), ["door.wood", "cab.tbd"]);
  assert.match(p.unpriced[0].why, /價目檔沒有/);
  assert.match(p.unpriced[1].why, /高度/);
  assert.equal(p.total.low, 1000);
});

test("management fee and tax stack on the subtotal", () => {
  const rates = loadRates({ rows: { "paint.wall": { unit: "坪", low: 10000, high: 20000 } } });
  const p = price(fake([{ key: "paint.wall", label: "", unit: "坪", qty: 10 }]), rates, { management: 0.1, tax: true });
  assert.deepEqual(p.total, { low: 115500, high: 231000 });
});

test("quantity overrides keep the computed value alongside", () => {
  const rates = loadRates({ rows: { "paint.wall": { unit: "坪", low: 1000, high: 1000 } } });
  const p = price(fake([{ key: "paint.wall", label: "", unit: "坪", qty: 10 }]), rates, { qtyOverrides: { "paint.wall": 12 } });
  assert.equal(p.rows[0].qty, 12);
  assert.equal(p.rows[0].qtyBase, 10);
  assert.equal(p.rows[0].overridden, true);
  assert.equal(p.total.low, 12000);
});

test("rates file: unknown keys, wrong units and broken bands are dropped with a reason", () => {
  const r = loadRates({ rows: {
    "paint.wall": { unit: "m²", low: 300, high: 500 },
    "made.up": { low: 1, high: 2 },
    "door.wood": { unit: "樘", low: 5000, high: 3000 },
    "door.slide": { unit: "樘", low: 18000, high: 30000 },
  } });
  assert.deepEqual(Object.keys(r.rows), ["door.slide"]);
  assert.equal(r.dropped.length, 3);
  assert.ok(r.dropped.find((d) => d.key === "paint.wall").why.includes("坪"));
});

test("example: two rows wait for input, the rest are priced, report renders", () => {
  const m = loadModel(JSON.parse(fs.readFileSync(new URL("../examples/reno-a.json", import.meta.url))));
  const p = price(takeoff(m), demoRates(), m.project);
  assert.deepEqual(p.unpriced.map((u) => u.key).sort(), ["cab.tbd", "door.tbd"]);
  assert.ok(p.total.low > 0 && p.total.high > p.total.low);
  const html = renderHTML(m, p);
  assert.match(html, /data-ids="w-kit-open"/);
  assert.match(html, /還不能計價/);
});

test("money formatting", () => {
  assert.equal(fmtNT(8500), "8,500");
  assert.equal(fmtNT(123456), "12.3 萬");
});
