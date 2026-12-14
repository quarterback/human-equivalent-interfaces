#!/usr/bin/env node
/**
 * Human-Equivalent Interfaces (HEI) — WebMCP benchmark
 * One executable (spec §6). Exit codes: 0 ok, 1 policy/expectation failed,
 * 2 invalid input or refused execution, 3 coverage/adapter incompatible,
 * 4 internal error. Mixed failures use precedence 4, 2, 3, 1, 0.
 */
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, realpathSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

function moduleDir(): string {
  try {
    const url = (import.meta as unknown as { url?: string }).url;
    if (url) return dirname(fileURLToPath(url));
  } catch {
    /* bundled CJS has no import.meta.url */
  }
  return process.cwd();
}
const HERE = moduleDir();
// The CLI is built to dist/; the repo root is four levels up in the
// workspace, or overridden with --root / AMCP_ROOT.
function findRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, "cases")) && existsSync(join(dir, "apps/benchmark/public"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return join(HERE, "../../../..");
}
const ROOT = process.env.AMCP_ROOT ?? findRoot(process.cwd());

const VERSION = "0.1.0";

// ---------- minimal arg parsing ----------
interface Args {
  _: string[];
  flags: Map<string, string | boolean>;
}
function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (a === "--launch-arg" && argv[i + 1]?.startsWith("--")) {
        out.flags.set("launch-arg", argv[++i]!);
      } else if (eq > 0) {
        out.flags.set(a.slice(2, eq), a.slice(eq + 1));
      } else if (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) {
        out.flags.set(a.slice(2), argv[++i]!);
      } else {
        out.flags.set(a.slice(2), true);
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}
const flag = (a: Args, k: string): string | undefined => {
  const v = a.flags.get(k);
  return typeof v === "string" ? v : undefined;
};
const hasFlag = (a: Args, k: string): boolean => a.flags.has(k);

function out(line = ""): void {
  process.stdout.write(line + "\n");
}
function err(line: string): void {
  process.stderr.write(line + "\n");
}
function emitJson(doc: unknown): void {
  process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
}

class CliError extends Error {
  constructor(
    readonly code: 1 | 2 | 3 | 4,
    message: string,
  ) {
    super(message);
  }
}

function readJsonFile(path: string, what: string): unknown {
  if (!existsSync(path)) throw new CliError(2, `${what} not found: ${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new CliError(2, `${what} is not valid JSON: ${path} (${String(e).split("\n")[0]})`);
  }
}

function writeOutputs(outDir: string, report: unknown, html: string): void {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(outDir, "index.html"), html);
}

// ---------- lazily loaded heavy modules (packaging friendliness) ----------
async function loadRunner() {
  return await import("@accessiblemcp/runner");
}
async function loadBrowser() {
  return await import("@accessiblemcp/browser");
}

// ---------- exit-code evaluation for `run` (spec §6) ----------
function evaluateRunExit(
  report: import("@accessiblemcp/contracts").Report,
  failOn: "discrepancy" | "review" | "never",
): number {
  const unsupported = ["unsupported", "access_denied", "registration_pending", "timed_out", "failed"].includes(
    report.adapter.status,
  );
  const insufficient = report.findings.filter((f) => f.rawResult === "insufficient_evidence");
  if (insufficient.length > 0 || unsupported) return 3;
  const unwaivedAdvantage = report.findings.filter(
    (f) => (f.result === "agent_advantage" || f.result === "human_advantage"),
  );
  const sharedFailures = report.findings.filter((f) => f.sharedFailure);
  const unresolvedReview = report.findings.filter((f) => f.result === "needs_review");
  if (failOn === "never") return 0;
  if (unwaivedAdvantage.length > 0 || sharedFailures.length > 0) return 1;
  if (failOn === "review" && unresolvedReview.length > 0) return 1;
  return 0;
}

const HELP = `Human-Equivalent Interfaces (HEI) — WebMCP benchmark

Usage: hei-web <command> [options]
Browser options: --browser-path PATH --launch-arg=--enable-features=WebMCP

Commands:
  --version                     print version
  doctor [--json]               check browser discovery, launch, API support, adapters
  validate <mapping.json>       validate a mapping offline (never loads a URL)
  benchmark serve [--port N]    serve the bundled static demo on loopback
  benchmark run [--case AD-003 ...] [--adapter simulated|native] [--out DIR]
                                run both variants of selected cases against expectations
  compare-views <url> [--json] [--out DIR]  compare what people see with a Playwright AI snapshot
  inspect <url> [--json]        enumerate tool metadata and human controls (no actions)
  run <mapping.json> --base-url URL [--adapter A] [--inputs F] [--exceptions F]
      [--out DIR] [--headed] [--execute] [--allow-origin ORIGIN]
      [--fail-on discrepancy|review|never] [--browser-path P] [--json]
                                evaluate one reviewed mapping
  compare <before.json> <after.json> [--out DIR] [--fail-on discrepancy|never]
                                compare two saved reports offline
  report <report.json> [--format html|json|text] [--output FILE]
                                render a saved report offline

Exit codes: 0 ok · 1 policy/expectation failed · 2 invalid input or refused
execution · 3 coverage incomplete / adapter unsupported / incompatible · 4 internal error.

Replay policy: active interactions (tool calls, clicks, key presses, fills,
file attachments) require explicit --execute AND an exact --allow-origin equal
to the origin of --base-url. The simulated adapter only runs against the
bundled benchmark (local handshake). All tool calls are treated as potentially
consequential regardless of hints.`;

// ---------- commands ----------
async function cmdDoctor(args: Args): Promise<number> {
  const { chromium } = await import("playwright");
  const checks: { id: string; ok: boolean; detail: string; resolution?: string | undefined }[] = [];

  checks.push({
    id: "node",
    ok: true,
    detail: `Node ${process.version} (engines: >=24 <25)`,
  });

  const browserPath = flag(args, "browser-path");
  let browser;
  try {
    browser = await chromium.launch({
      args: flag(args, "launch-arg")?.split(" ") ?? [],
      ...(browserPath ? { executablePath: browserPath } : {}),
    });
    checks.push({ id: "browser-launch", ok: true, detail: `${browser.version()}${browserPath ? ` (override: ${browserPath})` : ""}` });
  } catch (e) {
    checks.push({
      id: "browser-launch",
      ok: false,
      detail: String(e).split("\n")[0]!,
      resolution: browserPath
        ? "check --browser-path points at a compatible Chrome/Chromium executable"
        : "run `pnpm exec playwright install chromium` (or pass --browser-path)",
    });
  }

  if (browser) {
    // Bundled local probe: a loopback page that carries the benchmark marker.
    const probeHtml = `<!doctype html><html><head><meta charset="utf-8"><title>probe</title></head><body>
<script>window.__accessiblemcpBenchmark = { name: "accessiblemcp-benchmark", schemaVersion: "1.0.0" };</script>
</body></html>`;
    const serverModule = await loadRunner();
    const tmp = mkdtempSync(join(tmpdir(), "hei-doctor-"));
    writeFileSync(join(tmp, "index.html"), probeHtml);
    const server = await serverModule.serveBenchmark(tmp, 0);
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(server.url + "/");
      const probe = await loadBrowser();
      const facts = await page.evaluate<{
        secureContext: boolean;
        locations: { document: boolean; navigator: boolean };
        methods: { registerTool: boolean; getTools: boolean; executeTool: boolean };
        accessError: string | null;
      }>(probe.probePageScript as never);
      checks.push({
        id: "webmcp-probe",
        ok: facts.methods.getTools && facts.methods.executeTool,
        detail: `secure=${facts.secureContext} document=${facts.locations.document} navigator=${facts.locations.navigator} registerTool=${facts.methods.registerTool} getTools=${facts.methods.getTools} executeTool=${facts.methods.executeTool}`,
        resolution:
          facts.methods.getTools && facts.methods.executeTool
            ? undefined
            : "native WebMCP not exposed; Chromium 160 needs --enable-features=WebMCP. Simulated adapter remains available for the bundled benchmark.",
      });
      const sim = await new probe.SimulatedAdapter(page as never).collect();
      checks.push({
        id: "simulated-adapter",
        ok: sim.status === "supported_zero_tools",
        detail: `handshake ${sim.status === "supported_zero_tools" ? "verified" : "FAILED"}`,
        resolution: sim.status === "supported_zero_tools" ? undefined : "benchmark marker missing from the bundled probe page",
      });
    } finally {
      await server.close();
      rmSync(tmp, { recursive: true, force: true });
    }
    await browser.close();
  } else {
    checks.push({ id: "webmcp-probe", ok: false, detail: "skipped (no browser)", resolution: "fix browser-launch first" });
    checks.push({ id: "simulated-adapter", ok: false, detail: "skipped (no browser)", resolution: "fix browser-launch first" });
  }

  if (hasFlag(args, "json")) {
    emitJson({ schemaVersion: "1.0.0", checks });
  } else {
    for (const c of checks) {
      out(`${c.ok ? "ok  " : "FAIL"} ${c.id.padEnd(18)} ${c.detail}`);
      if (!c.ok && c.resolution) out(`     resolution: ${c.resolution}`);
    }
  }
  return checks.every((c) => c.ok) ? 0 : 3;
}

async function cmdValidate(args: Args): Promise<number> {
  const file = args._[1];
  if (!file) throw new CliError(2, "usage: hei-web validate <mapping.json>");
  if (!existsSync(file)) throw new CliError(2, `mapping not found: ${file}`);
  const text = readFileSync(file, "utf8");
  const contracts = await import("@accessiblemcp/contracts");
  const problems = contracts.checkImportLimits(text);
  if (problems.length > 0) throw new CliError(2, problems.join("; "));
  const result = (await contracts.makeValidator()).validateMapping(JSON.parse(text));
  if (!result.valid) {
    for (const i of result.issues) err(`${i.pointer}: ${i.message} — correction: ${i.correction}`);
    throw new CliError(2, `invalid mapping: ${result.issues.length} issue(s)`);
  }
  if (hasFlag(args, "json")) {
    emitJson({ valid: true, file: resolve(file) });
  } else {
    out(`valid mapping: ${resolve(file)}`);
  }
  return 0;
}

async function cmdBenchmarkServe(args: Args): Promise<number> {
  const runner = await loadRunner();
  const port = Number(flag(args, "port") ?? 4173);
  const server = await runner.serveBenchmark(join(ROOT, "apps/benchmark/public"), port);
  out(`Serving the bundled benchmark at ${server.url}`);
  out("Press Ctrl+C to stop.");
  await new Promise<void>((resolvePromise) => {
    const stop = () => {
      void server.close().then(() => resolvePromise());
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
  return 0;
}

async function cmdBenchmarkRun(args: Args): Promise<number> {
  const runner = await loadRunner();
  const adapter = (flag(args, "adapter") ?? "simulated") as "native" | "simulated";
  if (adapter !== "simulated" && adapter !== "native") throw new CliError(2, `--adapter must be simulated or native`);
  const cases = flag(args, "case")
    ? flag(args, "case")!.split(",").map((s) => s.trim())
    : undefined;
  if (hasFlag(args, "case") && (!cases || cases.some(id => !/^AD-\d{3}$/.test(id) || !existsSync(join(ROOT, "cases", id, "mapping.json"))))) {
    throw new CliError(2, "unknown benchmark case (example: --case AD-003)");
  }
  const executablePath = flag(args, "browser-path");
  const launchArgs = flag(args, "launch-arg")?.split(" ");
  const outDir = flag(args, "out") ?? join(process.cwd(), "artifacts", "suite");
  let result;
  try {
    result = await runner.runSuite({
      casesRoot: join(ROOT, "cases"),
      publicRoot: join(ROOT, "apps/benchmark/public"),
      outDir,
      adapter,
      ...(cases ? { cases } : {}),
      ...(executablePath ? { executablePath } : {}),
      ...(launchArgs ? { launchArgs } : {}),
      log: hasFlag(args, "json") ? () => {} : (l) => out(l),
    });
  } catch (e) {
    if (/Executable doesn't exist|browserType.launch|browser/i.test(String(e))) {
      throw new CliError(3, `browser unavailable: ${String(e).split("\n")[0]}`);
    }
    throw e;
  }
  if (hasFlag(args, "json")) {
    emitJson({ adapter, total: result.total, failures: result.failures, manifest: result.manifestPath });
  }
  if (result.failures > 0) return 1;
  if (!hasFlag(args, "json")) out(`benchmark OK: ${result.total} primary assertions matched expected outcomes`);
  return 0;
}

async function cmdInspect(args: Args): Promise<number> {
  const url = args._[1];
  if (!url) throw new CliError(2, "usage: hei-web inspect <url> [--json]");
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new CliError(2, `not a URL: ${url}`);
  }
  const views = args._[0] === "compare-views";
  if (views && (!["http:","https:"].includes(target.protocol) || target.username || target.password))
    throw new CliError(2, "Choose an HTTP or HTTPS page without credentials.");
  if (views && hasFlag(args,"out") && !flag(args,"out")) throw new CliError(2,"Specify a directory after --out.");
  const { chromium } = await import("playwright");
  const browserPath = flag(args, "browser-path");
  const launchArgs = flag(args, "launch-arg")?.split(" ") ?? [];
  let browser;
  try {
    browser = await chromium.launch({ ...(browserPath ? { executablePath: browserPath } : {}), args: launchArgs });
  } catch (e) {
    throw new CliError(3, `browser unavailable: ${String(e).split("\n")[0]}`);
  }
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(250); // bounded readiness for enumeration only
    const probe = await loadBrowser();
    if (views) {
      // Late content changes what each view holds; wait briefly for the network to settle.
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      const report = await probe.compareViews(page);
      const dir = flag(args,"out");
      if (dir) {
        const {viewReport} = await import("./views.js");
        writeOutputs(dir, report, viewReport(report));
      }
      if (hasFlag(args,"json")) emitJson(report);
      else {
        out(report.origin+" · "+report.rows.length+" of "+report.total+" items");
        out(report.source);
        out("Page text | Standard snapshot | AI snapshot | Review");
        for (const item of report.rows) {
          out(JSON.stringify([item.visible, item.accessibility?.name ?? null, item.agent?.name ?? null, item.review]));
        }
        out(report.limitations);
        const t = report.text;
        out("");
        out("Text only in the agent snapshot ("+t.agentOnly.length+")");
        for (const x of t.agentOnly) out(JSON.stringify([x.text, x.reason, ...(x.mentionsSoftware ? ["mentions AI or agents"] : [])]));
        out("Text people see that the agent snapshot lacks ("+t.peopleOnly.length+")");
        for (const x of t.peopleOnly) out(JSON.stringify([x.text, x.reason]));
        out("Text people see that the accessibility tree lacks ("+t.hiddenFromAssistiveTech.length+")");
        for (const x of t.hiddenFromAssistiveTech) out(JSON.stringify([x.text, x.reason]));
        out("Images and canvases without a text alternative ("+t.visualOnly.length+")");
        for (const x of t.visualOnly) out(JSON.stringify([x.kind, Math.round(x.box.x)+", "+Math.round(x.box.y)+" px", x.box.width+"×"+x.box.height, x.alternative === "fallback" ? "canvas fallback content only" : "no text alternative"]));
        out(report.textLimitations);
        if (dir) out("Saved "+join(dir,"index.html")+" and report.json");
      }
      return 0;
    }
    const adapter = flag(args, "adapter") === "simulated"
      ? new probe.SimulatedAdapter(page as never)
      : new probe.NativeAdapter(page as never);
    const obs = await adapter.collect();
    const result = await probe.inspectPage(page as never, obs);
    if (hasFlag(args, "json")) {
      emitJson(result);
    } else {
      out(`inspected: ${result.title} (${result.url})`);
      out(`adapter: ${result.adapter.type} [${result.adapter.status}]${obs.apiLocation ? ` api at ${obs.apiLocation}` : ""}`);
      out(`tools (${result.tools.length}):`);
      for (const t of result.tools) out(`  - ${t.name}: ${t.description}`);
      out(`controls (${result.controls.length}):`);
      for (const c of result.controls) out(`  - [${c.role}] ${c.name}${c.context ? ` (${c.context})` : ""}`);
      out("limitations:");
      for (const l of result.limitations) out(`  - ${l}`);
      out("No tools were invoked and no forms were acted on. No parity verdict follows from an inventory.");
    }
    return 0;
  } finally {
    await browser.close();
  }
}

/** Active interactions require explicit --execute + exact --allow-origin. */
function enforceReplayPolicy(
  mapping: import("@accessiblemcp/contracts").Mapping,
  baseUrl: string,
  args: Args,
): void {
  const origin = new URL(baseUrl).origin;
  if (!["http:", "https:"].includes(new URL(baseUrl).protocol) || new URL(mapping.path, baseUrl).origin !== origin) {
    throw new CliError(2, "mapping path must stay on the HTTP(S) base origin");
  }
  const hasActiveHumanOps = mapping.human.steps.some((s) =>
    ["click", "press", "fill", "select", "attach"].includes(s.op),
  );
  const hasActiveAgentCalls = mapping.checks.some((c) => ["R01", "R02", "R05", "R06", "R07", "R08"].includes(c.rule));
  const active = hasActiveHumanOps || hasActiveAgentCalls;
  const allowOrigin = flag(args, "allow-origin");
  if (mapping.origin && new URL(mapping.origin).origin !== origin) {
    throw new CliError(
      2,
      `mapping is bound to origin ${new URL(mapping.origin).origin} but --base-url is ${origin}. Rebind through a reviewed edit (spec §7) instead of silently switching origins.`,
    );
  }
  if (!active) return;
  if (!hasFlag(args, "execute")) {
    throw new CliError(
      2,
      `refused: this mapping performs active interactions (tool calls and/or control actions). Re-run with --execute and --allow-origin ${origin}. All tool calls are treated as potentially consequential.`,
    );
  }
  if (!allowOrigin || allowOrigin !== origin) {
    throw new CliError(2, `--allow-origin must exactly match the --base-url origin (${origin}); got ${allowOrigin ?? "none"}`);
  }
}

async function cmdRun(args: Args): Promise<number> {
  const file = args._[1];
  const baseUrl = flag(args, "base-url");
  if (!file || !baseUrl) throw new CliError(2, "usage: hei-web run <mapping.json> --base-url URL [options]");
  if (!existsSync(file)) throw new CliError(2, `mapping not found: ${file}`);
  const mappingText = readFileSync(file, "utf8");
  const contracts = await import("@accessiblemcp/contracts");
  const problems = contracts.checkImportLimits(mappingText);
  if (problems.length > 0) throw new CliError(2, problems.join("; "));
  let mappingRaw: unknown;
  try {
    mappingRaw = JSON.parse(mappingText);
  } catch {
    throw new CliError(2, "mapping is not valid JSON");
  }
  const validation = (await contracts.makeValidator()).validateMapping(mappingRaw);
  if (!validation.valid) {
    for (const i of validation.issues) err(`${i.pointer}: ${i.message} — correction: ${i.correction}`);
    throw new CliError(2, `invalid mapping: ${validation.issues.length} issue(s)`);
  }
  const mapping = mappingRaw as import("@accessiblemcp/contracts").Mapping;
  let target: URL;
  try {
    target = new URL(baseUrl);
  } catch {
    throw new CliError(2, `not a URL: ${baseUrl}`);
  }
  enforceReplayPolicy(mapping, baseUrl, args);

  const inputsPath = flag(args, "inputs");
  let inputs: Record<string, unknown> = {};
  if (inputsPath) {
    if (!existsSync(inputsPath)) throw new CliError(2, "inputs file not found");
    const abs = realpathSync(inputsPath);
    const mappingDir = dirname(realpathSync(file));
    if (dirname(abs) !== mappingDir && !abs.startsWith(mappingDir + "/")) {
      throw new CliError(2, `refused: --inputs file ${abs} is outside the mapping's directory ${mappingDir} (out-of-scope input files are refused)`);
    }
    inputs = readJsonFile(abs, "inputs file") as Record<string, unknown>;
  }

  let exceptions: import("@accessiblemcp/contracts").ReviewedException[] = [];
  const exceptionsPath = flag(args, "exceptions");
  if (exceptionsPath) {
    const raw = readJsonFile(resolve(exceptionsPath), "exceptions file");
    if (!Array.isArray(raw)) throw new CliError(2, "exceptions file must be an array");
    const v = await contracts.makeValidator();
    for (const item of raw) {
      const r = v.validateException(item);
      if (!r.valid) {
        for (const i of r.issues) err(`${i.pointer}: ${i.message} — correction: ${i.correction}`);
        throw new CliError(2, "invalid exception entry");
      }
    }
    exceptions = raw as import("@accessiblemcp/contracts").ReviewedException[];
  }

  const runner = await loadRunner();
  const adapter = (flag(args, "adapter") ?? "native") as "native" | "simulated";
  if (adapter !== "native" && adapter !== "simulated") throw new CliError(2, `--adapter must be simulated or native`);
  const failOn = (flag(args, "fail-on") ?? "discrepancy") as "discrepancy" | "review" | "never";
  if (!["discrepancy", "review", "never"].includes(failOn)) throw new CliError(2, `--fail-on must be discrepancy, review, or never`);
  const browserPath = flag(args, "browser-path");
  const launchArgs = flag(args, "launch-arg")?.split(" ") ?? (adapter === "native" ? ["--enable-features=WebMCP"] : []);

  let report;
  try {
    ({ report } = await runner.runMapping({
      mapping,
      mappingRaw,
      mappingText,
      baseUrl: target.toString(),
      adapter,
      inputs,
      exceptions,
      headed: hasFlag(args, "headed"),
      launchArgs,
      ...(browserPath ? { executablePath: browserPath } : {}),
    }));
  } catch (e) {
    if (e instanceof runner.RunRefusal) throw new CliError(2, e.message);
    if (/Executable doesn't exist|Failed to launch/i.test(String(e))) {
      throw new CliError(3, `browser unavailable: ${String(e).split("\n")[0]}`);
    }
    throw e;
  }

  const reports = await import("@accessiblemcp/reports");
  const outDir = flag(args, "out");
  if (outDir) {
    writeOutputs(resolve(outDir), report, reports.renderHtml(report));
  }
  if (hasFlag(args, "json")) {
    emitJson({ exit: evaluateRunExit(report, failOn), report: outDir ? undefined : report });
  } else {
    out(reports.renderText(report));
  }
  return evaluateRunExit(report, failOn);
}

