import { chromium, type Browser, type Page } from "playwright";
import {
  makeValidator,
  checkImportLimits,
  type Evidence,
  type Finding,
  type Mapping,
  type Report,
  type ReviewedException,
} from "@accessiblemcp/contracts";
import { evaluate, matchException } from "@accessiblemcp/engine";
import { NativeAdapter, SimulatedAdapter, observeR03, probePageScript } from "@accessiblemcp/browser";
import { buildReport } from "@accessiblemcp/reports";

export interface RunOptions {
  mapping: Mapping;
  mappingRaw: unknown;
  mappingText: string;
  baseUrl: string;
  adapter: "native" | "simulated";
  exceptions?: ReviewedException[];
  headed?: boolean;
  /** Optional interception for tests (e.g., reintroduce a defect). */
  beforeGoto?: (page: Page) => Promise<void>;
  /** Extra Chromium launch flags (e.g., ["--enable-features=WebMCP"] for native runs). */
  launchArgs?: string[];
}

export interface RunResult {
  report: Report;
}

const STEP_TIMEOUT_MS = 5000;

export async function runMapping(options: RunOptions): Promise<RunResult> {
  const { mapping } = options;
  const diagnostics: string[] = [];
  const findings: Finding[] = [];
  const evidence: Evidence[] = [];
  const exclusions: Report["exclusions"] = [];

  // --- Offline validation (spec §6: never open a browser on invalid input) ---
  const limitProblems = checkImportLimits(options.mappingText);
  if (limitProblems.length > 0) throw new RunRefusal(`import limits violated: ${limitProblems.join("; ")}`);
  const validation = makeValidator().validateMapping(options.mappingRaw);
  if (!validation.valid) {
    const first = validation.issues[0];
    throw new RunRefusal(`invalid mapping at ${first?.pointer}: ${first?.message} (${first?.correction})`);
  }

  const browser: Browser = await chromium.launch({ headless: !options.headed, args: options.launchArgs ?? [] });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const target = new URL(mapping.path, options.baseUrl).toString();
    await options.beforeGoto?.(page);
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });

    // Readiness marker (spec §3: bounded wait, record which limit ended a run).
    try {
      await page.waitForSelector(locatorToSelector(mapping.ready), { state: "attached", timeout: STEP_TIMEOUT_MS });
    } catch {
      diagnostics.push(`readiness marker not found within ${STEP_TIMEOUT_MS}ms`);
    }

    // --- Probe (native compatibility, recorded separately per decision 0001) ---
    const probeFacts = await page.evaluate<{
      secureContext: boolean;
      locations: { document: boolean; navigator: boolean };
      methods: { registerTool: boolean; getTools: boolean; executeTool: boolean };
      accessError: string | null;
    }>(probePageScript);
    const probe = {
      browserBuild: browser.version(),
      platform: process.platform,
      launchFlags: options.launchArgs ?? [],
      secureContext: probeFacts.secureContext,
      locations: probeFacts.locations,
      methods: probeFacts.methods,
      status: probeFacts.accessError === "SecurityError" ? ("access_denied" as const) : probeFacts.methods.getTools ? ("supported_zero_tools" as const) : ("unsupported" as const),
    };

    // --- Adapter ---
    let adapterObs;
    let adapterType: "native" | "simulated";
    if (options.adapter === "native") {
      adapterType = "native";
      adapterObs = await new NativeAdapter(page).collect();
    } else {
      adapterType = "simulated";
      adapterObs = await new SimulatedAdapter(page).collect();
    }
    if (adapterObs.error) diagnostics.push(adapterObs.error);

    // --- Checks ---
    const now = new Date();
    for (const check of mapping.checks) {
      if (check.rule !== "R03") {
        exclusions.push({ checkId: check.id, reason: `rule ${check.rule} not implemented in engine 0.1.0 (Gate 1 scope)` });
        continue;
      }
      const obs = await observeR03(page, adapterObs, check, mapping.human.targets, mapping.agent.tools, check.checkpoint);
      evidence.push(...obs.evidence);
      if ("diagnostics" in obs && Array.isArray((obs as { diagnostics?: string[] }).diagnostics)) {
        diagnostics.push(...((obs as { diagnostics: string[] }).diagnostics));
      }
      if (obs.agent.state === "not_applicable" || obs.human.state === "not_applicable") {
        exclusions.push({ checkId: check.id, reason: "check not applicable on one or both paths" });
        continue;
      }
      const finding = matchException(evaluate({ check, agent: obs.agent, human: obs.human }), options.exceptions ?? [], now);
      findings.push(finding);
    }

    const report = buildReport({
      mapping,
      mappingRaw: options.mappingRaw,
      findings,
      evidence,
      exclusions,
      diagnostics,
      environment: { browserBuild: browser.version(), platform: `${process.platform}/${process.arch}` },
      adapterType,
      adapterStatus: adapterObs.status,
      probe,
    });
    return { report };
  } finally {
    await browser.close();
  }
}

function locatorToSelector(loc: Mapping["ready"]): string {
  if ("css" in loc) return loc.css;
  if ("testId" in loc) return `[data-testid="${loc.testId}"]`;
  return `[role="${loc.role}"]`;
}

export class RunRefusal extends Error {}
