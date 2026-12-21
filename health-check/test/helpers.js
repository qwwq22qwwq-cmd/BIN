// A 400 × 300 room with an entry door on the top wall; tests add items, points and doors.
import { loadPlan } from "../src/plan.js";

export function box(extra = {}) {
  return loadPlan({
    name: "t",
    walls: [
      { id: "n", a: [0, 0], b: [400, 0], t: 12 },
      { id: "e", a: [400, 0], b: [400, 300], t: 12 },
      { id: "s", a: [400, 300], b: [0, 300], t: 12 },
      { id: "w", a: [0, 300], b: [0, 0], t: 12 },
      ...(extra.walls || []),
    ],
    rooms: extra.rooms || [{ id: "r", type: "bedroom", name: "臥室", poly: [[0, 0], [400, 0], [400, 300], [0, 300]] }],
    doors: [{ id: "entry", a: [40, 0], b: [130, 0], type: "slide", entry: true }, ...(extra.doors || [])],
    items: extra.items || [],
    points: extra.points || [],
    beams: extra.beams || [],
  });
}