async function cmdCompare(args: Args): Promise<number> {
  const [beforePath, afterPath] = [args._[1], args._[2]];
  if (!beforePath || !afterPath) throw new CliError(2, "usage: hei-web compare <before.json> <after.json> [--out DIR]");
  const contracts = await import("@accessiblemcp/contracts");
  const engine = await import("@accessiblemcp/engine");
  const reports = await import("@accessiblemcp/reports");
  const before = readJsonFile(beforePath, "before report") as import("@accessiblemcp/contracts").Report;
  const after = readJsonFile(afterPath, "after report") as import("@accessiblemcp/contracts").Report;
  for (const [label, r] of [
    ["before", before],
    ["after", after],
  ] as const) {
    if (typeof r !== "object" || r === null || !("findings" in r) || !("runId" in r)) {
      throw new CliError(2, `${label} file is not an AccessibleMCP report`);
    }
    if (r.schemaVersion?.split(".")[0] !== contracts.SCHEMA_VERSION.split(".")[0]) {
      throw new CliError(2, `${label} report schemaVersion ${r.schemaVersion} is unsupported (major ${contracts.SCHEMA_VERSION})`);
    }
  }
  const comparison = engine.compareReports(before, after);
  const incompat = (comparison as { incompatibilities?: string[] }).incompatibilities ?? [];
  const outDir = resolve(flag(args, "out") ?? join(process.cwd(), "artifacts", "diff"));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "comparison.json"), JSON.stringify(comparison, null, 2));
  writeFileSync(join(outDir, "index.html"), reports.renderComparisonHtml(comparison));
  if (hasFlag(args, "json")) {
    emitJson({ comparison: join(outDir, "comparison.json"), html: join(outDir, "index.html"), incompatibilities: incompat });
  } else {
    out(`wrote ${join(outDir, "comparison.json")} and ${join(outDir, "index.html")}`);
    for (const e of comparison.entries) out(`  ${e.classification.padEnd(20)} ${e.key}`);
  }
  if (incompat.length > 0) return 3;
  const failOn = flag(args, "fail-on") ?? "discrepancy";
  if (failOn === "never") return 0;
  // Fail on new confirmed discrepancies or shared failures.
  const newDiscrepancy = comparison.entries.filter(
    (e) =>
      e.classification === "new" &&
      e.after !== null &&
      (e.after === "agent_advantage" || e.after === "human_advantage"),
  );
  const afterShared = after.findings.filter((f) => f.sharedFailure);
  if (newDiscrepancy.length > 0 || afterShared.length > 0) return 1;
  return 0;
}

