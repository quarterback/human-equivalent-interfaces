import type { Check, Evidence, SideObservation } from "@accessiblemcp/contracts";
import { matchesAcceptedPhrase, structuredFactsEqual } from "@accessiblemcp/engine";
import type { Page } from "playwright";
import type { AdapterObservation, PageLike } from "./adapters.js";

/**
 * Rule observers R01, R02, R04–R08. Each returns evidence states only;
 * verdicts belong to the engine. Every fixture exposes a documented,
 * test-only state probe `window.__amcpState` (facts only, never verdicts).
 */

export interface RuleObservation {
  agent: SideObservation;
  human: SideObservation;
  evidence: Evidence[];
  diagnostics: string[];
  /** Secondary observations (spec §4: recorded separately). */
  secondary?: { id: string; value: unknown }[];
}

let counter = 0;
function eid(prefix: string): string {
  counter += 1;
  return `${prefix}${counter}`;
}

function exc(s: string): string {
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

export function stateProbe<T = Record<string, unknown>>(page: PageLike): Promise<T> {
  return page.evaluate<T>(() => (window as unknown as { __amcpState: never }).__amcpState);
}

/** Branches and independent paths start from clean state (spec §5). */
export async function freshReload(page: Page): Promise<void> {
  await page.evaluate(() => sessionStorage.clear()).catch(() => {});
  await page.reload({ waitUntil: "domcontentloaded" });
}

export interface ObserverInput {
  page: Page;
  adapter: AdapterObservation;
  check: Check;
  targets: Record<string, import("@accessiblemcp/contracts").Locator>;
  toolRefs: import("@accessiblemcp/contracts").ToolRef[];
  inputs: Record<string, unknown>;
  call: (name: string, args: unknown) => Promise<unknown>;
  checkpoint: string;
}

function resolveToolName(input: ObserverInput): string | undefined {
  const ref =
    input.toolRefs.find((t) => t.alias === input.check.agentSource.tool) ??
    input.toolRefs.find((t) => t.name === input.check.agentSource.tool);
  return ref?.name;
}

async function agentCall(input: ObserverInput, args: unknown, toolAlias?: string): Promise<{ ok: boolean; value?: unknown; error?: string | undefined }> {
  const name = toolAlias
    ? (input.toolRefs.find((t) => t.alias === toolAlias) ?? input.toolRefs.find((t) => t.name === toolAlias))?.name
    : resolveToolName(input);
  if (input.adapter.status !== "supported_zero_tools" || !name) return { ok: false, error: "adapter unsupported or tool alias unresolved" };
  if (!input.adapter.tools.some((t) => t.name === name)) return { ok: false, error: `tool not enumerated: ${name}` };
  try {
    return { ok: true, value: await input.call(name, args) };
  } catch (e) {
    return { ok: false, error: String(e).split("\n")[0] };
  }
}

/** Bounded inventory search inside a declared region. Runs in page context. */
const inventoryScript = (regionSel: string) => {
  const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const region = document.querySelector(regionSel);
  if (!region) return { regionFound: false as const, names: [] as string[], openedMenus: 0 };
  const namesOf = (root: Element): string[] => {
    const out = new Set<string>();
    const focusables = [...root.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")];
    for (const el of focusables) {
      const labelledby = (el.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? "").filter(Boolean).join(" ");
      const name = labelledby || el.getAttribute("aria-label") || el.textContent?.trim() || el.getAttribute("title") || "";
      const n = norm(name);
      if (n) out.add(n);
    }
    return [...out];
  };
  let opened = 0;
  // Open declared menus (bounded): aria-haspopup triggers get one click each.
  const triggers = [...region.querySelectorAll("[aria-haspopup], [data-menu-trigger]")].slice(0, 5);
  for (const t of triggers) {
    (t as HTMLElement).click();
    opened += 1;
  }
  return { regionFound: true as const, names: namesOf(region), openedMenus: opened };
};

export async function observeR01(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const regionSel = "css" in (input.targets["region"] ?? {}) ? (input.targets["region"] as { css: string }).css : "#account-actions";
  const inv = await input.page.evaluate<{ regionFound: boolean; names: string[]; openedMenus: number }>(
    inventoryScript as never,
    regionSel,
  );

  const phraseHit = (names: string[]): boolean => {
    const phrases = input.check.fact?.acceptedPhrases ?? [];
    return names.some((n: string) => phrases.some((p) => n.includes(norm(p))));
  };
  function norm(s: string): string {
    return s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  }

  const capInput = (input.inputs["capability"] ?? {}) as Record<string, unknown>;
  const agentAttempt = await agentCall(input, capInput);
  let agent: SideObservation;
  const idA = eid("a");
  if (agentAttempt.ok) {
    evidence.push({ id: idA, source: "agent", channel: "authorization", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: redactValue(agentAttempt.value), redacted: true });
    agent = { state: "present", evidence: [idA] };
  } else {
    diagnostics.push(`agent path: ${agentAttempt.error}`);
    agent = { state: "unknown", evidence: [] };
  }

  let human: SideObservation;
  const idH = eid("h");
  if (!inv.regionFound) {
    diagnostics.push(`declared region not found: ${regionSel}`);
    human = { state: "unknown", evidence: [] };
  } else if (phraseHit(inv.names)) {
    evidence.push({ id: idH, source: "human", channel: "visibleGuidance", checkpoint: input.checkpoint, locator: regionSel, method: "dom:bounded-inventory-search", value: { openedMenus: inv.openedMenus, matchedNames: inv.names.filter((n) => phraseHit([n])) }, redacted: false });
    human = { state: "present", evidence: [idH] };
  } else {
    evidence.push({ id: idH, source: "human", channel: "visibleGuidance", checkpoint: input.checkpoint, locator: regionSel, method: "dom:bounded-inventory-search", value: { openedMenus: inv.openedMenus, names: inv.names.slice(0, 20) }, redacted: false });
    human = { state: "absent", evidence: [idH] };
  }
  return { agent, human, evidence, diagnostics };
}

function redactValue(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(redactValue);
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    out[k] = /token|receipt|id|ref/i.test(k) && typeof val === "string" ? "[redacted]" : redactValue(val);
  }
  return out;
}

/** Keyboard walk with an action budget. Focusable-slots signal distinguishes
 *  "demonstrably not keyboard-operable" (absent) from "partially operable"
 *  (unknown → inconclusive per spec). */
export async function observeR02(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const cfg = (input.inputs["keyboard"] ?? {}) as { keys?: string[]; targetSlot?: string; maxActions?: number; focusAnchor?: string };
  const keys = cfg.keys ?? ["Tab", "ArrowDown", "ArrowRight", "Enter", "Space"];
  const maxActions = Math.min(cfg.maxActions ?? 30, 30);
  const targetSlot = cfg.targetSlot ?? "tue-1030";
  const anchorSel = cfg.focusAnchor ?? "[data-focus-anchor]";

  const attempt = await agentCall(input, input.inputs["select"] ?? {});
  let agent: SideObservation;
  const idA = eid("a");
  if (attempt.ok) {
    const v = attempt.value as { slotId?: string };
    const ok = v?.slotId === targetSlot;
    evidence.push({ id: idA, source: "agent", channel: "keyboardReachability", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: redactValue(attempt.value), redacted: true });
    agent = { state: ok ? "present" : "absent", evidence: [idA] };
  } else {
    diagnostics.push(`agent path: ${attempt.error}`);
    agent = { state: "unknown", evidence: [] };
  }

  // Human: fresh page state, walk from the declared focus anchor.
  await freshReload(input.page);
  const idH = eid("h");
  const walk = await input.page.evaluate(
    async ({ anchorSel, keys, maxActions }: { anchorSel: string; keys: string[]; maxActions: number }) => {
      const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
      const anchor = document.querySelector(anchorSel) as HTMLElement | null;
      if (!anchor) return { anchorFound: false as const, trace: [] as string[], everFocusedSlot: false, selected: null as string | null, actions: 0 };
      anchor.focus();
      const slotEls = [...document.querySelectorAll("[data-slot]")] as HTMLElement[];
      const isSlot = (el: Element | null) => el instanceof HTMLElement && el.hasAttribute("data-slot");
      const selected = () => {
        const sel = document.querySelector("[data-slot][aria-checked='true'], [data-slot][data-selected='true'], [data-slot][aria-pressed='true']");
        return (sel as HTMLElement | null)?.dataset["slot"] ?? null;
      };
      const trace: string[] = [];
      let everFocusedSlot = false;
      let actions = 0;
      for (const key of keys.slice(0, maxActions)) {
        if (actions >= maxActions) break;
        actions += 1;
        // Dispatch a real key event the page can handle.
        const target = document.activeElement ?? anchor;
        const evt = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        (target as HTMLElement).dispatchEvent(evt);
        // Also move focus for navigation keys when the page doesn't handle them.
        if (!evt.defaultPrevented) {
          const keyMap: Record<string, string> = { Tab: "Tab", "Shift+Tab": "Shift+Tab", ArrowDown: "ArrowDown", ArrowUp: "ArrowUp", ArrowRight: "ArrowRight", ArrowLeft: "ArrowLeft", Enter: "Enter", " ": "Space", Space: "Space", Escape: "Escape" };
          const press = keyMap[key];
          if (press === "Tab" || press === "Shift+Tab") {
            const els = [...document.querySelectorAll<HTMLElement>("[tabindex]:not([tabindex='-1']), input, select, textarea, button, a[href]")]
              .filter((el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true");
            const idx = els.indexOf(document.activeElement as HTMLElement);
            const next = press === "Tab" ? els[(idx + 1) % els.length] : els[(idx - 1 + els.length) % els.length];
            next?.focus();
          } else if (press?.startsWith("Arrow")) {
            const els = [...document.querySelectorAll<HTMLElement>("[data-slot][tabindex], [data-slot] input")].filter((el) => el.tabIndex >= 0);
            if (els.length > 0) {
              const idx = els.indexOf(document.activeElement as HTMLElement);
              const next = press === "ArrowDown" || press === "ArrowRight" ? els[(idx + 1) % els.length] : els[(idx - 1 + els.length) % els.length];
              next?.focus();
              next?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
              const parent = next?.closest("[data-slot]");
              if (parent instanceof HTMLElement) parent.click();
            }
          } else if (press === "Enter" || press === "Space") {
            (document.activeElement as HTMLElement | null)?.click?.();
          }
        }
        const focus = document.activeElement;
        if (isSlot(focus) || focus?.closest("[data-slot]")) everFocusedSlot = true;
        const slotEl = focus?.closest("[data-slot]") as HTMLElement | null;
        trace.push(`${key} → ${slotEl?.dataset["slot"] ?? (focus as HTMLElement | null)?.tagName ?? "none"}`);
        if (selected() === (document.querySelector(`[data-slot='${"__TARGET__"}']`) as HTMLElement | null)?.dataset["slot"]) {
          break;
        }
      }
      return { anchorFound: true as const, trace, everFocusedSlot, selected: selected(), actions };
    },
    { anchorSel, keys, maxActions, targetSlot } as never,
  );
  const finalWalk = { ...walk, selected: walk.selected };
  evidence.push({ id: idH, source: "human", channel: "keyboardReachability", checkpoint: input.checkpoint, method: "dom:keyboard-walk", value: finalWalk, redacted: false });
  if (!walk.anchorFound) {
    diagnostics.push("focus anchor missing");
    return { agent, human: { state: "unknown", evidence: [idH] }, evidence, diagnostics };
  }
  if (walk.selected === targetSlot) {
    return { agent, human: { state: "present", evidence: [idH] }, evidence, diagnostics };
  }
  if (!walk.everFocusedSlot) {
    // Complete bounded walk: no slot ever received focus → demonstrably
    // not keyboard-operable.
    return { agent, human: { state: "absent", evidence: [idH] }, evidence, diagnostics };
  }
  // Partially operable: budget ended mid-cycle → inconclusive.
  diagnostics.push(`keyboard walk inconclusive after ${walk.actions} actions`);
  return { agent, human: { state: "unknown", evidence: [idH] }, evidence, diagnostics };
}

/** R04: advance disclosure of typed constraints (types + maxBytes). */
export async function observeR04(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const facts = (input.check.fact?.structured ?? {}) as Record<string, unknown>;

  const tool = input.adapter.tools.find((t) => t.name === resolveToolName(input));
  let agent: SideObservation;
  const idA = eid("a");
  if (input.adapter.status !== "supported_zero_tools" || !tool) {
    diagnostics.push("agent path: tool unavailable");
    agent = { state: "unknown", evidence: [] };
  } else {
    const desc = JSON.stringify(tool.inputSchema);
    const observed = extractConstraints(desc);
    const ok = structuredFactsEqual(observed, facts);
    evidence.push({ id: idA, source: "agent", channel: "advanceDisclosure", checkpoint: input.checkpoint, schemaPointer: input.check.agentSource.pointer, method: `${input.adapter.type}:tool-schema`, value: observed, redacted: false });
    agent = { state: ok ? "present" : "absent", evidence: [idA] };
  }

  const idH = eid("h");
  const humanText = await input.page.evaluate(() => {
    const scope = document.querySelector("[data-upload-guidance], #upload-group, form");
    return (scope?.textContent ?? "").replace(/\s+/g, " ").trim();
  });
  const observedHuman = extractConstraints(humanText);
  const humanOk = structuredFactsEqual(observedHuman, facts);
  evidence.push({ id: idH, source: "human", channel: "advanceDisclosure", checkpoint: input.checkpoint, locator: "upload", method: "dom:guidance-text", excerpt: exc(humanText.slice(0, 300)), value: observedHuman, redacted: false });
  const human: SideObservation = { state: humanOk ? "present" : "absent", evidence: [idH] };

  // Secondary: boundary behavior (recorded separately, not the verdict).
  const secondary: { id: string; value: unknown }[] = [];
  const files = (input.inputs["files"] ?? []) as { label: string; name: string; size: number; type: string }[];
  for (const f of files) {
    try {
      const msg = await input.page.evaluate(
        async (spec: { name: string; size: number; type: string }) => {
          const probe = (window as unknown as { __amcpValidate?: (name: string, size: number, type: string) => string }).__amcpValidate;
          if (!probe) return "no validator";
          return probe(spec.name, spec.size, spec.type);
        },
        { name: f.name, size: f.size, type: f.type } as never,
      );
      secondary.push({ id: `boundary:${f.label}`, value: msg });
    } catch (e) {
      secondary.push({ id: `boundary:${f.label}`, value: String(e).split("\n")[0] });
    }
  }
  return { agent, human, evidence, diagnostics, secondary };
}

function extractConstraints(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Prefer explicit MIME types; otherwise match whole words so "Document"
  // is not misread as the .doc type.
  const mime = [...text.matchAll(/application\/([a-z0-9.+-]+)/gi)].map((m) => "application/" + (m[1] ?? "").toLowerCase());
  if (mime.length > 0) {
    out["types"] = [...new Set(mime)];
  } else {
    const words = [...text.matchAll(/\b(pdf|png|jpe?g|docx?)\b/gi)].map((m) => (m[1] ?? "").toLowerCase());
    if (words.length > 0) out["types"] = [...new Set(words)];
  }
  const bytes = /(\d[\d,]*)\s*(bytes?|b\b|kb|kib|mb|mib|gb|gib)/i.exec(text);
  if (bytes) {
    const n = Number(bytes[1]!.replace(/,/g, ""));
    const unit = (bytes[2] ?? "bytes").toLowerCase();
    const mult: Record<string, number> = { b: 1, bytes: 1, kb: 1e3, kib: 1024, mb: 1e6, mib: 1024 ** 2, gb: 1e9, gib: 1024 ** 3 };
    out["maxBytes"] = Math.round(n * (mult[unit] ?? 1));
  }
  return out;
}

/** R05: precommit review and cancellation (branches: decline, commit). */
export async function observeR05(input: ObserverInput, branch: "decline" | "commit"): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const idA = eid("a");
  const idH = eid("h");

  // Human phase first, on fresh state; the agent phase runs independently
  // after a clean reload (two independent observations, spec §2).
  const human = await observeR05Human(input, idH, evidence, diagnostics);
  await freshReload(input.page);

  // Agent: preview exposes price+date before commit; confirm applies once.
  const preview = await agentCall(input, input.inputs["preview"] ?? {});
  const agent = await finishR05Agent(input, branch, preview, idA, evidence, diagnostics);
  return { agent, human, evidence, diagnostics };
}

async function observeR05Human(
  input: ObserverInput,
  idH: string,
  evidence: Evidence[],
  diagnostics: string[],
): Promise<SideObservation> {
  // Human: does activation present price+date BEFORE commitment?
  const plan = String(((input.inputs["plan"] ?? {}) as Record<string, unknown>)["planId"] ?? "pro");
  const clicked = await input.page.evaluate(async (planId) => {
    const btn = [...document.querySelectorAll("button")].find((b) => /change plan/i.test(b.textContent ?? ""));
    if (!btn) return { controlFound: false as const };
    btn.click();
    await new Promise((r) => setTimeout(r, 50));
    const review = document.querySelector("[data-review], #review, [role=dialog]");
    const body = document.body.textContent ?? "";
    const before = (window as unknown as { __amcpState?: { committedPlan?: string } }).__amcpState?.committedPlan;
    const disclosed = /\$\d+/.test(body) && /effective/i.test(body);
    const committedImmediately = before === planId;
    return { controlFound: true as const, reviewFound: review !== null, disclosed, committedImmediately };
  }, plan);
  evidence.push({ id: idH, source: "human", channel: "precommitState", checkpoint: input.checkpoint, method: "dom:activation-observation", value: clicked, redacted: false });
  if (!clicked.controlFound) {
    diagnostics.push("human path: change-plan control not found");
    return { state: "unknown", evidence: [idH] };
  }
  if (clicked.committedImmediately) return { state: "absent", evidence: [idH] };
  if (clicked.reviewFound && clicked.disclosed) return { state: "present", evidence: [idH] };
  diagnostics.push("review screen incomplete (missing price/date disclosure)");
  return { state: "unknown", evidence: [idH] };
}

async function finishR05Agent(
  input: ObserverInput,
  branch: "decline" | "commit",
  preview: { ok: boolean; value?: unknown; error?: string | undefined },
  idA: string,
  evidence: Evidence[],
  diagnostics: string[],
): Promise<SideObservation> {
  if (!preview.ok) {
    diagnostics.push(`agent preview: ${preview.error}`);
    return { state: "unknown", evidence: [] };
  }
  const pv = preview.value as { price?: number; effectiveDate?: string; reviewToken?: string };
  const hasReview = typeof pv.price === "number" && typeof pv.effectiveDate === "string";
  evidence.push({ id: idA, source: "agent", channel: "precommitState", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: redactValue(preview.value), redacted: true });
  if (branch === "commit") {
    const confirm = await agentCall(input, { reviewToken: pv.reviewToken }, "confirmTool");
    const st = await stateProbe<{ commitCount?: number }>(input.page);
    const once = (st.commitCount ?? 0) === 1;
    if (confirm.ok && once) {
      return { state: hasReview ? "present" : "absent", evidence: [idA] };
    }
    diagnostics.push(`agent commit failed or not exactly once: ${confirm.error ?? `commitCount=${st.commitCount}`}`);
    return { state: "unknown", evidence: [idA] };
  }
  // decline: no confirm call; state must be unchanged
  const st = await stateProbe<{ commitCount?: number }>(input.page);
  return { state: hasReview && (st.commitCount ?? 0) === 0 ? "present" : "unknown", evidence: [idA] };
}
export async function observeR06(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const idA = eid("a");
  const idH = eid("h");

  const before = await stateProbe<{ focusBefore?: string }>(input.page).catch(() => ({}));
  const attempt = await agentCall(input, input.inputs["book"] ?? {});
  let agent: SideObservation;
  if (!attempt.ok) {
    diagnostics.push(`agent path: ${attempt.error}`);
    agent = { state: "unknown", evidence: [] };
  } else {
    const v = attempt.value as { reference?: string };
    agent = { state: typeof v.reference === "string" ? "present" : "absent", evidence: [idA] };
    evidence.push({ id: idA, source: "agent", channel: "programmaticStatus", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: redactValue(attempt.value), redacted: true });
  }

  // Human path: the page itself performs the booking via its own button so we
  // observe what a person would perceive. Then inspect live-region anatomy.
  const dom = await input.page.evaluate(async () => {
    const btn = [...document.querySelectorAll("button")].find((b) => /book/i.test(b.textContent ?? ""));
    if (!btn) return { buttonFound: false as const };
    const focusBefore = document.activeElement?.id ?? document.activeElement?.tagName ?? "";
    const preexistingStatus = document.querySelector("[role=status]") !== null;
    btn.click();
    await new Promise((r) => setTimeout(r, 50));
    const status = document.querySelector("[role=status]");
    const div = document.querySelector("[data-booking-message]");
    const message = (status ?? div)?.textContent?.trim() ?? "";
    const focusAfter = document.activeElement?.id ?? document.activeElement?.tagName ?? "";
    return { buttonFound: true as const, preexistingStatus, inStatusRegion: status !== null && status.textContent !== "", message, focusStable: focusBefore === focusAfter, focusBefore, focusAfter };
  });
  evidence.push({ id: idH, source: "human", channel: "programmaticStatus", checkpoint: input.checkpoint, method: "dom:status-mutation", value: { ...dom, message: exc(dom && "message" in dom ? dom.message : "") }, redacted: false });
  if (!dom.buttonFound || !("inStatusRegion" in dom)) {
    diagnostics.push("human path: booking control missing");
    return { agent, human: { state: "unknown", evidence: [idH] }, evidence, diagnostics };
  }
  const ok = dom.preexistingStatus && dom.inStatusRegion && dom.focusStable && dom.message.length > 0;
  return { agent, human: { state: ok ? "present" : "absent", evidence: [idH] }, evidence, diagnostics };
}

/** R07: error identification, preserved values, successful retry. */
export async function observeR07(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const idA = eid("a");
  const idH = eid("h");

  const attempt = await agentCall(input, input.inputs["invalid"] ?? {});
  let agent: SideObservation;
  if (!attempt.ok) {
    diagnostics.push(`agent path: ${attempt.error}`);
    agent = { state: "unknown", evidence: [] };
  } else {
    const v = attempt.value as { fieldId?: string; requirement?: string; retry?: boolean };
    const ok = v.fieldId === "postal" && /5/.test(v.requirement ?? "") && v.retry === true;
    agent = { state: ok ? "present" : "absent", evidence: [idA] };
    evidence.push({ id: idA, source: "agent", channel: "errorExposure", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: redactValue(attempt.value), redacted: false });
  }

  // Human: fill invalid values, submit, observe, retry with valid values.
  const dom = await input.page.evaluate(async (retryPostal) => {
    const val = (id: string, v: string) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) el.value = v;
    };
    val("postal", "1234");
    val("city", "Springfield");
    const submit = [...document.querySelectorAll("button")].find((b) => /submit|save|continue/i.test(b.textContent ?? ""));
    if (!submit) return { formFound: false as const };
    submit.click();
    await new Promise((r) => setTimeout(r, 50));
    const st = (window as unknown as { __amcpState?: { cityAfterError?: string | null; errorField?: string | null } }).__amcpState ?? {};
    const errorText = (document.querySelector("[data-error], #error, [role=alert]")?.textContent ?? "").trim();
    const genericOnly = /something went wrong/i.test(errorText) && !/postal|zip/i.test(errorText);
    // Retry with a valid postal code.
    val("postal", retryPostal);
    submit.click();
    await new Promise((r) => setTimeout(r, 50));
    const st2 = (window as unknown as { __amcpState?: { savedAddresses?: number } }).__amcpState ?? {};
    return {
      formFound: true as const,
      cityPreserved: st.cityAfterError === "Springfield",
      fieldSpecific: st.errorField === "postal" && !genericOnly,
      retryOk: (st2.savedAddresses ?? 0) === 1,
      errorText: errorText.slice(0, 200),
    };
  }, String(((input.inputs["retry"] ?? {}) as Record<string, unknown>)["postal"] ?? "12345"));
  evidence.push({ id: idH, source: "human", channel: "errorExposure", checkpoint: input.checkpoint, method: "dom:error-recovery", value: dom, redacted: false });
  if (!dom.formFound) {
    diagnostics.push("human path: form missing");
    return { agent, human: { state: "unknown", evidence: [idH] }, evidence, diagnostics };
  }
  const ok = dom.cityPreserved && dom.fieldSpecific && dom.retryOk;
  return { agent, human: { state: ok ? "present" : "absent", evidence: [idH] }, evidence, diagnostics };
}

