import { test } from "node:test";
import assert from "node:assert/strict";
import { authorRule, SCHEMA, MODEL } from "../src/author.js";

function fakeClient(payload, extra = {}) {
  const calls = [];
  const message = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(payload) }], ...extra };
  return { calls, beta: { messages: { stream: (req) => { calls.push(req); return { finalMessage: async () => message }; } } } };
}

test("a valid rule comes back usable; unused params are dropped", async () => {
  const client = fakeClient({
    ok: true,
    reason: "檢查走道淨寬 90",
    rule: { id: "walkway-90", template: "reach", severity: "warn", title: "走道不到 90", advice: "公司標準。", params: { min: 90, sides: ["front"] } },
  });
  const res = await authorRule("我們的走道一律 90 公分", { client });
  assert.equal(res.ok, true);
  assert.deepEqual(res.rule.params, { min: 90 });
  const req = client.calls[0];
  assert.equal(req.model, MODEL);
  assert.equal(req.output_config.format.schema, SCHEMA);
  assert.equal(req.output_config.effort, "medium");
  assert.equal(req.fallbacks, "default");
  assert.match(req.system, /clearance/);
});

test("a rule the validator rejects is returned with its problems", async () => {
  const client = fakeClient({ ok: true, reason: "x", rule: { id: "x", template: "clearance", severity: "warn", title: "x", advice: "", params: { min: 60 } } });
  const res = await authorRule("床前要 60", { client });
  assert.equal(res.ok, false);
  assert.ok(res.problems.some((p) => /target/.test(p)));
});

test("requests no template can express are passed through", async () => {
  const res = await authorRule("客廳要有好風水", { client: fakeClient({ ok: false, reason: "風水沒有可量測的條件", rule: { id: "x", template: "reach", severity: "info", title: "", advice: "", params: {} } }) });
  assert.equal(res.ok, false);
  assert.equal(res.rule, null);
  assert.match(res.reason, /風水/);
});

test("refusals surface as errors", async () => {
  await assert.rejects(authorRule("x", { client: fakeClient({}, { stop_reason: "refusal", content: [] }) }), /拒絕/);
});
