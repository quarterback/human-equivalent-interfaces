import { createHash } from "node:crypto";

export * from "./types.js";
export * from "./schemas.js";
export { makeValidator } from "./schemas.js";

/** Canonical JSON (sorted keys) then SHA-256 — stable mapping identity (spec §5). */
export function digestMapping(doc: unknown): string {
  return createHash("sha256").update(canonicalize(doc)).digest("hex");
}

export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(",")}}`;
}

/** Mapping import limits (spec §8). */
export const IMPORT_LIMITS = {
  maxBytes: 1 * 1024 * 1024,
  maxTools: 100,
  maxStepsPerBranch: 100,
  maxNestingDepth: 20,
} as const;

export function checkImportLimits(text: string): string[] {
  const problems: string[] = [];
  if (text.length > IMPORT_LIMITS.maxBytes) problems.push(`mapping exceeds ${IMPORT_LIMITS.maxBytes} bytes`);
  let depth = 0;
  let maxDepth = 0;
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") {
      depth += 1;
      maxDepth = Math.max(maxDepth, depth);
    } else if (ch === "}" || ch === "]") depth -= 1;
  }
  if (maxDepth > IMPORT_LIMITS.maxNestingDepth) {
    problems.push(`JSON nesting depth ${maxDepth} exceeds ${IMPORT_LIMITS.maxNestingDepth}`);
  }
  return problems;
}
