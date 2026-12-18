import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadSite } from "../src/site.js";
import { heuristicSpec } from "../src/spec.js";
import { proposeSpecs, promptPayload, SCHEMA, MODEL } from "../src/llm.js";
import { solve } from "../src/solver.js";

const site = loadSite(JSON.parse(fs.readFileSync(new URL("../examples/apt-shallow.json", import.meta.url))));

/** A stand-in for the SDK client that returns a canned message and records the request. */
function fakeClient(message) {
  const calls = [];
  return {
    calls,
    beta: { messages: { stream: (req) => { calls.push(req); return { finalMessage: async () => message }; } } },
  };
}
const reply = (plans, extra = {}) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ plans }) }], ...extra });

test("payload carries zones and programme but no coordinates", () => {
  const p = JSON.stringify(promptPayload(site));
  assert.ok(!p.includes("shell") && !p.includes('"x"'));
  assert.ok(p.includes("insidePct"));
});

test("request uses structured output, explicit effort and refusal fallbacks", async () => {
  const good = heuristicSpec(site, "balanced");
  const client = fakeClient(reply([good]));
  const specs = await proposeSpecs(site, { client });
  const req = client.calls[0];
  assert.equal(req.model, MODEL);
  assert.equal(req.output_config.format.type, "json_schema");
  assert.equal(req.output_config.format.schema, SCHEMA);
  assert.equal(req.output_config.effort, "medium");
  assert.equal(req.fallbacks, "default");
  assert.equal(specs.length, 1);
  assert.equal(specs[0].source, "llm");
  assert.equal(solve(site, specs[0]).ok, true);
});

test("plans with the wrong room count are dropped and logged", async () => {
  const good = heuristicSpec(site, "balanced");
  const bad = { ...good, title: "少一房", rooms: good.rooms.filter((r) => r.type !== "bedroom") };
  const logs = [];
  const specs = await proposeSpecs(site, { client: fakeClient(reply([bad, good])), log: (m) => logs.push(m) });
  assert.equal(specs.length, 1);
  assert.match(logs[0], /少一房/);
});

test("refusal and truncation surface as errors", async () => {
  await assert.rejects(proposeSpecs(site, { client: fakeClient({ stop_reason: "refusal", content: [] }) }), /拒絕/);
  await assert.rejects(proposeSpecs(site, { client: fakeClient({ stop_reason: "max_tokens", content: [] }) }), /截斷/);
});
