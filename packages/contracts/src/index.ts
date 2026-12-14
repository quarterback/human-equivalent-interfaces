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

export * from "./client.js";
