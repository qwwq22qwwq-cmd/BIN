// zoning: rooms from walls, zones from what the user marked, uses from furniture.
//
//   import { zone } from "./src/index.js";
//   const res = zone(plan);           // res.zones, res.warnings, res.suggestions
//   const next = applySplit(plan, res.suggestions[0]);

import { partition, M2_PER_PING } from "./zones.js";
import { suggest, applySplit, useOf, mergedName, guillotine, USES } from "./uses.js";
import { GAP_MAX } from "./walls.js";

export function zone(plan, opt = {}) {
  const part = partition(plan, opt);
  const suggestions = part.grid ? suggest(plan, part, opt) : [];
  return { ...part, suggestions };
}

/** Plain data for JSON: zones with outlines, warnings, suggestions, bridges. */
export function toJSON(res) {
  const pt = (p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  return {
    zones: res.zones.map((z) => ({ id: z.id, kind: z.kind, name: z.name, names: z.names, color: z.color, areaM2: z.areaM2, ping: z.ping, outside: !!z.outside, outline: z.outline.map((l) => l.map(pt)) })),
    warnings: res.warnings,
    suggestions: res.suggestions,
    bridges: res.bridges.map((b) => ({ from: b.from, gap: b.gap, a: pt({ x: b.ax, y: b.ay }), b: pt({ x: b.bx, y: b.by }) })),
    dividers: res.dividers.map((d) => ({ id: d.id, snapped: d.snapped, pts: d.pts.map(pt) })),
    grid: res.grid ? { cell: res.grid.size, cols: res.grid.cols, rows: res.grid.rows } : null,
  };
}

export { partition, suggest, applySplit, useOf, mergedName, guillotine, USES, GAP_MAX, M2_PER_PING };
