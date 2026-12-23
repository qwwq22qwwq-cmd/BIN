import { test } from "node:test";
import assert from "node:assert/strict";
import { wallCapsules, doorBridges, snapDivider } from "../src/walls.js";
import { buildGrid, findRegions, cellsArea, outline } from "../src/grid.js";
import { polyArea } from "../src/geom.js";
import { partition } from "../src/zones.js";

const box = (w, h, t = 10) => [
  { id: "n", a: [0, 0], b: [w, 0], t }, { id: "e", a: [w, 0], b: [w, h], t },
  { id: "s", a: [w, h], b: [0, h], t }, { id: "w", a: [0, h], b: [0, 0], t },
];

test("net area is measured to the wall faces", () => {
  const g = buildGrid(wallCapsules(box(400, 300)));
  const { regions } = findRegions(g);
  assert.equal(regions.length, 1);
  assert.equal(cellsArea(g, regions[0].cells), 390 * 290);
});

test("wall faces that fall between grid lines are corrected, not rounded to the cell", () => {
  // 12 cm walls: faces at 6 and 394, never on a 5 cm grid line
  const g = buildGrid(wallCapsules(box(400, 300, 12)), { cell: 5 });
  const { regions } = findRegions(g);
  const exact = 388 * 288;
  assert.ok(Math.abs(cellsArea(g, regions[0].cells) - exact) / exact < 0.005, `${cellsArea(g, regions[0].cells)} vs ${exact}`);
  // and a slanted wall: a right triangle with legs 400, area loses the wall thickness strip
  const tri = [{ a: [0, 0], b: [400, 0], t: 10 }, { a: [400, 0], b: [0, 400], t: 10 }, { a: [0, 400], b: [0, 0], t: 10 }];
  const g2 = buildGrid(wallCapsules(tri), { cell: 5 });
  const r = findRegions(g2).regions[0];
  const inner = ((400 - 5 - 5 - 5 * Math.SQRT2) ** 2) / 2; // triangle shrunk by half a wall on every side
  assert.ok(Math.abs(cellsArea(g2, r.cells) - inner) / inner < 0.02, `${cellsArea(g2, r.cells)} vs ${inner}`);
});

test("a door gap is closed by one bridge; a wide opening stays open", () => {
  const door = box(800, 300).concat([{ id: "a", a: [400, 0], b: [400, 120] }, { id: "b", a: [400, 210], b: [400, 300] }]);
  const caps = wallCapsules(door);
  const br = doorBridges(caps);
  assert.equal(br.length, 1);
  assert.equal(br[0].gap, 78); // 90 cm opening minus two half walls
  assert.equal(findRegions(buildGrid(caps.concat(br))).regions.length, 2);
  const wide = box(800, 300).concat([{ id: "a", a: [400, 0], b: [400, 80] }]); // 220 cm opening
  const caps2 = wallCapsules(wide);
  assert.equal(doorBridges(caps2).length, 0);
  assert.equal(findRegions(buildGrid(caps2)).regions.length, 1);
});

test("a gap in the outer wall (the front door) does not let the inside leak outside", () => {
  const walls = [{ a: [0, 0], b: [80, 0] }, { a: [170, 0], b: [400, 0] }, ...box(400, 300).slice(1)];
  const p = partition({ walls });
  assert.equal(p.regions.length, 1);
  assert.equal(p.bridges.length, 1);
  assert.equal(partition({ walls }, { bridges: false }).regions.length, 0);
});

test("T and L joints are not mistaken for door gaps", () => {
  const walls = box(800, 300).concat([{ a: [400, 0], b: [400, 300] }]);
  assert.equal(doorBridges(wallCapsules(walls)).length, 0);
});

test("a rough divider is extended to the walls", () => {
  const caps = wallCapsules(box(800, 300));
  const s = snapDivider([[400, 100], [402, 200]], caps);
  assert.equal(s.ok, true);
  assert.ok(Math.abs(s.pts[0].y - 5) < 1 && Math.abs(s.pts[1].y - 295) < 1, JSON.stringify(s.pts));
});

test("outline polygons cover exactly the cells, holes included", () => {
  const walls = box(600, 600).concat(box(200, 200).map((w) => ({ ...w, a: [w.a[0] + 200, w.a[1] + 200], b: [w.b[0] + 200, w.b[1] + 200] })));
  const g = buildGrid(wallCapsules(walls));
  const { regions } = findRegions(g);
  const ring = regions[0];
  const loops = outline(g, ring.cells);
  assert.equal(loops.length, 2);
  const area = Math.abs(loops.map(polyArea).reduce((a, b) => a + b, 0));
  assert.equal(area, ring.cells.length * g.size * g.size);
});

test("slivers in wall corners are not rooms", () => {
  // a 60 × 60 cm pocket is below the 0.8 m² minimum
  const walls = box(400, 300).concat([{ a: [0, 60], b: [60, 60] }, { a: [60, 60], b: [60, 0] }]);
  assert.equal(partition({ walls }).regions.length, 1);
});
