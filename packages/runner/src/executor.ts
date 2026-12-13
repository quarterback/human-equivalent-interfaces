import type { Locator, Mapping, Step } from "@accessiblemcp/contracts";
import type { Page } from "playwright";

/**
 * Generic workflow step executor (spec §5 workflow language).
 * Limits: 100 steps per branch, 5s per step, 60s per branch; the limit that
 * ended a run is recorded. Potentially mutating steps are never retried.
 */

export const LIMITS = {
  maxStepsPerBranch: 100,
  stepTimeoutMs: 5000,
  branchTimeoutMs: 60_000,
} as const;

export class BudgetExhausted extends Error {
  constructor(
    readonly kind: "steps" | "step_time" | "branch_time",
    readonly detail: string,
  ) {
    super(`budget exhausted: ${kind} (${detail})`);
  }
}

export interface ExecContext {
  page: Page;
  mapping: Mapping;
  inputs: Record<string, unknown>;
  /** Run memory for allowlisted alias + JSON pointer bindings. */
  memory: Map<string, unknown>;
}

/** Resolve "@alias/json/pointer" bindings; anything else passes through. */
export function resolveBindings(value: unknown, memory: Map<string, unknown>): unknown {
  if (typeof value === "string" && value.startsWith("@")) {
    const m = /^@([A-Za-z0-9_-]+)((?:\/[A-Za-z0-9_~%-]+)+)$/.exec(value);
    if (!m) throw new BudgetExhausted("steps", `malformed binding "${value}"`);
    const [, alias, pointer] = m as unknown as [string, string, string];
    const base = memory.get(alias);
    if (base === undefined) throw new BudgetExhausted("steps", `binding target "${alias}" not found`);
    return jsonPointer(base, pointer!);
  }
  if (Array.isArray(value)) return value.map((v) => resolveBindings(v, memory));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveBindings(v, memory);
    return out;
  }
  return value;
}

function jsonPointer(doc: unknown, pointer: string): unknown {
  let cur = doc as Record<string, unknown>;
  for (const raw of pointer.split("/").slice(1)) {
    const seg = String(raw).replace(/~1/g, "/").replace(/~0/g, "~");
    if (cur === null || typeof cur !== "object") return undefined;
    cur = cur[seg] as Record<string, unknown>;
  }
  return cur;
}

function toPlaywrightLocator(page: Page, loc: Locator) {
  if ("css" in loc) return page.locator(loc.css).first();
  if ("testId" in loc) return page.getByTestId(loc.testId).first();
  return page.getByRole(loc.role as never, { name: loc.name }).first();
}

export interface ExecResult {
  /** step index → checkpoint, for evidence alignment */
  checkpoints: { stepIndex: number; checkpoint: string }[];
  diagnostics: string[];
}

export async function runHumanSteps(ctx: ExecContext, steps: Step[], branchLabel: string): Promise<ExecResult> {
  const checkpoints: ExecResult["checkpoints"] = [];
  const diagnostics: string[] = [];
  const branchStart = Date.now();
  for (let i = 0; i < steps.length; i++) {
    if (i >= LIMITS.maxStepsPerBranch) throw new BudgetExhausted("steps", `${branchLabel}: step ${i}`);
    if (Date.now() - branchStart > LIMITS.branchTimeoutMs) throw new BudgetExhausted("branch_time", branchLabel);
    const step = steps[i]!;
    const timer = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new BudgetExhausted("step_time", `${branchLabel} step ${i} (${step.op})`)), LIMITS.stepTimeoutMs),
    );
    try {
      await Promise.race([execStep(ctx, step), timer]);
      if (step.checkpoint) checkpoints.push({ stepIndex: i, checkpoint: step.checkpoint });
    } catch (e) {
      if (e instanceof BudgetExhausted) throw e;
      const msg = String(e).split("\n")[0]!;
      if (/Timeout/i.test(msg)) throw new BudgetExhausted("step_time", `${branchLabel} step ${i} (${step.op}): ${msg}`);
      // A failed selector/step yields unknown evidence downstream; record and stop the branch.
      diagnostics.push(`step ${i} (${step.op}) failed: ${msg}`);
      throw new StepFailure(i, step.op, diagnostics[diagnostics.length - 1]!);
    }
  }
  return { checkpoints, diagnostics };
}

export class StepFailure extends Error {
  constructor(
    readonly stepIndex: number,
    readonly op: string,
    readonly detail: string,
  ) {
    super(`step ${stepIndex} (${op}): ${detail}`);
  }
}

