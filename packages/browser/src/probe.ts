/**
 * Compatibility probe (spec §2.1): check each API location and method
 * individually. Never infer support from a version string.
 */
import type { AdapterStatus, ProbeResult } from "@accessiblemcp/contracts";

export interface ProbeContext {
  browserBuild: string;
  platform: string;
  launchFlags: string[];
}

/** Runs inside the page. Returns raw availability facts. */
export function probePageScript(): {
  secureContext: boolean;
  locations: { document: boolean; navigator: boolean };
  methods: { registerTool: boolean; getTools: boolean; executeTool: boolean };
  accessError: string | null;
} {
  const w = window as unknown as Record<string, unknown>;
  const doc = w["document"] as Record<string, unknown> | undefined;
  const nav = w["navigator"] as Record<string, unknown> | undefined;
  let accessError: string | null = null;
  let mc: Record<string, unknown> | undefined;
  try {
    mc = (doc?.["modelContext"] ?? nav?.["modelContext"]) as Record<string, unknown> | undefined;
  } catch (e) {
    accessError = e instanceof Error ? e.name : "SecurityError";
  }
  const fn = (o: Record<string, unknown> | undefined, k: string) => typeof o?.[k] === "function";
  return {
    secureContext: window.isSecureContext,
    locations: { document: typeof doc?.["modelContext"] === "object" && doc?.["modelContext"] !== null, navigator: typeof nav?.["modelContext"] === "object" && nav?.["modelContext"] !== null },
    methods: {
      registerTool: fn(mc, "registerTool"),
      getTools: fn(mc, "getTools"),
      executeTool: fn(mc, "executeTool"),
    },
    accessError,
  };
}

export function statusFromProbe(facts: {
  secureContext: boolean;
  methods: { getTools: boolean; executeTool: boolean };
  accessError: string | null;
  toolCount: number | null; // null when getTools could not be called
}): AdapterStatus {
  if (facts.accessError === "SecurityError") return "access_denied";
  if (!facts.methods.getTools || !facts.methods.executeTool) return "unsupported";
  if (facts.toolCount === null) return "failed";
  return "supported_zero_tools"; // count carried separately by the adapter
}
