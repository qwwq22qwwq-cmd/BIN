import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES } from "../src/templates.js";
import { box } from "./helpers.js";

const run = (name, plan, params) => TEMPLATES[name].run(plan, params);

test("clearance: any-side passes with one side open, fails when both are blocked, names the blocker", () => {
  const bed = { id: "bed", sym: "bed", box: [6, 6, 186, 216], facing: "down" }; // left side against the wall
  const p = { target: { syms: ["bed"] }, sides: ["left", "right"], min: 60, mode: "any" };
  assert.equal(run("clearance", box({ items: [bed] }), p).length, 0);
  const ward = { id: "ward", sym: "wardrobe", box: [200, 6, 260, 206], facing: "left" };
  const out = run("clearance", box({ items: [bed, ward] }), p);
  assert.equal(out.length, 1);
  assert.match(out[0].detail, /衣櫃/);
  assert.deepEqual(out[0].objIds, ["bed", "ward"]);
});

test("clearance: ignored kinds do not block", () => {
  const bed = { id: "bed", sym: "bed", box: [6, 6, 186, 216], facing: "down" };
  const ns = { id: "ns", sym: "nightstand", box: [186, 6, 231, 46], facing: "down" };
  // facing down, the bed's own left is the screen's right (+x)
  const p = { target: { syms: ["bed"] }, sides: ["left"], min: 60 };
  assert.equal(run("clearance", box({ items: [bed, ns] }), p).length, 1);
  assert.equal(run("clearance", box({ items: [bed, ns] }), { ...p, ignore: ["nightstand"] }).length, 0);
});

test("distance: min and max, edge to edge", () => {
  const sofa = { id: "sofa", sym: "sofa", box: [100, 200, 300, 290], facing: "up" };
  const near = { id: "t", sym: "coffeeTable", box: [150, 170, 250, 190], facing: "up" };
  const far = { id: "t", sym: "coffeeTable", box: [150, 60, 250, 110], facing: "up" };
  const ok = { id: "t", sym: "coffeeTable", box: [150, 110, 250, 160], facing: "up" };
  const p = { a: { syms: ["sofa"] }, b: { syms: ["coffeeTable"] }, min: 35, max: 60 };
  assert.match(run("distance", box({ items: [sofa, near] }), p)[0].detail, /10 cm（至少 35）/);
  assert.match(run("distance", box({ items: [sofa, far] }), p)[0].detail, /90 cm（最多 60）/);
  assert.equal(run("distance", box({ items: [sofa, ok] }), p).length, 0);
});

test("size: door width and item depth", () => {
  const plan = box({ doors: [{ id: "d", a: [200, 300], b: [260, 300], type: "swing", side: 1 }], items: [{ id: "wr", sym: "wardrobe", box: [6, 200, 206, 250], facing: "up" }] });
  assert.equal(run("size", plan, { target: { types: ["door"], doorTypes: ["swing"] }, prop: "width", min: 75 }).length, 1);
  assert.match(run("size", plan, { target: { syms: ["wardrobe"] }, prop: "depth", min: 55 })[0].detail, /深 50 cm/);
  assert.equal(run("size", plan, { target: { syms: ["wardrobe"] }, prop: "width", min: 150 }).length, 0);
});

test("perRoom: per-area requirement rounds up", () => {
  const plan = box({ points: [{ kind: "power", at: [10, 10] }] }); // 12 m²
  assert.match(run("perRoom", plan, { count: { kinds: ["power"] }, perM2: 10 })[0].detail, /1 個，建議至少 2 個/);
  assert.equal(run("perRoom", plan, { count: { kinds: ["power"] }, min: 1 }).length, 0);
  assert.equal(run("perRoom", plan, { count: { kinds: ["power"] }, perM2: 10, roomTypes: ["kitchen"] }).length, 0);
});

test("needsNearby: reports each missing service", () => {
  const plan = box({ items: [{ id: "wm", sym: "washer", box: [300, 200, 360, 260], facing: "up" }], points: [{ kind: "water", at: [380, 250] }] });
  const out = run("needsNearby", plan, { items: [{ syms: ["washer"], needs: ["power", "water", "drain"] }], radius: 100 });
  assert.match(out[0].detail, /插座、排水孔/);
  assert.doesNotMatch(out[0].detail, /給水/);
});

test("doorSwing: furniture inside the swing is caught, outside is not", () => {
  const door = { id: "d", a: [200, 300], b: [285, 300], type: "swing", hinge: "b", side: 1 }; // opens into the room (up)
  const inSwing = { id: "x", sym: "nightstand", box: [210, 240, 255, 290], facing: "down" };
  const clear = { id: "x", sym: "nightstand", box: [100, 240, 145, 290], facing: "down" };
  const out = run("doorSwing", box({ doors: [door], items: [inSwing] }), {});
  assert.equal(out.length, 1);
  assert.equal(out[0].fix.to, "slide");
  assert.equal(run("doorSwing", box({ doors: [door], items: [clear] }), {}).length, 0);
});

test("underBeam: only beams lower than the threshold", () => {
  const bed = { id: "bed", sym: "bed", box: [100, 50, 280, 260], facing: "down" };
  const beams = (bottom) => [{ id: "b", a: [0, 150], b: [400, 150], width: 40, bottom }];
  assert.equal(run("underBeam", box({ items: [bed], beams: beams(240) }), { target: { syms: ["bed"] }, below: 260 }).length, 1);
  assert.equal(run("underBeam", box({ items: [bed], beams: beams(265) }), { target: { syms: ["bed"] }, below: 260 }).length, 0);
});

test("drainAlign: suggests a standard rough-in that fits, else a move", () => {
  const wc = (roughIn) => ({ id: "wc", sym: "toilet", box: [324, 100, 394, 140], facing: "left", roughIn });
  const drain = (x, y) => [{ id: "dr", kind: "drain", at: [x, y] }];
  assert.equal(run("drainAlign", box({ items: [wc(30)], points: drain(364, 120) }), {}).length, 0);
  const swap = run("drainAlign", box({ items: [wc(30)], points: drain(354, 120) }), {});
  assert.equal(swap[0].fix.kind, "roughIn");
  assert.equal(swap[0].fix.to, 40);
  const move = run("drainAlign", box({ items: [wc(30)], points: drain(364, 140) }), {});
  assert.equal(move[0].fix.kind, "move");
  assert.match(run("drainAlign", box({ items: [wc(30)] }), {})[0].detail, /找不到排水孔/);
});

test("reach: a sofa across the doorway cuts the room off; a clear path passes", () => {
  const rooms = [
    { id: "a", type: "living", name: "客廳", poly: [[0, 0], [400, 0], [400, 150], [0, 150]] },
    { id: "b", type: "bedroom", name: "臥室", poly: [[0, 150], [400, 150], [400, 300], [0, 300]] },
  ];
  const walls = [{ id: "mid", a: [0, 150], b: [400, 150], t: 12 }];
  const doors = [{ id: "bd", a: [250, 150], b: [335, 150], type: "slide" }];
  assert.equal(TEMPLATES.reach.run(box({ rooms, walls, doors }), { min: 80 }).length, 0);
  const sofa = { id: "sofa", sym: "sofa", box: [200, 80, 390, 144], facing: "up" };
  const out = TEMPLATES.reach.run(box({ rooms, walls, doors, items: [sofa] }), { min: 80 });
  assert.equal(out.length, 1);
  assert.match(out[0].detail, /臥室門.*沙發/);
});
