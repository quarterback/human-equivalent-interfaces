import type { ErrorObject } from "ajv";
import { CHANNELS, PRESS_KEYS, RULE_IDS, SCHEMA_VERSION, STEPS_OPS } from "./types.js";

type Ajv2020Ctor = new (opts?: Record<string, unknown>) => {
  compile(schema: unknown): { (data: unknown): boolean; errors?: ErrorObject[] | null };
};

// Loaded lazily so bundled distributions (single-executable builds) can inline
// the dependency; ESM dynamic import handles the CJS module without interop.
let cached: Ajv2020Ctor | null = null;
async function loadAjv(): Promise<Ajv2020Ctor> {
  if (!cached) {
    const mod = (await import("ajv/dist/2020.js")) as unknown as { default?: Ajv2020Ctor };
    cached = (mod.default ?? mod) as Ajv2020Ctor;
  }
  return cached;
}

const locatorSchema = {
  type: "object",
  oneOf: [
    { required: ["css"], properties: { css: { type: "string", minLength: 1 } }, additionalProperties: false },
    {
      required: ["role", "name"],
      properties: { role: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 } },
      additionalProperties: false,
    },
    { required: ["testId"], properties: { testId: { type: "string", minLength: 1 } }, additionalProperties: false },
  ],
} as const;

const stepSchema = {
  type: "object",
  required: ["op"],
  properties: {
    op: { enum: [...STEPS_OPS] },
    checkpoint: { type: "string", minLength: 1 },
    target: { type: "string", minLength: 1 },
    key: { enum: [...PRESS_KEYS] },
    inputRef: { type: "string", minLength: 1 },
    state: { enum: ["visible", "hidden", "enabled", "attached"] },
    tool: { type: "string", minLength: 1 },
    saveAs: { type: "string", minLength: 1 },
    branch: { type: "string", minLength: 1 },
  },
  allOf: [
    {
      if: { properties: { op: { const: "observe" } }, required: ["op"] },
      then: { required: ["checkpoint"], properties: { checkpoint: true } },
    },
    {
      if: { properties: { op: { enum: ["focus", "click", "fill", "select", "attach", "waitFor"] } }, required: ["op"] },
      then: { required: ["target"], properties: { target: true } },
    },
    {
      if: { properties: { op: { const: "press" } }, required: ["op"] },
      then: { required: ["key"], properties: { key: true } },
    },
    {
      if: { properties: { op: { enum: ["fill", "select", "attach"] } }, required: ["op"] },
      then: { required: ["inputRef"], properties: { inputRef: true } },
    },
    {
      if: { properties: { op: { const: "waitFor" } }, required: ["op"] },
      then: { required: ["state"], properties: { state: true } },
    },
    {
      if: { properties: { op: { const: "call" } }, required: ["op"] },
      then: { required: ["tool", "inputRef"], properties: { tool: true, inputRef: true } },
    },
  ],
  additionalProperties: false,
} as const;

