import type { AdapterStatus } from "@accessiblemcp/contracts";

export interface ToolRecord {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

export interface AdapterObservation {
  status: AdapterStatus;
  type: "native" | "simulated";
  tools: ToolRecord[];
  /** Where the API was found, for provenance (decision 0001). */
  apiLocation: "document" | "navigator" | null;
  error?: string;
}

/** Serialized tool records from the live registry. Runs in page context. */
const collectToolsScript = async () => {
  const w = window as unknown as Record<string, unknown>;
  const doc = w["document"] as Record<string, unknown>;
  const nav = w["navigator"] as Record<string, unknown>;
  const pick = (o: unknown) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>) : undefined);
  const mc = pick(doc?.["modelContext"]) ?? pick(nav?.["modelContext"]);
  const location = pick(doc?.["modelContext"]) ? "document" : pick(nav?.["modelContext"]) ? "navigator" : null;
  if (!mc || typeof mc["getTools"] !== "function") {
    return { found: false as const, location: null };
  }
  // Chromium 160 returns a Promise from getTools(); await defensively.
  const raw = (await (mc["getTools"] as () => Promise<unknown[]> | unknown[])()) as unknown[];
  const tools = raw.map((t) => {
    const rec = pick(t) ?? {};
    return {
      name: String(rec["name"] ?? ""),
      description: String(rec["description"] ?? ""),
      inputSchema: (pick(rec["inputSchema"]) ?? {}) as Record<string, unknown>,
      ...(pick(rec["outputSchema"]) ? { outputSchema: pick(rec["outputSchema"]) as Record<string, unknown> } : {}),
    };
  });
  return { found: true as const, location, tools };
};

/** Execute by passing the CURRENT live tool object (spec §2.2). Runs in page context. */
const executeToolScript = async (spec: { name: string; args: unknown }) => {
  const name = spec.name;
  const args = spec.args;
  const w = window as unknown as Record<string, unknown>;
  const doc = w["document"] as Record<string, unknown>;
  const nav = w["navigator"] as Record<string, unknown>;
  const pick = (o: unknown) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>) : undefined);
  const mc = pick(doc?.["modelContext"]) ?? pick(nav?.["modelContext"]);
  if (!mc || typeof mc["getTools"] !== "function" || typeof mc["executeTool"] !== "function") {
    throw new Error("WebMCP API unavailable");
  }
  const tools = (await (mc["getTools"] as () => Promise<unknown[]> | unknown[])()) as unknown[];
  const tool = tools.find((t) => pick(t)?.["name"] === name);
  if (!tool) throw new Error(`tool not found: ${name}`);
  return (mc["executeTool"] as (t: unknown, a: unknown) => unknown)(tool, args);
};

/**
 * Minimal page-like surface so adapters stay testable without Playwright
 * (the runner passes a real Playwright Page, which satisfies this shape).
 */
export interface PageLike {
  evaluate<R = unknown>(fn: unknown, arg?: unknown): Promise<R>;
  url(): string;
}

export class NativeAdapter {
  readonly type = "native" as const;

  constructor(private page: PageLike) {}

  async collect(): Promise<AdapterObservation> {
    try {
      const res = await this.page.evaluate<{ found: boolean; location: "document" | "navigator" | null; tools?: ToolRecord[] }>(collectToolsScript);
      if (!res.found) return { status: "unsupported", tools: [], apiLocation: null, type: "native" };
      return { status: res.tools?.length ? "supported" : "supported_zero_tools", tools: res.tools ?? [], apiLocation: res.location, type: "native" };
    } catch (e) {
      return { status: "failed", tools: [], apiLocation: null, type: "native", error: String(e) };
    }
  }

  async call(name: string, args: unknown): Promise<unknown> {
    const raw = await this.page.evaluate<unknown>(executeToolScript, { name, args });
    // Chromium 160 returns tool results as JSON strings; parse defensively.
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  }
}

export const SIMULATED_MARKER = "__accessiblemcpBenchmark";
export const SIMULATED_REGISTRY = "__accessiblemcpSimulated";

const collectSimulatedScript = () => {
  const w = window as unknown as Record<string, unknown>;
  const marker = w["__accessiblemcpBenchmark"] as { name?: string; schemaVersion?: string } | undefined;
  const reg = w["__accessiblemcpSimulated"] as { getTools?: () => unknown[] } | undefined;
  if (!marker || marker.name !== "accessiblemcp-benchmark") return { markerOk: false as const };
  if (!reg || typeof reg.getTools !== "function") return { markerOk: true as const, tools: [] as unknown[] };
  return { markerOk: true as const, tools: reg.getTools() };
};

const executeSimulatedScript = (spec: { name: string; args: unknown }) => {
  const name = spec.name;
  const args = spec.args;
  const w = window as unknown as Record<string, unknown>;
  const reg = w["__accessiblemcpSimulated"] as { executeTool?: (n: string, a: unknown) => unknown } | undefined;
  if (!reg || typeof reg.executeTool !== "function") throw new Error("simulated registry unavailable");
  return reg.executeTool(name, args);
};

/**
 * Fixture-only simulated WebMCP (spec §2.4). Refuses to run without the
 * benchmark marker (decision 0002). Every trace it produces is labeled
 * Simulated WebMCP by the runner.
 */
export class SimulatedAdapter {
  readonly type = "simulated" as const;

  constructor(private page: PageLike) {}

  async collect(): Promise<AdapterObservation> {
    const res = await this.page.evaluate<{ markerOk: boolean; tools?: unknown[] }>(collectSimulatedScript as never);
    if (!res.markerOk) {
      return {
        status: "unsupported",
        tools: [],
        apiLocation: null,
        type: "simulated",
        error: "benchmark handshake marker missing; simulated adapter is limited to the bundled benchmark",
      };
    }
    const tools = (res.tools ?? []).map((t) => {
      const rec = t as Record<string, unknown>;
      return {
        name: String(rec["name"] ?? ""),
        description: String(rec["description"] ?? ""),
        inputSchema: (rec["inputSchema"] ?? {}) as Record<string, unknown>,
        ...(typeof rec["outputSchema"] === "object" && rec["outputSchema"] !== null
          ? { outputSchema: rec["outputSchema"] as Record<string, unknown> }
          : {}),
      };
    });
    return { status: tools.length ? "supported" : "supported_zero_tools", tools, apiLocation: null, type: "simulated" };
  }

  async call(name: string, args: unknown): Promise<unknown> {
    return this.page.evaluate<unknown>(executeSimulatedScript, { name, args });
  }
}
