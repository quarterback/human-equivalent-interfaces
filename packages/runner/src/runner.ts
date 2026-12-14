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
import {
  NativeAdapter,
  SimulatedAdapter,
  observeR03,
  observeR01,
  observeR02,
  observeR04,
  observeR05,
  observeR06,
  observeR07,
  observeR08,
  probePageScript,
  type RuleObservation,
} from "@accessiblemcp/browser";
import { buildReport } from "@accessiblemcp/reports";

export interface RunOptions {
  mapping: Mapping;
  mappingRaw: unknown;
  mappingText: string;
  baseUrl: string;
  adapter: "native" | "simulated";
  inputs?: Record<string, unknown>;
  exceptions?: ReviewedException[];
  headed?: boolean;
  launchArgs?: string[];
  /** Override the browser executable (separately installed Chrome/Chromium). */
  executablePath?: string;
  /** Optional interception for tests (e.g., reintroduce a defect). */
  beforeGoto?: (page: Page) => Promise<void>;
}

export interface RunResult {
  report: Report;
}

const STEP_TIMEOUT_MS = 5000;

interface AdapterLike {
  type: "native" | "simulated";
  collect(): Promise<import("@accessiblemcp/browser").AdapterObservation>;
  call(name: string, args: unknown): Promise<unknown>;
}

export async function runMapping(options: RunOptions): Promise<RunResult> {
  const { mapping } = options;
  const inputs = options.inputs ?? {};
  const diagnostics: string[] = [];
  const findings: Finding[] = [];
  const evidence: Evidence[] = [];
  const exclusions: Report["exclusions"] = [];
  const secondary: { id: string; value: unknown }[] = [];

  // --- Offline validation (spec §6: never open a browser on invalid input) ---
  const limitProblems = checkImportLimits(options.mappingText);
  if (limitProblems.length > 0) throw new RunRefusal(`import limits violated: ${limitProblems.join("; ")}`);
  const validation = (await makeValidator()).validateMapping(options.mappingRaw);
  if (!validation.valid) {
    const first = validation.issues[0];
    throw new RunRefusal(`invalid mapping at ${first?.pointer}: ${first?.message} (${first?.correction})`);
  }

  const browser: Browser = await chromium.launch({
    headless: !options.headed,
    args: options.launchArgs ?? [],
    ...(options.executablePath ? { executablePath: options.executablePath } : {}),
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    let adapter: AdapterLike | null = null;
    let probe: Report["adapter"]["probe"] = null;
    let adapterObs: import("@accessiblemcp/browser").AdapterObservation | null = null;

    const gotoPage = async () => {
      const target = new URL(mapping.path, options.baseUrl).toString();
      await options.beforeGoto?.(page);
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
      try {
        await page.waitForSelector(locatorToSelector(mapping.ready), { state: "attached", timeout: STEP_TIMEOUT_MS });
      } catch {
        diagnostics.push(`readiness marker not found within ${STEP_TIMEOUT_MS}ms`);
      }
      if (!adapter) {
        const probeFacts = await page.evaluate<{
          secureContext: boolean;
          locations: { document: boolean; navigator: boolean };
          methods: { registerTool: boolean; getTools: boolean; executeTool: boolean };
          accessError: string | null;
        }>(probePageScript);
        probe = {
          browserBuild: browser.version(),
          platform: process.platform,
          launchFlags: options.launchArgs ?? [],
          secureContext: probeFacts.secureContext,
          locations: probeFacts.locations,
          methods: probeFacts.methods,
          status:
            probeFacts.accessError === "SecurityError"
              ? ("access_denied" as const)
              : probeFacts.methods.getTools
                ? ("supported_zero_tools" as const)
                : ("unsupported" as const),
        };
        adapter = options.adapter === "native" ? new NativeAdapter(page) : new SimulatedAdapter(page);
      }
      adapterObs = await adapter.collect();
      if (probe && options.adapter === "native") probe.status = adapterObs.status;
      if (adapterObs.error) diagnostics.push(adapterObs.error);
    };

    await gotoPage();

    const observerInput = (check: Mapping["checks"][number], checkpoint: string) => ({
      page,
      adapter: adapterObs!,
      check,
      targets: mapping.human.targets,
      toolRefs: mapping.agent.tools,
      inputs,
      call: (name: string, args: unknown) => adapter!.call(name, args),
      checkpoint,
    });

    const now = new Date();
    for (const check of mapping.checks) {
      if (check.applicability && !check.applicability.roles.includes(mapping.role)) {
        exclusions.push({
          checkId: check.id,
          reason: `reviewed staff-only action: capability restricted to roles ${check.applicability.roles.join(", ")}; current role ${mapping.role}`,
        });
        continue;
      }
      const evaluateOne = (obs: RuleObservation, branch?: string) => {
        evidence.push(...obs.evidence);
        diagnostics.push(...obs.diagnostics);
        if (obs.secondary) secondary.push(...obs.secondary);
        if (obs.agent.state === "not_applicable" || obs.human.state === "not_applicable") {
          exclusions.push({ checkId: check.id, reason: "check not applicable on one or both paths" });
          return;
        }
        let finding = evaluate({ check, agent: obs.agent, human: obs.human });
        finding = {
          ...finding,
          key: [mapping.id, check.id, ...(branch ? [branch] : []), check.checkpoint].join("/"),
        };
        finding = matchException(finding, options.exceptions ?? [], now);
        findings.push(finding);
      };

      switch (check.rule) {
        case "R03": {
          const r03 = await observeR03(page, adapterObs!, check, mapping.human.targets, mapping.agent.tools, check.checkpoint);
          evaluateOne({ agent: r03.agent, human: r03.human, evidence: r03.evidence, diagnostics: "diagnostics" in r03 ? ((r03 as { diagnostics: string[] }).diagnostics) : [] });
          break;
        }
        case "R01":
          evaluateOne(await observeR01(observerInput(check, check.checkpoint)));
          break;
        case "R02":
          evaluateOne(await observeR02(observerInput(check, check.checkpoint)));
          break;
        case "R04":
          evaluateOne(await observeR04(observerInput(check, check.checkpoint)));
          break;
        case "R05": {
          // Branches start from clean state; common prefix is the page load.
          for (const [i, branch] of ["decline", "commit"].entries()) {
            if (i > 0) await gotoPage();
            evaluateOne(await observeR05(observerInput(check, check.checkpoint), branch as "decline" | "commit"), branch);
          }
          break;
        }
        case "R06":
          evaluateOne(await observeR06(observerInput(check, check.checkpoint)));
          break;
        case "R07":
          evaluateOne(await observeR07(observerInput(check, check.checkpoint)));
          break;
        case "R08":
          evaluateOne(await observeR08(observerInput(check, check.checkpoint)));
          break;
        default:
          exclusions.push({ checkId: check.id, reason: `rule ${check.rule} not implemented in engine 0.1.0` });
      }
    }

    const report = buildReport({
      mapping,
      mappingRaw: options.mappingRaw,
      findings,
      evidence,
      exclusions,
      diagnostics,
      environment: { browserBuild: browser.version(), platform: `${process.platform}/${process.arch}` },
      adapterType: adapter!.type,
      adapterStatus: adapterObs!.status,
      probe,
    });
    if (secondary.length > 0) (report as Report & { secondary?: unknown }).secondary = secondary;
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