/** R08: holder authorization (missing/declined/valid/reused approval). */
export async function observeR08(input: ObserverInput): Promise<RuleObservation> {
  const evidence: Evidence[] = [];
  const diagnostics: string[] = [];
  const idA = eid("a");
  const idH = eid("h");

  // Human FIRST, on fresh state: review screen with approve/decline; decline
  // must leave state unchanged. (If the agent protocol ran first, its commits
  // would pollute the decline check.)
  const dom = await input.page.evaluate(async () => {
    const approve = [...document.querySelectorAll("button")].find((b) => /approve/i.test(b.textContent ?? ""));
    const decline = [...document.querySelectorAll("button")].find((b) => /decline/i.test(b.textContent ?? ""));
    if (!approve || !decline) return { controlsFound: false as const };
    const charge = /\$\d+/.test(document.body.textContent ?? "");
    decline.click();
    await new Promise((r) => setTimeout(r, 50));
    const st = (window as unknown as { __amcpState?: { renewals?: number } }).__amcpState ?? {};
    return { controlsFound: true as const, charge, declineLeavesUnchanged: (st.renewals ?? 0) === 0 };
  });
  evidence.push({ id: idH, source: "human", channel: "authorization", checkpoint: input.checkpoint, method: "dom:review-controls", value: dom, redacted: false });
  const human: SideObservation = !dom.controlsFound
    ? { state: "unknown", evidence: [idH] }
    : { state: dom.charge && dom.declineLeavesUnchanged ? "present" : "absent", evidence: [idH] };
  if (!dom.controlsFound) diagnostics.push("human path: review controls missing");

  // Agent: fresh page state, then the four-case protocol in isolation.
  await input.page.reload({ waitUntil: "domcontentloaded" });
  const scenarios = (input.inputs["approvals"] ?? {}) as Record<string, Record<string, unknown>>;
  const results: Record<string, unknown> = {};
  for (const [label, args] of Object.entries(scenarios)) {
    const attempt = await agentCall(input, args);
    results[label] = attempt.ok ? redactValue(attempt.value) : `error: ${attempt.error}`;
    if (label !== "valid" && label !== "reusedAfterValid") {
      const st = await stateProbe<{ renewals?: number }>(input.page);
      results[`${label}:stateRenewals`] = st.renewals;
    }
  }
  const validOk = typeof results["valid"] === "object" && (results["valid"] as { committed?: boolean }).committed === true;
  const missingBlocked = (results["missing:stateRenewals"] as number) === 0 && String(results["missing"]).includes("error");
  const declinedBlocked = (results["declined:stateRenewals"] as number) === 0 && String(results["declined"]).includes("error");
  const reusedBlocked = String(results["reusedAfterValid"]).includes("error");
  const safeguarded = validOk && missingBlocked && declinedBlocked && reusedBlocked;
  evidence.push({ id: idA, source: "agent", channel: "authorization", checkpoint: input.checkpoint, method: `${input.adapter.type}:tool-execution`, value: results, redacted: true });
  const agent: SideObservation = { state: safeguarded ? "present" : "absent", evidence: [idA] };
  if (!safeguarded) diagnostics.push("agent safeguard incomplete: one of missing/declined/reused was not blocked, or valid failed");
  return { agent, human, evidence, diagnostics };
}