async function execStep(ctx: ExecContext, step: Step): Promise<void> {
  const { page, mapping } = ctx;
  switch (step.op) {
    case "observe":
      return; // marker; evidence capture happens at checkpoints
    case "focus":
    case "click": {
      if (!step.target) throw new Error("target required");
      const loc = mapping.human.targets[step.target];
      if (!loc) throw new Error(`unknown target "${step.target}"`);
      const el = toPlaywrightLocator(page, loc);
      if (step.op === "focus") await el.focus({ timeout: LIMITS.stepTimeoutMs });
      else await el.click({ timeout: LIMITS.stepTimeoutMs });
      return;
    }
    case "press": {
      if (!step.key) throw new Error("key required");
      await page.keyboard.press(step.key);
      return;
    }
    case "fill": {
      if (!step.target || !step.inputRef) throw new Error("target and inputRef required");
      const loc = mapping.human.targets[step.target];
      if (!loc) throw new Error(`unknown target "${step.target}"`);
      const raw = ctx.inputs[step.inputRef];
      const value = resolveBindings(raw, ctx.memory);
      await toPlaywrightLocator(page, loc).fill(String(value), { timeout: LIMITS.stepTimeoutMs });
      return;
    }
    case "select":
    case "attach": {
      if (!step.target || !step.inputRef) throw new Error("target and inputRef required");
      const loc = mapping.human.targets[step.target];
      if (!loc) throw new Error(`unknown target "${step.target}"`);
      const raw = ctx.inputs[step.inputRef];
      const value = String(resolveBindings(raw, ctx.memory));
      if (step.op === "select") {
        await toPlaywrightLocator(page, loc).selectOption(value, { timeout: LIMITS.stepTimeoutMs });
      } else {
        await toPlaywrightLocator(page, loc).setInputFiles(value, { timeout: LIMITS.stepTimeoutMs });
      }
      return;
    }
    case "waitFor": {
      if (!step.target || !step.state) throw new Error("target and state required");
      const loc = mapping.human.targets[step.target];
      if (!loc) throw new Error(`unknown target "${step.target}"`);
      const el = toPlaywrightLocator(page, loc);
      if (step.state === "visible") await el.waitFor({ state: "visible", timeout: LIMITS.stepTimeoutMs });
      else if (step.state === "hidden") await el.waitFor({ state: "hidden", timeout: LIMITS.stepTimeoutMs });
      else if (step.state === "attached") await el.waitFor({ state: "attached", timeout: LIMITS.stepTimeoutMs });
      else await el.isEnabled({ timeout: LIMITS.stepTimeoutMs });
      return;
    }
    case "reset":
      // Runner-owned: fresh page load between branches (handled by the runner).
      await page.reload({ waitUntil: "domcontentloaded" });
      return;
    case "call":
      throw new Error("call is agent-only");
  }
}

export interface AgentCallStep extends Step {
  op: "call";
  tool: string;
  inputRef: string;
}

/** Run agent call steps sequentially; responses stored in memory by saveAs. */
export async function runAgentSteps(
  call: (toolName: string, args: unknown) => Promise<unknown>,
  mapping: Mapping,
  steps: Step[],
  inputs: Record<string, unknown>,
  memory: Map<string, unknown>,
): Promise<{ diagnostics: string[] }> {
  const diagnostics: string[] = [];
  for (let i = 0; i < steps.length && i < LIMITS.maxStepsPerBranch; i++) {
    const step = steps[i]!;
    if (step.op !== "call") continue; // discovery-only default
    const ref = mapping.agent.tools.find((t) => t.alias === step.tool) ?? mapping.agent.tools.find((t) => t.name === step.tool);
    if (!ref) throw new StepFailure(i, "call", `unknown tool alias "${step.tool}"`);
    const raw = inputs[step.inputRef ?? ""];
    const args = resolveBindings(raw ?? {}, memory);
    try {
      const response = await call(ref.name, args);
      if (step.saveAs) memory.set(step.saveAs, response);
    } catch (e) {
      diagnostics.push(`agent call ${ref.name}: ${String(e).split("\n")[0]}`);
      throw new StepFailure(i, "call", diagnostics[diagnostics.length - 1]!);
    }
  }
  return { diagnostics };
}

/** Steps grouped by branch id ("main" when unbranched). */
export function branchesOf(steps: Step[]): Map<string, Step[]> {
  const out = new Map<string, Step[]>();
  for (const s of steps) {
    const b = s.branch ?? "main";
    if (!out.has(b)) out.set(b, []);
    out.get(b)!.push(s);
  }
  return out;
}
