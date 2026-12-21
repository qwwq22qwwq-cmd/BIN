// Turn a sentence ("our walkways are always at least 90") into a rule the engine can run.
// Claude only writes the rule; the engine validates it and does every measurement itself.

import Anthropic from "@anthropic-ai/sdk";
import { TEMPLATES } from "./templates.js";
import { SEVERITIES, validateRule, BUILTIN_RULES } from "./rules.js";
import { SYM_LABEL, POINT_LABEL, ROOM_LABEL } from "./plan.js";

export const MODEL = "claude-opus-5-5";

const SELECTOR = {
  type: "object",
  additionalProperties: false,
  properties: {
    types: { type: "array", items: { type: "string", enum: ["item", "point", "door", "beam"] } },
    syms: { type: "array", items: { type: "string", enum: Object.keys(SYM_LABEL) } },
    kinds: { type: "array", items: { type: "string", enum: Object.keys(POINT_LABEL) } },
    doorTypes: { type: "array", items: { type: "string", enum: ["swing", "slide", "open"] } },
    roomTypes: { type: "array", items: { type: "string", enum: Object.keys(ROOM_LABEL) } },
    notRoomTypes: { type: "array", items: { type: "string", enum: Object.keys(ROOM_LABEL) } },
  },
};

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ok", "reason", "rule"],
  properties: {
    ok: { type: "boolean", description: "false when no template can express the request" },
    reason: { type: "string", description: "one short Traditional Chinese sentence: what the rule checks, or why it cannot be expressed" },
    rule: {
      type: "object",
      additionalProperties: false,
      required: ["id", "template", "severity", "title", "advice", "params"],
      properties: {
        id: { type: "string" },
        template: { type: "string", enum: Object.keys(TEMPLATES) },
        severity: { type: "string", enum: SEVERITIES },
        title: { type: "string" },
        advice: { type: "string" },
        params: {
          type: "object",
          additionalProperties: false,
          properties: {
            target: SELECTOR, a: SELECTOR, b: SELECTOR, count: SELECTOR,
            sides: { type: "array", items: { type: "string", enum: ["front", "back", "left", "right"] } },
            mode: { type: "string", enum: ["all", "any"] },
            prop: { type: "string", enum: ["width", "depth"] },
            min: { type: "number" }, max: { type: "number" }, perM2: { type: "number" },
            radius: { type: "number" }, below: { type: "number" }, tol: { type: "number" }, search: { type: "number" },
            sameRoom: { type: "boolean" },
            ignore: { type: "array", items: { type: "string", enum: Object.keys(SYM_LABEL) } },
            roomTypes: { type: "array", items: { type: "string", enum: Object.keys(ROOM_LABEL) } },
            options: { type: "array", items: { type: "number" } },
            items: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["syms", "needs"],
                properties: {
                  syms: { type: "array", items: { type: "string", enum: Object.keys(SYM_LABEL) } },
                  needs: { type: "array", items: { type: "string", enum: Object.keys(POINT_LABEL) } },
                  radius: { type: "number" },
                  note: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  },
};

function systemPrompt() {
  const templates = Object.entries(TEMPLATES)
    .map(([k, t]) => `- ${k}（${t.label}）：${t.doc}\n  參數：${Object.entries(t.params).map(([n, s]) => `${n}${s.endsWith("?") ? "（選填）" : ""}: ${s.replace("?", "")}`).join("、")}`)
    .join("\n");
  const examples = BUILTIN_RULES.filter((r) => ["bed-side", "stove-sink", "room-outlets"].includes(r.id))
    .map((r) => JSON.stringify(r))
    .join("\n");
  return `You write rules for a floor-plan health checker used by Taiwanese interior designers.
The user describes one rule in everyday language; express it with exactly one of these check
templates and fill in its parameters. Lengths are centimetres, areas square metres.

Templates:
${templates}

A selector picks objects: types (item, point, door, beam; default item), syms (furniture kinds),
kinds (point kinds such as power or light), doorTypes, roomTypes / notRoomTypes (the room the
object is in; a door counts for the rooms on both sides).
Furniture kinds: ${Object.entries(SYM_LABEL).map(([k, v]) => `${k}=${v}`).join(", ")}.
Point kinds: ${Object.entries(POINT_LABEL).map(([k, v]) => `${k}=${v}`).join(", ")}.
Room kinds: ${Object.entries(ROOM_LABEL).map(([k, v]) => `${k}=${v}`).join(", ")}.

Severity: error for things that block use or construction, warn for comfort problems, info for
suggestions. Title is a short Traditional Chinese phrase (at most 12 characters); advice is one or
two Traditional Chinese sentences that give the everyday reason. The id is lowercase words joined
by hyphens. Only fill in the parameters the chosen template uses.
If no template can express the request, set ok to false, explain why in reason, and still return a
placeholder rule.

Examples of existing rules:
${examples}`;
}

/**
 * Ask Claude for one rule. Returns { ok, reason, rule, problems } where problems lists what the
 * engine's validator rejected (empty when the rule can run).
 * `client` can be injected for tests; by default the SDK finds credentials itself.
 */
export async function authorRule(text, { client = new Anthropic(), effort = "medium" } = {}) {
  const message = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      // If the model declines, the API re-runs the request on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: { type: "json_schema", schema: SCHEMA } },
      system: systemPrompt(),
      messages: [{ role: "user", content: text }],
    })
    .finalMessage();
  if (message.stop_reason === "refusal") throw new Error("Claude 拒絕了這個請求");
  if (message.stop_reason === "max_tokens") throw new Error("Claude 的回覆被截斷（max_tokens）");
  const raw = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let out;
  try {
    out = JSON.parse(raw);
  } catch {
    throw new Error("Claude 的回覆不是有效的 JSON");
  }
  if (!out.ok) return { ok: false, reason: out.reason, rule: null, problems: [] };
  const rule = { ...out.rule, params: prune(out.rule.params, TEMPLATES[out.rule.template]?.params || {}) };
  const problems = validateRule(rule);
  return { ok: problems.length === 0, reason: out.reason, rule, problems };
}

/** Keep only the parameters the template knows about (the schema allows all of them). */
function prune(params = {}, spec) {
  return Object.fromEntries(Object.entries(params).filter(([k]) => k in spec));
}
