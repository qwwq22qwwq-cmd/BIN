// Claude proposes the zoning (which room goes in which zone); the solver does the geometry.
//
// The model never sees coordinates. It gets the same coarse picture a designer would sketch
// first: a 3×3 (or 2×3) grid relative to the front door, with windows, plumbing and the
// entrance marked per cell, plus the room programme. It answers with topological specs that
// src/spec.js normalises and src/solver.js lands on the real outline.

import Anthropic from "@anthropic-ai/sdk";
import { TYPES, LABEL, MIN, SPAN, normalizeSpec, specProblems } from "./spec.js";

export const MODEL = "claude-opus-5-5";

const SYSTEM = `You help plan apartment floor layouts in Taiwan. You only decide the zoning: which
room goes in which part of the plan. A separate geometric solver turns your zoning into walls
and doors, so never give coordinates or sizes in centimetres.

The plan is described as a grid seen from the front door, looking in:
- rows: "front" is the band along the wall with the front door, "back" is the far band and
  "middle" (only present in deep plans) is between them.
- columns: "left", "center", "right" as seen standing at the door looking in.
Each cell says how much of it is inside the apartment, which walls of it have windows, which
plumbing points (bath / kitchen / any) are in it, and whether the front door is in it.

Rules the solver enforces, so your zoning should make them easy to meet:
- The front door opens into the entry (玄關); place the entry in the cell holding the door.
- Bedrooms, the master bedroom, the living room and any study need a cell with a window.
- Bathrooms must sit on a cell with bath or "any" plumbing; the kitchen should sit on kitchen
  or "any" plumbing.
- Every private room must be reachable from a public room or the corridor without passing
  through another private room (an en-suite bath may open from the master bedroom).
- In a three-row plan the middle row is normally a corridor running across; a room in the
  middle row cuts the back row off unless the corridor still reaches every back-row room.
- A cell holds at most two rooms; a room spanning several columns fills them.
- Cells less than 35% inside are unusable.

"share" is a room's relative size within its cell group (1–70); bigger means more area.
"links" say which rooms connect: "open" for no wall (public rooms), "door" for a door.
"order" lists the rooms the solver should seat first (entry, living, corridor, bedrooms).

Give two plans that differ in a real way (for example: big living room vs. compact public
zone; bathrooms clustered vs. split), each with a short Traditional Chinese title (at most
8 characters) and a one-sentence Traditional Chinese idea. Room names are Traditional
Chinese and at most 6 characters.`;

const ROOM = {
  type: "object",
  additionalProperties: false,
  required: ["id", "type", "name", "row", "col", "share"],
  properties: {
    id: { type: "string", description: "short unique id, e.g. m1" },
    type: { type: "string", enum: TYPES },
    name: { type: "string" },
    row: { type: "string", enum: ["front", "middle", "back"] },
    col: { type: "string", enum: Object.keys(SPAN) },
    share: { type: "integer" },
  },
};

const PLAN = {
  type: "object",
  additionalProperties: false,
  required: ["title", "idea", "rooms", "links", "order"],
  properties: {
    title: { type: "string" },
    idea: { type: "string" },
    rooms: { type: "array", items: ROOM },
    links: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["a", "b", "kind"],
        properties: { a: { type: "string" }, b: { type: "string" }, kind: { type: "string", enum: ["door", "open"] } },
      },
    },
    order: { type: "array", items: { type: "string" } },
  },
};

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["plans"],
  properties: { plans: { type: "array", items: PLAN } },
};

/** What the model is told about this site: no coordinates, only the zone grid and the programme. */
export function promptPayload(site) {
  const p = site.program;
  return {
    outline: { areaM2: Math.round(site.areaM2), widthCm: Math.round(site.frame.W), depthCm: Math.round(site.frame.D) },
    rows: site.zones.rows,
    cells: site.zones.cells,
    program: {
      bedrooms: `${p.bedrooms} (one of them type "master")`,
      bathrooms: p.baths,
      kitchen: p.openKitchen ? "open to the dining room (link kind open)" : "closed (door to dining)",
      alsoNeeded: ["entry", "living", "dining", "kitchen", ...(site.zones.rows.length === 3 ? ["corridor"] : [])],
    },
    roomTypes: Object.fromEntries(TYPES.map((t) => [t, `${LABEL[t]}, at least ${MIN[t].m2} m² and ${MIN[t].width} cm clear width`])),
  };
}

/**
 * Ask Claude for zoning specs. Returns normalised specs (source "llm") that pass the programme
 * check; specs with the wrong room counts are dropped and listed in `rejected`.
 *
 * `client` can be injected (tests); by default the SDK resolves credentials itself
 * (ANTHROPIC_API_KEY, or a profile from `ant auth login`).
 */
export async function proposeSpecs(site, { client = new Anthropic(), effort = "medium", log = () => {} } = {}) {
  const request = {
    model: MODEL,
    max_tokens: 16000,
    // If the model declines, the API re-runs the request on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort, format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: `Plan this apartment.\n\n${JSON.stringify(promptPayload(site), null, 1)}` }],
  };
  const message = await client.beta.messages.stream(request).finalMessage();

  if (message.stop_reason === "refusal") throw new Error("Claude 拒絕了這個請求");
  if (message.stop_reason === "max_tokens") throw new Error("Claude 的回覆被截斷（max_tokens）");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Claude 的回覆不是有效的 JSON");
  }
  const specs = [];
  const rejected = [];
  (parsed.plans || []).slice(0, 4).forEach((raw, i) => {
    const spec = normalizeSpec({ ...raw, source: "llm" }, i);
    if (!spec) return rejected.push({ title: raw?.title, why: ["格式不對"] });
    const problems = specProblems(spec, site.program);
    if (problems.length) return rejected.push({ title: spec.title, why: problems });
    specs.push(spec);
  });
  if (rejected.length) log(`丟掉 ${rejected.length} 個方案：${rejected.map((r) => `${r.title || "?"}（${r.why.join("、")}）`).join("；")}`);
  return specs;
}
