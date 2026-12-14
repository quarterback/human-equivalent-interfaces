import type { Check, Evidence, SideObservation } from "@accessiblemcp/contracts";
import { matchesAcceptedPhrase } from "@accessiblemcp/engine";
import type { AdapterObservation, PageLike } from "./adapters.js";
import { jsonPointerGet, queryDomScript } from "./dom.js";

export interface ObservationResult {
  agent: SideObservation;
  human: SideObservation;
  evidence: Evidence[];
}

let evidenceCounter = 0;
function nextId(prefix: string): string {
  evidenceCounter += 1;
  return `${prefix}${evidenceCounter}`;
}

const EXCERPT_LIMIT = 300;

function excerpt(s: string): string {
  return s.length > EXCERPT_LIMIT ? `${s.slice(0, EXCERPT_LIMIT)}…` : s;
}

/**
 * Observe one R03-style check (instructions before entry, phrase- or
 * fact-based). Produces evidence states only — the engine owns verdicts.
 *
 * - Agent present: the text at the schema pointer matches a reviewed phrase.
 * - Human visibleGuidance present: an accepted phrase appears in visible text
 *   of the declared scope.
 * - Human accessibleDescription present: the target's computed description
 *   matches. A hidden description alone never satisfies visibleGuidance.
 */
export async function observeR03(
  page: PageLike,
  adapter: AdapterObservation,
  check: Check,
  targets: Record<string, import("@accessiblemcp/contracts").Locator>,
  toolRefs: import("@accessiblemcp/contracts").ToolRef[],
  checkpoint: string,
): Promise<ObservationResult> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];

  // --- Agent side ---
  let agent: SideObservation;
  // Resolve named aliases before use (spec §5): a check references the alias,
  // the registry enumerates real tool names.
  const ref = toolRefs.find((t) => t.alias === check.agentSource.tool);
  const toolName = ref?.name ?? check.agentSource.tool;
  const tool = adapter.tools.find((t) => t.name === toolName);
  if (adapter.status !== "supported" && adapter.status !== "supported_zero_tools") {
    agent = { state: "unknown", evidence: [] };
    diagnostics.push(`adapter status ${adapter.status}`);
  } else if (!tool) {
    agent = { state: "unknown", evidence: [] };
    diagnostics.push(`tool not enumerated: ${toolName}`);
  } else {
    const value = jsonPointerGet(tool, check.agentSource.pointer);
    const text = typeof value === "string" ? value : undefined;
    // An empty description is plain absence (no guidance attempt), not wording.
    const hasText = text !== undefined && text.trim() !== "";
    const matched = hasText && check.fact?.acceptedPhrases ? matchesAcceptedPhrase(text!, check.fact.acceptedPhrases) : false;
    if (text !== undefined && matched) {
      const id = nextId("a");
      evidence.push({
        id,
        source: "agent",
        channel: "visibleGuidance",
        checkpoint,
        schemaPointer: check.agentSource.pointer,
        method: `${adapter.type}:tool-schema`,
        excerpt: excerpt(text),
        redacted: false,
      });
      agent = { state: "present", evidence: [id], wording: "recognized" };
    } else if (hasText) {
      const id = nextId("a");
      evidence.push({
        id,
        source: "agent",
        channel: "visibleGuidance",
        checkpoint,
        schemaPointer: check.agentSource.pointer,
        method: `${adapter.type}:tool-schema`,
        excerpt: excerpt(text!),
        redacted: false,
      });
      // The schema description is an intentional guidance attempt: text that
      // is not on the reviewed list is ambiguous, not absent.
      agent = { state: "absent", evidence: [id], wording: "unlisted" };
    } else if (text !== undefined) {
      // Empty description: plain absence, no wording flag.
      const id = nextId("a");
      evidence.push({
        id,
        source: "agent",
        channel: "visibleGuidance",
        checkpoint,
        schemaPointer: check.agentSource.pointer,
        method: `${adapter.type}:tool-schema`,
        excerpt: "(empty)",
        redacted: false,
      });
      agent = { state: "absent", evidence: [id] };
    } else {
      agent = { state: "unknown", evidence: [] };
      diagnostics.push(`pointer ${check.agentSource.pointer} missing on tool ${toolName}`);
    }
  }

  // --- Human side ---
  const targetLocator = targets[check.humanSource.target];
  const scopeLocator = check.humanSource.scope ? targets[check.humanSource.scope] : undefined;
  let human: SideObservation;
  if (!targetLocator) {
    human = { state: "unknown", evidence: [] };
    diagnostics.push(`target ${check.humanSource.target} not defined in mapping`);
  } else {
    const dom = await page.evaluate<{
      found: boolean;
      multiple: boolean;
      visibleGuidance: string[];
      accessibleName: string;
      accessibleDescription: string;
    }>(queryDomScript, {
      locator: targetLocator,
      ...(scopeLocator ? { scopeLocator } : {}),
    });
    if (!dom.found) {
      human = { state: "unknown", evidence: [] };
      diagnostics.push(`stale locator: target "${check.humanSource.target}" matched 0 elements`);
    } else if (dom.multiple) {
      human = { state: "unknown", evidence: [] };
      diagnostics.push(`ambiguous locator: target "${check.humanSource.target}" matched multiple elements (review)`);
    } else {
      const ids: string[] = [];
      const phrases = check.fact?.acceptedPhrases ?? [];
      const channelStates: boolean[] = [];
      let descWording: "unlisted" | undefined;
      if (check.humanSource.channels.includes("visibleGuidance")) {
        const hit = dom.visibleGuidance.find((t) => phrases.some((p) => matchesAcceptedPhrase(t, [p]) || normalizeContains(t, p)));
        const id = nextId("h");
        evidence.push({
          id,
          source: "human",
          channel: "visibleGuidance",
          checkpoint,
          locator: check.humanSource.target,
          method: "dom:visible-text-in-scope",
          excerpt: excerpt(hit ?? (dom.visibleGuidance[0] ?? "")),
          redacted: false,
        });
        ids.push(id);
        channelStates.push(hit !== undefined);
      }
      if (check.humanSource.channels.includes("accessibleDescription")) {
        const matched = dom.accessibleDescription !== "" && phrases.some((p) => matchesAcceptedPhrase(dom.accessibleDescription, [p]));
        const id = nextId("h");
        evidence.push({
          id,
          source: "human",
          channel: "accessibleDescription",
          checkpoint,
          locator: check.humanSource.target,
          method: "dom:computed-description",
          excerpt: excerpt(dom.accessibleDescription || "(none)"),
          redacted: false,
        });
        ids.push(id);
        // A non-empty computed description is an intentional guidance attempt.
        channelStates.push(matched);
        if (dom.accessibleDescription !== "" && !matched) descWording = "unlisted";
      }
      human = { state: channelStates.length > 0 && channelStates.every(Boolean) ? "present" : "absent", evidence: ids, ...(descWording ? { wording: descWording } : {}) };
    }
  }

  const result: ObservationResult = { agent, human, evidence };
  if (diagnostics.length > 0) {
    (result as ObservationResult & { diagnostics: string[] }).diagnostics = diagnostics;
  }
  return result;
}

function normalizeContains(text: string, phrase: string): boolean {
  const t = text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const p = phrase.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return t.includes(p);
}
