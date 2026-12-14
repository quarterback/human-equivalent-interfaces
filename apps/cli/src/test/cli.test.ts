import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { Report } from "@accessiblemcp/contracts";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const CLI = join(REPO_ROOT, "apps/cli/dist/cli.js");
const WORK = join(REPO_ROOT, "artifacts/cli-tests");

function runCli(args: string[], opts: { timeout?: number } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("node", [CLI, ...args], { cwd: REPO_ROOT });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`CLI timed out: ${args.join(" ")}`));
    }, opts.timeout ?? 90_000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? 4, stdout, stderr });
    });
  });
}

test("exit matrix: validate", { timeout: 120000 }, async () => {
  mkdirSync(WORK, { recursive: true });
  const ok = await runCli(["validate", "cases/AD-003/mapping.json"]);
  assert.equal(ok.code, 0);
  writeFileSync(join(WORK, "bad.json"), JSON.stringify({ schemaVersion: "1.0.0", id: "x" }));
  const bad = await runCli(["validate", join(WORK, "bad.json")]);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /correction/);
  const missing = await runCli(["validate", "cases/NOPE/mapping.json"]);
  assert.equal(missing.code, 2);
});

test("exit matrix: run policies", { timeout: 240000 }, async () => {
  // Start a server for these tests.
  const { serveBenchmark } = await import("@accessiblemcp/runner");
  const server = await serveBenchmark(join(REPO_ROOT, "apps/benchmark/public"), 0);
  try {
    const base = (variant: string) => `--base-url=${server.url}/cases/AD-003/${variant}/`;
    const broken = await runCli([
      "run", "cases/AD-003/mapping.json", base("broken"), "--adapter=simulated",
      "--out", join(WORK, "before"),
    ]);
    assert.equal(broken.code, 1); // unwaived agent advantage under default fail-on
    const never = await runCli([
      "run", "cases/AD-003/mapping.json", base("broken"), "--adapter=simulated", "--fail-on=never",
    ]);
    assert.equal(never.code, 0);
    const fixed = await runCli([
      "run", "cases/AD-003/mapping.json", base("fixed"), "--adapter=simulated", "--fail-on=review",
    ]);
    assert.equal(fixed.code, 0);
    // reports written for each --out run
    const report = JSON.parse(readFileSync(join(WORK, "before/report.json"), "utf8"));
    assert.equal(report.findings[0].rawResult, "agent_advantage");
    assert.ok(readFileSync(join(WORK, "before/index.html"), "utf8").includes("Counts by outcome"));
  } finally {
    await server.close();
  }
});

test("replay policy: refusals and required-evidence exit 3", { timeout: 240000 }, async () => {
  const { serveBenchmark } = await import("@accessiblemcp/runner");
  const server = await serveBenchmark(join(REPO_ROOT, "apps/benchmark/public"), 0);
  try {
    const ad5 = `${server.url}/cases/AD-005/fixed/`;
    const refused = await runCli(["run", "cases/AD-005/mapping.json", `--base-url=${ad5}`, "--adapter=simulated"]);
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, /refused/);
    const wrongOrigin = await runCli([
      "run", "cases/AD-005/mapping.json", `--base-url=${ad5}`, "--adapter=simulated",
      "--execute", `--allow-origin=${server.url}`, // origin includes port; mismatched case handled below
    ]);
    // exact origin match: server.url IS the origin here, so this one passes policy
    assert.equal(wrongOrigin.code, 0);
    const badOrigin = await runCli([
      "run", "cases/AD-005/mapping.json", `--base-url=${ad5}`, "--adapter=simulated",
      "--execute", "--allow-origin=https://example.com",
    ]);
    assert.equal(badOrigin.code, 2);
    // out-of-scope inputs refused
    mkdirSync(join(WORK, "elsewhere"), { recursive: true });
    writeFileSync(join(WORK, "elsewhere/inputs.json"), "{}");
    const oos = await runCli([
      "run", "cases/AD-003/mapping.json", `--base-url=${server.url}/cases/AD-003/broken/`,
      "--adapter=simulated", `--inputs=${join(WORK, "elsewhere/inputs.json")}`,
    ]);
    assert.equal(oos.code, 2);
    assert.match(oos.stderr, /outside the mapping/);
    // stale locator -> insufficient evidence -> exit 3 even with --fail-on never
    const mapping = JSON.parse(readFileSync(join(REPO_ROOT, "cases/AD-003/mapping.json"), "utf8"));
    mapping.human.targets["amount"] = { css: "#gone" };
    writeFileSync(join(WORK, "stale.json"), JSON.stringify(mapping));
    const stale = await runCli([
      "run", join(WORK, "stale.json"), `--base-url=${server.url}/cases/AD-003/broken/`,
      "--adapter=simulated", "--fail-on=never",
    ]);
    assert.equal(stale.code, 3);
    // native without flag on this Chromium -> unsupported -> exit 3
    const nativeNoFlag = await runCli([
      "run", "cases/AD-003/mapping.json", `--base-url=${server.url}/cases/AD-003/broken/`,
      "--adapter=native", "--launch-arg=--disable-features=WebMCP",
    ]);
    assert.equal(nativeNoFlag.code, 3);
  } finally {
    await server.close();
  }
});