async function cmdReport(args: Args): Promise<number> {
  const file = args._[1];
  if (!file) throw new CliError(2, "usage: hei-web report <report.json> [--format html|json|text] [--output FILE]");
  const report = readJsonFile(file, "report") as import("@accessiblemcp/contracts").Report;
  if (typeof report !== "object" || report === null || !("findings" in report)) {
    throw new CliError(2, "not an AccessibleMCP report");
  }
  const format = (flag(args, "format") ?? "text") as "html" | "json" | "text";
  if (!["html", "json", "text"].includes(format)) throw new CliError(2, `--format must be html, json, or text`);
  const reports = await import("@accessiblemcp/reports");
  const rendered =
    format === "html" ? reports.renderHtml(report) : format === "json" ? JSON.stringify(report, null, 2) : reports.renderText(report);
  const output = flag(args, "output");
  if (output) {
    mkdirSync(dirname(resolve(output)), { recursive: true });
    writeFileSync(resolve(output), rendered);
    out(`wrote ${resolve(output)}`);
  } else {
    out(rendered);
  }
  return 0;
}

// ---------- main ----------
async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] ?? (hasFlag(args, "version") ? "--version" : undefined);

  if (!command || command === "help" || hasFlag(args, "help")) {
    out(HELP);
    return !command && !hasFlag(args, "help") ? 2 : 0;
  }
  if (command === "--version" || command === "version") {
    out(`hei-web ${VERSION}`);
    out(`schema ${(await import("@accessiblemcp/contracts")).SCHEMA_VERSION} · rule set ${(await import("@accessiblemcp/contracts")).RULE_SET_VERSION}`);
    return 0;
  }

  switch (command) {
    case "doctor":
      return await cmdDoctor(args);
    case "validate":
      return await cmdValidate(args);
    case "benchmark":
      if (args._[1] === "serve") return await cmdBenchmarkServe(args);
      if (args._[1] === "run") return await cmdBenchmarkRun(args);
      throw new CliError(2, "usage: hei-web benchmark serve|run");
    case "compare-views":
    case "inspect":
      return await cmdInspect(args);
    case "run":
      return await cmdRun(args);
    case "compare":
      return await cmdCompare(args);
    case "report":
      return await cmdReport(args);
    default:
      err(`unknown command: ${command}`);
      err(HELP);
      return 2;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    if (e instanceof CliError) {
      err(`error: ${e.message}`);
      process.exitCode = e.code;
      return;
    }
    err(`internal error: ${String(e && (e as Error).stack ? (e as Error).stack : e)}`);
    process.exitCode = 4;
  },
);
