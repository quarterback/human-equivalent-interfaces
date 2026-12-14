import {
  checkImportLimits,
  crossCheckMapping,
  type Mapping,
  type Locator,
  type Step,
} from "@accessiblemcp/contracts";
import type { ToolRecord } from "@accessiblemcp/browser";
import check from "mapping-validator";

export const rules = [
  ["Find an action", "visibleGuidance"],
  ["Keyboard access", "keyboardReachability"],
  ["Instructions before entry", "visibleGuidance"],
  ["File restrictions", "advanceDisclosure"],
  ["Review and cancellation", "precommitState"],
  ["Status updates", "programmaticStatus"],
  ["Error recovery", "errorExposure"],
  ["Authorization", "authorization"],
] as const;

export function parseMapping(text: string): Mapping {
  const limits = checkImportLimits(text);
  if (limits.length || new TextEncoder().encode(text).length > 1048576)
    throw Error(limits[0] || "Mapping exceeds 1 MiB.");
  const doc: unknown = JSON.parse(text, (key, value) => {
    if (["__proto__", "constructor", "prototype", "$ref"].includes(key))
      throw Error("Unsupported mapping field: " + key);
    return value;
  });
  if (!check(doc))
    throw Error(
      check.errors
        ?.slice(0, 3)
        .map((e) => e.instancePath + " " + e.message)
        .join(". "),
    );
  const issue = crossCheckMapping(doc)[0];
  if (issue) throw Error(issue.pointer + " " + issue.message + ". " + issue.correction);
  if (doc.origin && (!/^https?:\/\//.test(doc.origin) || new URL(doc.origin).origin !== doc.origin))
    throw Error("/origin must be a plain HTTP or HTTPS origin.");
  if (/^[a-z]+:|^[/\\]{2}|[?#]/i.test(doc.path))
    throw Error("/path must be a relative path without query or fragment.");
  for (const [i, s] of doc.human.steps.entries()) {
    if (s.target && !Object.hasOwn(doc.human.targets, s.target))
      throw Error("/human/steps/" + i + " needs a defined target.");
    if (s.tool && !doc.agent.tools.some((t) => t.alias === s.tool))
      throw Error("/human/steps/" + i + " needs a tool alias.");
  }
  return doc;
}

// Retain only the fields needed for the comparison. Never copy defaults or examples.
export function cleanTools(raw: unknown): ToolRecord[] {
  if (!Array.isArray(raw) || raw.length > 100) throw Error("Expected up to 100 tool records.");
  const clean = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");
  return raw.map((t) => {
    if (!t || typeof t.name !== "string" || !t.name || t.name.length > 200) throw Error("Invalid tool name.");
    const schema = t.inputSchema;
    const props = Object.entries(schema?.properties ?? {})
      .slice(0, 100)
      .map(([k, v]) => {
        const entries = Object.entries(v ?? {}).filter(
          ([key, val]) =>
            ["description", "type", "minimum", "maximum", "maxLength", "minLength", "format"].includes(key) &&
            ["number", "string"].includes(typeof val),
        );
        return [
          k,
          Object.fromEntries(entries.map(([key, val]) => [key, typeof val === "number" ? val : clean(val)])),
        ];
      });
    const required = Array.isArray(schema?.required) ? schema.required.slice(0, 100).map(clean) : [];
    return {
      name: t.name,
      description: clean(t.description),
      inputSchema: { properties: Object.fromEntries(props), required },
    };
  });
}

export function blank(origin: string, tool: string): Mapping {
  return {
    schemaVersion: "1.0.0",
    origin,
    path: "./",
    locale: "en-US",
    role: "applicant",
    id: "task." + crypto.randomUUID().slice(0, 8),
    title: "",
    ready: { css: "body" },
    agent: { tools: [{ alias: "primary", name: tool }] },
    human: {
      targets: { control: { css: "" }, group: { css: "" } },
      steps: [{ op: "observe", checkpoint: "before-entry" }],
    },
    checks: [
      {
        id: "instructions",
        rule: "R03",
        checkpoint: "before-entry",
        humanSource: {
          target: "control",
          scope: "group",
          channels: ["visibleGuidance", "accessibleDescription"],
        },
        agentSource: { tool: "primary", pointer: "/inputSchema" },
        fact: { id: "instruction", acceptedPhrases: [] },
      },
    ],
  };
}
export function locator(text: string): Locator {
  return text.trim().startsWith("{") ? JSON.parse(text) : { css: text.trim() };
}
export function step(op: Step["op"], ref: string, arg: string, branch: string): Step {
  const s: Step = { op };
  if (branch) s.branch = branch;
  if (["click", "focus", "waitFor", "attach", "select", "fill"].includes(op)) s.target = ref;
  if (op === "call") s.tool = ref;
  if (["call", "fill", "select", "attach"].includes(op)) s.inputRef = arg;
  if (op === "observe") s.checkpoint = arg;
  if (op === "press") s.key = arg as NonNullable<Step["key"]>;
  if (op === "waitFor") s.state = arg as NonNullable<Step["state"]>;
  return s;
}