test("compare: resolved passes, regression fails, incompatible exits 3, absent check is never resolved", { timeout: 120000 }, async () => {
  mkdirSync(WORK, { recursive: true });
  const before: Report = {
    schemaVersion: "1.0.0", engineVersion: "0.1.0", ruleSetVersion: "1.0.0",
    runId: "r1", startedAt: "2026-12-13T00:00:00Z",
    environment: { browserBuild: "t", platform: "t" },
    adapter: { type: "simulated", status: "supported_zero_tools", probe: null },
    mappingDigest: "d", mappingId: "m", scope: "s", role: "applicant", locale: "en-US",
    coverage: { total: 1, evaluated: 1, excluded: 0 },
    findings: [{
      key: "m/c/1", rule: "R03" as const, ruleVersion: "1.0.0", rawResult: "agent_advantage" as const, result: "agent_advantage" as const,
      sharedFailure: false, reason: "r", human: { state: "absent" as const, evidence: [] }, agent: { state: "present" as const, evidence: [] }, scope: "s",
    }],
    exclusions: [], diagnostics: [], evidenceIndex: {},
  };
  const after = structuredClone(before);
  after.runId = "r2";
  after.findings[0] = { ...{
      key: "m/c/1", rule: "R03" as const, ruleVersion: "1.0.0", rawResult: "agent_advantage" as const, result: "agent_advantage" as const,
      sharedFailure: false, reason: "r", human: { state: "absent" as const, evidence: [] }, agent: { state: "present" as const, evidence: [] }, scope: "s",
    }, rawResult: "equivalent" as const, result: "equivalent" as const, human: { state: "present" as const, evidence: [] } } as Report["findings"][number];
  writeFileSync(join(WORK, "cmp-before.json"), JSON.stringify(before));
  writeFileSync(join(WORK, "cmp-after.json"), JSON.stringify(after));
  const resolved = await runCli(["compare", join(WORK, "cmp-before.json"), join(WORK, "cmp-after.json"), "--out", join(WORK, "diff")]);
  assert.equal(resolved.code, 0);

  const regression = structuredClone(after);
  regression.runId = "r3";
  regression.findings[0] = { ...{
      key: "m/c/1", rule: "R03" as const, ruleVersion: "1.0.0", rawResult: "agent_advantage" as const, result: "agent_advantage" as const,
      sharedFailure: false, reason: "r", human: { state: "absent" as const, evidence: [] }, agent: { state: "present" as const, evidence: [] }, scope: "s",
    }, rawResult: "agent_advantage" as const, result: "agent_advantage" as const, sharedFailure: true, reason: "both_missing" } as Report["findings"][number];
  writeFileSync(join(WORK, "cmp-regress.json"), JSON.stringify(regression));
  const failed = await runCli(["compare", join(WORK, "cmp-after.json"), join(WORK, "cmp-regress.json"), "--out", join(WORK, "diff2")]);
  assert.equal(failed.code, 1); // new shared failure

  const disappeared = structuredClone(after);
  disappeared.runId = "r4";
  disappeared.findings = [];
  disappeared.coverage = { total: 0, evaluated: 0, excluded: 0 };
  writeFileSync(join(WORK, "cmp-empty.json"), JSON.stringify(disappeared));
  const gone = await runCli(["compare", join(WORK, "cmp-after.json"), join(WORK, "cmp-empty.json"), "--out", join(WORK, "diff3")]);
  assert.equal(gone.code, 0, "a disappeared check is missing coverage, not a new discrepancy");
  const cmp = JSON.parse(readFileSync(join(WORK, "diff3/comparison.json"), "utf8"));
  assert.equal(cmp.entries[0].classification, "missing_coverage");

  const roleChanged = structuredClone(after);
  roleChanged.runId = "r5";
  roleChanged.role = "admin";
  writeFileSync(join(WORK, "cmp-role.json"), JSON.stringify(roleChanged));
  const incompat = await runCli(["compare", join(WORK, "cmp-after.json"), join(WORK, "cmp-role.json"), "--out", join(WORK, "diff4")]);
  assert.equal(incompat.code, 3);
});

