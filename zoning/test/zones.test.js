import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { zone, applySplit, useOf, mergedName, guillotine, toJSON } from "../src/index.js";
import { renderHTML } from "../src/render.js";

const box = (w, h) => [
  { a: [0, 0], b: [w, 0], t: 10 }, { a: [w, 0], b: [w, h], t: 10 }, { a: [w, h], b: [0, h], t: 10 }, { a: [0, h], b: [0, 0], t: 10 },
];
const example = () => JSON.parse(fs.readFileSync(new URL("../examples/open-plan.json", import.meta.url)));
const named = (res, n) => res.zones.find((z) => z.name === n);

test("two names in one room: a warning, not a guess", () => {
  const res = zone({ walls: box(800, 300), labels: [{ name: "客廳", at: [100, 100] }, { name: "餐廳", at: [600, 100] }] });
  assert.equal(res.zones.length, 1);
  assert.equal(res.zones[0].name, "客廳／餐廳");
  assert.deepEqual(res.warnings.map((w) => w.type), ["multi"]);
});

test("a divider splits the room and the two areas add back up", () => {
  const whole = zone({ walls: box(800, 300) }).zones[0].areaM2;
  const res = zone({ walls: box(800, 300), dividers: [{ pts: [[400, 100], [400, 200]] }], labels: [{ name: "A", at: [100, 100] }, { name: "B", at: [600, 100] }] });
  assert.equal(res.zones.length, 2);
  assert.equal(res.dividers[0].snapped, true);
  assert.ok(Math.abs(named(res, "A").areaM2 + named(res, "B").areaM2 - whole) <= 0.02);
  assert.equal(named(res, "A").areaM2, named(res, "B").areaM2);
});

test("blocks: the smaller one wins inside a bigger one; partial overlap is reported", () => {
  const res = zone({ walls: box(800, 400), blocks: [
    { name: "客餐廳", box: [0, 0, 800, 400] }, { name: "玄關", box: [0, 0, 150, 150] }, { name: "餐廳", box: [500, 200, 800, 400] }, { name: "書桌區", box: [700, 300, 900, 500] },
  ] });
  const ent = named(res, "玄關");
  assert.ok(Math.abs(ent.areaM2 - (1.45 * 1.45)) < 0.05, String(ent.areaM2));
  assert.ok(res.warnings.some((w) => w.type === "overlap"));
  const total = res.zones.reduce((s, z) => s + z.areaM2, 0);
  assert.ok(Math.abs(total - 7.9 * 3.9) < 0.05, String(total)); // no cell counted twice
});

test("a block outside the walls keeps its drawn size and is flagged", () => {
  const res = zone({ walls: box(400, 300), blocks: [{ name: "陽台", box: [0, 320, 400, 450] }] });
  assert.equal(named(res, "陽台").areaM2, 5.2);
  assert.ok(res.warnings.some((w) => w.type === "outside"));
});

test("uses come from furniture, and names fold known combinations", () => {
  assert.equal(useOf({ sym: "sofa" }), "客廳");
  assert.equal(useOf({ sym: "table", name: "書桌" }), "書房");
  assert.equal(useOf({ sym: "sink", name: "洗衣槽" }), "洗衣");
  assert.equal(useOf({ sym: "sink" }), "衛浴");
  assert.equal(mergedName(["廚房", "客廳", "餐廳"]), "客餐廚");
  assert.equal(mergedName(["廚房", "客廳", "餐廳", "玄關"]), "玄關＋客餐廚");
  assert.equal(mergedName(["書房", "客廳"]), "客廳＋書房");
});

test("guillotine: cut through the widest gap; give up when groups overlap", () => {
  const cuts = [];
  const r = guillotine({ x1: 0, y1: 0, x2: 1000, y2: 400 }, [
    { key: "A", box: { x1: 0, y1: 0, x2: 300, y2: 400 } }, { key: "B", box: { x1: 500, y1: 0, x2: 600, y2: 100 } }, { key: "C", box: { x1: 500, y1: 300, x2: 600, y2: 400 } },
  ], cuts);
  assert.deepEqual(r.map((p) => p.key), ["A", "B", "C"]);
  assert.deepEqual(cuts.map((c) => [c.a, c.b]), [[{ x: 400, y: 0 }, { x: 400, y: 400 }], [{ x: 400, y: 200 }, { x: 1000, y: 200 }]]);
  assert.equal(guillotine({ x1: 0, y1: 0, x2: 100, y2: 100 }, [{ key: "A", box: { x1: 0, y1: 0, x2: 60, y2: 60 } }, { key: "B", box: { x1: 40, y1: 40, x2: 100, y2: 100 } }]), null);
});

test("example: what is detected and what is suggested", () => {
  const plan = example();
  const res = zone(plan);
  assert.equal(res.regions.length, 5);
  assert.equal(res.bridges.length, 5);
  assert.equal(named(res, "更衣區").kind, "block");
  const open = res.suggestions.find((s) => s.names.includes("客廳"));
  assert.equal(open.suggestedName, "玄關＋客餐廚");
  assert.deepEqual(open.split.map((p) => p.name), ["玄關", "客廳", "餐廳", "廚房"]);
  const bed2 = res.suggestions.find((s) => s.suggestedName === "臥室兼書房");
  assert.equal(bed2.cuts, undefined); // kept whole on purpose
  assert.ok(res.suggestions.some((s) => s.suggestedName === "洗衣" && !s.names.length));
});

test("applying the split: four named zones whose areas add up to the open room", () => {
  const plan = example();
  const before = zone(plan);
  const open = before.suggestions.find((s) => s.cuts);
  const after = zone(applySplit(plan, open));
  const parts = ["玄關", "客廳", "餐廳", "廚房"].map((n) => named(after, n));
  assert.ok(parts.every(Boolean));
  const sum = parts.reduce((s, z) => s + z.areaM2, 0);
  assert.ok(Math.abs(sum - named(before, "客廳／餐廳").areaM2) <= 0.05, `${sum}`);
  assert.ok(!after.warnings.some((w) => w.type === "multi"));
  assert.ok(after.dividers.every((d) => d.snapped));
  // the original plan is untouched
  assert.equal(plan.dividers.length, 0);
});

test("JSON output and report", () => {
  const plan = example();
  const res = zone(plan);
  const j = JSON.parse(JSON.stringify(toJSON(res)));
  assert.equal(j.zones.length, res.zones.length);
  assert.ok(j.zones.every((z) => z.outline.length));
  assert.match(renderHTML(plan, res), /自動封口/);
});
