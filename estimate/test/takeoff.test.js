import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadModel } from "../src/model.js";
import { takeoff, ITEMS } from "../src/takeoff.js";
import { inset, area } from "../src/geom.js";

// Two rooms, 400 × 300 centre lines each, walls 10 cm thick, ceiling 280.
function plan(extra = {}) {
  return {
    name: "t",
    ceiling: 280,
    walls: [
      { id: "n", a: [0, 0], b: [800, 0], t: 10 },
      { id: "e", a: [800, 0], b: [800, 300], t: 10 },
      { id: "s", a: [800, 300], b: [0, 300], t: 10 },
      { id: "w", a: [0, 300], b: [0, 0], t: 10 },
      { id: "mid", a: [400, 0], b: [400, 300], t: 10, ...(extra.mid || {}) },
    ],
    rooms: [
      { id: "a", type: "living", poly: [[0, 0], [400, 0], [400, 300], [0, 300]], ...(extra.a || {}) },
      { id: "b", type: "bedroom", poly: [[400, 0], [800, 0], [800, 300], [400, 300]], ...(extra.b || {}) },
    ],
    doors: extra.doors || [],
    windows: extra.windows || [],
    items: extra.items || [],
    points: extra.points || [],
  };
}
const row = (t, key) => t.rows.find((r) => r.key === key);

test("inset gives the area inside the wall faces", () => {
  const sq = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
  assert.equal(area(inset(sq, 5)), 390 * 290);
  const L = [[0, 0], [400, 0], [400, 200], [200, 200], [200, 400], [0, 400]].map(([x, y]) => ({ x, y }));
  assert.equal(Math.round(area(inset(L, 5))), 390 * 190 + 190 * 200); // the L shrinks on every face
});

test("demolished wall: length × height minus the door in it; the face is not painted", () => {
  const t = takeoff(loadModel(plan({
    mid: { stage: "demolish" },
    doors: [{ id: "d", a: [400, 100], b: [400, 190], stage: "demolish" }],
    a: { walls: { finish: "paint" } },
  })));
  assert.equal(row(t, "demo.wall").qty, 6.51); // 3 × 2.8 − 0.9 × 2.1
  assert.equal(row(t, "demo.door").qty, 1);
  // room a: net perimeter 2*(390+290) = 1360, minus the 300 cm demolished face, × 280, minus the door
  const m2 = ((1360 - 300) * 280) / 1e4 - 0.9 * 2.1;
  assert.equal(row(t, "paint.wall").qty, Math.round((m2 / 3.3058) * 100) / 100);
  assert.equal(row(t, "demo.debris").status, "estimate");
});

test("new door in an existing wall adds an opening; in a new wall it does not", () => {
  const door = { id: "d", a: [400, 100], b: [400, 190], stage: "new", spec: "wood" };
  const old = takeoff(loadModel(plan({ doors: [door] })));
  assert.equal(row(old, "masonry.opening").qty, 1);
  assert.equal(row(old, "door.wood").qty, 1);
  const fresh = takeoff(loadModel(plan({ mid: { stage: "new", build: "brick" }, doors: [door] })));
  assert.equal(row(fresh, "masonry.opening"), undefined);
  assert.equal(row(fresh, "masonry.brick").qty, 6.51);
});

test("missing information becomes its own unpriced row, and does not hold up the rest", () => {
  const t = takeoff(loadModel(plan({
    mid: { stage: "new" },
    doors: [{ id: "d", a: [400, 100], b: [400, 190], stage: "new" }],
    items: [
      { id: "w1", sym: "wardrobe", box: [10, 10, 213, 70], facing: "down", build: "carpentry", height: 240 },
      { id: "w2", sym: "desk", box: [10, 200, 131.2, 290], facing: "up", build: "carpentry" },
    ],
  })));
  assert.equal(row(t, "masonry.tbd").status, "needs_input");
  assert.equal(row(t, "door.tbd").status, "needs_input");
  assert.equal(row(t, "cab.tall").status, "ok");
  assert.equal(row(t, "cab.tall").qty, Math.round((203 / 30.3) * 100) / 100);
  assert.equal(row(t, "cab.tbd").status, "needs_input");
  assert.match(row(t, "cab.tbd").missing.join(), /desk的高度/);
});

test("bathroom: demolish, waterproof to 180, tile to the given height", () => {
  const t = takeoff(loadModel(plan({
    a: { type: "bath", floor: { finish: "tile", demolish: true }, walls: { finish: "tile", tileHeight: 240, demolishTile: true } },
    doors: [{ id: "d", a: [400, 100], b: [400, 170] }],
  })));
  const floor = (390 * 290) / 1e4;
  const per = 2 * (390 + 290);
  assert.equal(row(t, "demo.floor").qty, Math.round(floor * 100) / 100);
  assert.equal(row(t, "wet.waterproof").qty, Math.round((floor + (per * 180) / 1e4 - 0.7 * 1.8) * 100) / 100);
  assert.equal(row(t, "wet.wallTile").qty, Math.round((((per * 240) / 1e4 - 0.7 * 2.1) * 1.08) * 100) / 100);
});

test("new and moved points are counted, existing ones are not", () => {
  const t = takeoff(loadModel(plan({ points: [
    { kind: "power", at: [50, 50], stage: "new" }, { kind: "power", at: [60, 50] },
    { kind: "drain", at: [70, 50], stage: "move" }, { kind: "power220", at: [80, 50], stage: "new" },
  ] })));
  assert.equal(row(t, "elec.outlet").qty, 1);
  assert.equal(row(t, "plumb.point").qty, 1);
  assert.equal(row(t, "elec.circuit220").qty, 1);
});

test("every row traces back to real objects", () => {
  const m = loadModel(JSON.parse(fs.readFileSync(new URL("../examples/reno-a.json", import.meta.url))));
  const t = takeoff(m);
  for (const r of t.rows) {
    assert.ok(r.key in ITEMS);
    assert.ok(r.sources.length > 0, r.key);
    for (const s of r.sources) assert.ok(m.byId.has(s.id), `${r.key} → ${s.id}`);
  }
  // per-source quantities add up to the row (rows built from sources, not derived ones)
  for (const r of t.rows.filter((r) => r.sources.every((s) => s.qty != null))) {
    const sum = r.sources.reduce((s, x) => s + x.qty, 0);
    assert.ok(Math.abs(sum - r.qty) < 0.05 * r.sources.length + 0.01, `${r.key}: ${sum} vs ${r.qty}`);
  }
});