test("secrets canary: no seeded secret reaches reports or exports", { timeout: 240000 }, async () => {
  const { serveBenchmark } = await import("@accessiblemcp/runner");
  const server = await serveBenchmark(join(REPO_ROOT, "apps/benchmark/public"), 0);
  const CANARY = "SECRET-CANARY-7741";
  try {
    mkdirSync(join(REPO_ROOT, "cases/AD-003"), { recursive: true });
    const inputsPath = join(REPO_ROOT, "cases/AD-003/inputs-canary.json");
    writeFileSync(inputsPath, JSON.stringify({ income: 2400, canaryNote: CANARY }));
    const r = await runCli([
      "run", "cases/AD-003/mapping.json", `--base-url=${server.url}/cases/AD-003/broken/`,
      "--adapter=simulated", `--inputs=${inputsPath}`, "--out", join(WORK, "canary"), "--json",
    ]);
    assert.equal(r.code, 1); // broken variant yields an unwaived advantage (policy), not a leak
    assert.ok(!r.stdout.includes(CANARY), "canary must not appear in --json stdout");
    const reportText = readFileSync(join(WORK, "canary/report.json"), "utf8");
    assert.ok(!reportText.includes(CANARY), "canary must not appear in report.json");
    const html = readFileSync(join(WORK, "canary/index.html"), "utf8");
    assert.ok(!html.includes(CANARY), "canary must not appear in index.html");
  } finally {
    await server.close();
  }
});

test("report command renders offline from a copied JSON; no browser involved", { timeout: 120000 }, async () => {
  const src = join(WORK, "before/report.json");
  const r = await runCli(["report", src, "--format", "text"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /agent_advantage/);
  const rj = await runCli(["report", src, "--format", "json", "--output", join(WORK, "copy.json")]);
  assert.equal(rj.code, 0);
  const bad = await runCli(["report", join(WORK, "bad.json")]);
  assert.equal(bad.code, 2);
});

test("unknown command and --help", async () => {
  const help = await runCli(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Replay policy/);
  const unknown = await runCli(["frobnicate"]);
  assert.equal(unknown.code, 2);
});

test("benchmark honors browser overrides and emits one JSON document", { timeout: 60000 }, async () => {
  const dir = join(WORK, "benchmark-json");
  const args = ["benchmark", "run", "--case", "AD-003", "--adapter", "simulated", "--json", "--out", dir];
  const missing = await runCli([...args, "--browser-path", join(WORK, "no-such-browser")]);
  assert.equal(missing.code, 3);
  const actual = await runCli(args);
  assert.equal(actual.code, 0, actual.stderr);
  assert.equal(JSON.parse(actual.stdout).total, 2);
  const report = JSON.parse(readFileSync(join(dir, "AD-003/broken/report.json"), "utf8"));
  assert.equal(report.adapter.status, "supported");
  const invalid = await runCli(["benchmark", "run", "--case", "unknown"]);
  assert.equal(invalid.code, 2);
});

test("replay refuses mapping paths outside the selected origin", async () => {
  const mapping = JSON.parse(readFileSync(join(REPO_ROOT, "cases/AD-003/mapping.json"), "utf8"));
  mapping.path = "https://other.example/";
  const path = join(WORK, "wrong-origin.json");
  mkdirSync(WORK, { recursive: true });
  writeFileSync(path, JSON.stringify(mapping));
  const r = await runCli(["run", path, "--base-url", "https://example.org/"]);
  assert.equal(r.code, 2);
});
