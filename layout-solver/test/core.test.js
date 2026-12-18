import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadSite } from "../src/site.js";
import { heuristicSpec, normalizeSpec, specProblems, STYLES } from "../src/spec.js";
import { solve } from "../src/solver.js";
import { renderSVG } from "../src/render.js";

const load = (name) => loadSite(JSON.parse(fs.readFileSync(new URL(`../examples/${name}.json`, import.meta.url))));

test("frame and zones: shallow plan gets two rows, entrance cell marked", () => {
  const site = load("apt-shallow");
  assert.deepEqual(site.zones.rows, ["front", "back"]);
  const doors = site.zones.cells.filter((c) => c.entrance);
  assert.equal(doors.length, 1);
  assert.equal(doors[0].row, "front");
});

test("frame and zones: entrance on a side wall still reads as the front row", () => {
  const site = load("apt-L");
  assert.equal(site.zones.rows.length, 3);
  assert.equal(site.zones.cells.find((c) => c.entrance).row, "front");
});

test("heuristic specs meet the programme for every style", () => {
  for (const name of ["apt-rect", "apt-shallow", "apt-L"]) {
    const site = load(name);
    for (const key of Object.keys(STYLES)) assert.deepEqual(specProblems(heuristicSpec(site, key), site.program), [], `${name}/${key}`);
  }
});

test("normalizeSpec drops unknown types and dangling links", () => {
  const spec = normalizeSpec({
    title: "x",
    rooms: [
      { id: "a", type: "living", row: "front", col: "left", share: 999 },
      { id: "b", type: "spaceship", row: "front", col: "left" },
      { id: "c", type: "entry", row: "front", col: "center" },
    ],
    links: [{ a: "a", b: "c", kind: "open" }, { a: "a", b: "b", kind: "door" }],
  });
  assert.equal(spec.rooms.length, 2);
  assert.equal(spec.rooms[0].share, 70);
  assert.equal(spec.links.length, 1);
});

test("solver: shallow plan lands a passing layout, deterministically", () => {
  const site = load("apt-shallow");
  const spec = heuristicSpec(site, "balanced");
  const a = solve(site, spec, { seed: 7 });
  const b = solve(site, spec, { seed: 7 });
  assert.equal(a.ok, true, JSON.stringify(a.check.fails));
  assert.deepEqual(a.rects, b.rects);
  assert.ok(a.landed.doors.length >= 3);
  assert.match(renderSVG(site, a, { title: "t" }), /^<svg/);
});

test("solver: infeasible programme is reported, not solved", () => {
  const site = load("apt-shallow");
  const spec = heuristicSpec(site, "balanced");
  spec.rooms = spec.rooms.filter((r) => r.type !== "bath");
  const res = solve(site, spec);
  assert.equal(res.ok, false);
  assert.match(res.why.join(), /衛浴/);
});