export const mappingSchema = {
  $id: "https://accessiblemcp.dev/schemas/mapping-1.json",
  title: "AccessibleMCP mapping v1",
  type: "object",
  required: ["schemaVersion", "id", "title", "locale", "role", "path", "ready", "agent", "human", "checks"],
  properties: {
    schemaVersion: { type: "string", pattern: "^1\\." },
    id: { type: "string", minLength: 1, maxLength: 200 },
    title: { type: "string", minLength: 1 },
    locale: { type: "string", minLength: 1 },
    role: { type: "string", minLength: 1 },
    path: { type: "string", minLength: 1 },
    origin: { type: "string", format: "uri" },
    ready: locatorSchema,
    agent: {
      type: "object",
      required: ["tools"],
      properties: {
        tools: {
          type: "array",
          maxItems: 100,
          items: {
            type: "object",
            required: ["name", "alias"],
            properties: { name: { type: "string", minLength: 1 }, alias: { type: "string", minLength: 1 } },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    human: {
      type: "object",
      required: ["targets", "steps"],
      properties: {
        targets: { type: "object", additionalProperties: locatorSchema, maxProperties: 100 },
        steps: { type: "array", items: stepSchema, maxItems: 100 },
      },
      additionalProperties: false,
    },
    checks: {
      type: "array",
      minItems: 1,
      maxItems: 100,
      items: {
        type: "object",
        required: ["id", "rule", "checkpoint", "agentSource", "humanSource"],
        properties: {
          id: { type: "string", minLength: 1 },
          rule: { enum: [...RULE_IDS] },
          checkpoint: { type: "string", minLength: 1 },
          applicability: {
            type: "object",
            required: ["roles"],
            properties: { roles: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 } },
            additionalProperties: false,
          },
          agentSource: {
            type: "object",
            required: ["tool", "pointer"],
            properties: { tool: { type: "string", minLength: 1 }, pointer: { type: "string", pattern: "^/" } },
            additionalProperties: false,
          },
          humanSource: {
            type: "object",
            required: ["target", "channels"],
            properties: {
              target: { type: "string", minLength: 1 },
              scope: { type: "string", minLength: 1 },
              channels: { type: "array", items: { enum: [...CHANNELS] }, minItems: 1 },
            },
            additionalProperties: false,
          },
          fact: {
            type: "object",
            required: ["id"],
            properties: {
              id: { type: "string", minLength: 1 },
              acceptedPhrases: { type: "array", items: { type: "string", minLength: 1 } },
              structured: { type: "object", additionalProperties: true },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

export const exceptionSchema = {
  $id: "https://accessiblemcp.dev/schemas/exception-1.json",
  title: "AccessibleMCP reviewed exception v1",
  type: "object",
  required: ["key", "rawResult", "scope", "reason", "reviewer", "reviewedDate", "expiryDate"],
  properties: {
    key: { type: "string", minLength: 1 },
    rawResult: {
      enum: ["equivalent", "agent_advantage", "human_advantage", "needs_review", "insufficient_evidence"],
    },
    scope: { type: "string", minLength: 1 },
    reason: { type: "string", minLength: 1 },
    reviewer: { type: "string", minLength: 1 },
    reviewedDate: { type: "string", format: "date-time" },
    expiryDate: { type: "string", format: "date" },
  },
  additionalProperties: false,
};

export interface ValidationIssue {
  pointer: string;
  message: string;
  correction: string;
}

export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  issues: ValidationIssue[];
}

function toIssue(e: ErrorObject): ValidationIssue {
  return {
    pointer: e.instancePath || "/",
    message: e.message ?? "unknown validation error",
    correction: hintFor(e),
  };
}

function hintFor(e: ErrorObject): string {
  const params = e.params as Record<string, unknown>;
  if (e.keyword === "required") return `add property "${String(params.missingProperty)}"`;
  if (e.keyword === "enum") return `use one of: ${JSON.stringify(params.allowedValues)}`;
  if (e.keyword === "oneOf" || e.keyword === "anyOf") return "match exactly one locator strategy (css, role+name, or testId)";
  if (e.keyword === "pattern") return `value must match pattern ${String(params.pattern)}`;
  if (e.keyword === "format") return `value must be a valid ${String(params.format)}`;
  if (e.keyword === "maxItems" || e.keyword === "maxProperties") return `exceeds documented limit (${JSON.stringify(params)})`;
  return "see JSON Schema draft 2020-12 validation rules for this keyword";
}

export async function makeValidator() {
  const Ajv2020 = await loadAjv();
  const ajv = new Ajv2020({ allErrors: true, strict: true, formats: { uri: true, date: true, "date-time": true } });
  const validateMappingRaw: { (data: unknown): boolean; errors?: ErrorObject[] | null } = ajv.compile(mappingSchema as never);
  const validateExceptionRaw: { (data: unknown): boolean; errors?: ErrorObject[] | null } = ajv.compile(exceptionSchema as never);

  function crossCheckMapping(doc: unknown): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const m = doc as {
      schemaVersion?: string;
      agent?: { tools?: { name: string; alias: string }[] };
      human?: {
        targets?: Record<string, unknown>;
        steps?: { op?: string; target?: string; tool?: string; inputRef?: string; branch?: string; checkpoint?: string }[];
      };
      checks?: {
        id: string;
        checkpoint?: string;
        agentSource?: { tool?: string };
        humanSource?: { target?: string; scope?: string };
      }[];
    };
    if (!m || typeof m !== "object") return issues;
    if (m.schemaVersion && !m.schemaVersion.startsWith("1.")) {
      issues.push({
        pointer: "/schemaVersion",
        message: `unsupported major version "${m.schemaVersion}"`,
        correction: `migrate to schemaVersion 1.x (current ${SCHEMA_VERSION})`,
      });
    }
    const aliases = new Set<string>();
    for (const t of m.agent?.tools ?? []) {
      if (aliases.has(t.alias)) {
        issues.push({ pointer: "/agent/tools", message: `duplicate alias "${t.alias}"`, correction: "give each tool a unique alias" });
      }
      aliases.add(t.alias);
    }
    const targetNames = new Set(Object.keys(m.human?.targets ?? {}));
    const steps = m.human?.steps ?? [];
    const checkpoints = new Set<string>();
    for (const s of steps) if (s.checkpoint) checkpoints.add(s.checkpoint);
    for (const c of m.checks ?? []) {
      if (c.agentSource?.tool && !aliases.has(c.agentSource.tool)) {
        issues.push({
          pointer: `/checks/${c.id}/agentSource/tool`,
          message: `unknown tool alias "${c.agentSource.tool}"`,
          correction: `define it under agent.tools (known aliases: ${[...aliases].join(", ") || "none"})`,
        });
      }
      if (c.humanSource?.target && !targetNames.has(c.humanSource.target)) {
        issues.push({
          pointer: `/checks/${c.id}/humanSource/target`,
          message: `unknown human target "${c.humanSource.target}"`,
          correction: `define it under human.targets (known targets: ${[...targetNames].join(", ") || "none"})`,
        });
      }
      if (c.humanSource?.scope && !targetNames.has(c.humanSource.scope)) {
        issues.push({
          pointer: `/checks/${c.id}/humanSource/scope`,
          message: `unknown scope target "${c.humanSource.scope}"`,
          correction: `define it under human.targets`,
        });
      }
      if (c.checkpoint && checkpoints.size > 0 && !checkpoints.has(c.checkpoint)) {
        issues.push({
          pointer: `/checks/${c.id}/checkpoint`,
          message: `checkpoint "${c.checkpoint}" is not produced by any step`,
          correction: `add a step with op "observe" and checkpoint "${c.checkpoint}", or fix the check`,
        });
      }
    }
    const checkIds = new Set<string>();
    for (const c of m.checks ?? []) {
      if (checkIds.has(c.id)) issues.push({ pointer: `/checks/${c.id}`, message: `duplicate check id "${c.id}"`, correction: "check ids must be unique" });
      checkIds.add(c.id);
    }
    return issues;
  }

  return {
    validateMapping(doc: unknown): ValidationResult<never> {
      const ok = validateMappingRaw(doc);
      const issues = [...(validateMappingRaw.errors ?? []).map(toIssue), ...crossCheckMapping(doc)];
      return { valid: ok && issues.length === 0, issues };
    },
    validateException(doc: unknown): ValidationResult<never> {
      const ok = validateExceptionRaw(doc);
      const issues = (validateExceptionRaw.errors ?? []).map(toIssue);
      return { valid: ok, issues };
    },
  };
}
