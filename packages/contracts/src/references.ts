import type { ValidationIssue } from "./schemas.js";
import { SCHEMA_VERSION } from "./types.js";

export function crossCheckMapping(doc: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const m = doc as {
    schemaVersion?: string;
    agent?: { tools?: { name: string; alias: string }[] };
    human?: {
      targets?: Record<string, unknown>;
      steps?: {
        op?: string;
        target?: string;
        tool?: string;
        inputRef?: string;
        branch?: string;
        checkpoint?: string;
      }[];
    };
    checks?: {
      id: string;
      checkpoint?: string;
      agentSource?: { tool?: string };
      humanSource?: { target?: string; scope?: string };
    }[];
  };
  if (!m || typeof m !== "object") return issues;
  if (typeof m.schemaVersion === "string" && !m.schemaVersion.startsWith("1.")) {
    issues.push({
      pointer: "/schemaVersion",
      message: `unsupported major version "${m.schemaVersion}"`,
      correction: `migrate to schemaVersion 1.x (current ${SCHEMA_VERSION})`,
    });
  }
  if (
    !Array.isArray(m.agent?.tools) ||
    !Array.isArray(m.human?.steps) ||
    !Array.isArray(m.checks) ||
    [...m.agent.tools, ...m.human.steps, ...m.checks].some((item) => !item || typeof item !== "object")
  )
    return issues;
  const aliases = new Set<string>();
  for (const t of m.agent?.tools ?? []) {
    if (aliases.has(t.alias)) {
      issues.push({
        pointer: "/agent/tools",
        message: `duplicate alias "${t.alias}"`,
        correction: "give each tool a unique alias",
      });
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
    if (checkIds.has(c.id))
      issues.push({
        pointer: `/checks/${c.id}`,
        message: `duplicate check id "${c.id}"`,
        correction: "check ids must be unique",
      });
    checkIds.add(c.id);
  }
  return issues;
}
