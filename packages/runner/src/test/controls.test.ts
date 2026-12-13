import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Mapping, ReviewedException } from "@accessiblemcp/contracts";
import { serveBenchmark } from "../server.js";
import { runMapping } from "../runner.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const PUBLIC_ROOT = join(REPO_ROOT, "apps/benchmark/public");
const CASE_DIR = join(REPO_ROOT, "cases/AD-003");
const ADAPTER = "simulated";

function loadAd003(): { mapping: Mapping; mappingRaw: unknown; mappingText: string } {
  const mappingText = readFileSync(join(CASE_DIR, "mapping.json"), "utf8");
  return { mapping: JSON.parse(mappingText) as Mapping, mappingRaw: JSON.parse(mappingText), mappingText };
}

async function withServer<T>(fn: (url: string) => Promise<T>): Promise<T> {
  const server = await serveBenchmark(PUBLIC_ROOT);
  try {
    return await fn(server.url);
  } finally {
    await server.close();
  }
}

test("C2 control: an EXPIRED exception does not waive the finding", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadAd003();
  const exceptions: ReviewedException[] = [
    {
      key: "benefits.monthly-income/gross-income/before-entry",
      rawResult: "agent_advantage",
      scope: "declared field group before entry",
      reason: "expired yesterday",
      reviewer: "ron",
      reviewedDate: "2026-11-01T00:00:00Z",
      expiryDate: "2026-12-12",
    },
  ];
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: ADAPTER, exceptions,
    });
    const f = report.findings[0]!;
    assert.equal(f.result, "agent_advantage"); // raw result resurfaces
    assert.equal(f.rawResult, "agent_advantage");
  });
});

test("C6 control: both paths missing guidance is needs_review + shared failure", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadAd003();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: ADAPTER,
      beforeGoto: async (page) => {
        await page.addInitScript(() => {
          let tools: { inputSchema: { properties: { income: { description: string } } } }[] | undefined;
          Object.defineProperty(window, "__accessiblemcpFixtureTools", {
            get: () => tools,
            set: (v: typeof tools) => {
              tools = v;
              if (tools?.[0]) tools[0].inputSchema.properties.income.description = ""; // no guidance on either path
            },
            configurable: true,
          });
        });
      },
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "needs_review");
    assert.equal(f.result, "needs_review");
    assert.equal(f.reason, "both_missing");
    assert.equal(f.sharedFailure, true);
  });
});

test("C8 control: unequal units (5 MB vs 5 MiB) flip the verdict — independent change, changed verdict", { timeout: 60000 }, async () => {
  const caseDir = join(REPO_ROOT, "cases/AD-004");
  const mappingText = readFileSync(join(caseDir, "mapping.json"), "utf8");
  const inputs = JSON.parse(readFileSync(join(caseDir, "inputs.json"), "utf8"));
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping: JSON.parse(mappingText) as Mapping,
      mappingRaw: JSON.parse(mappingText),
      mappingText,
      baseUrl: `${url}/cases/AD-004/fixed/`,
      adapter: ADAPTER,
      inputs,
      beforeGoto: async (page) => {
        await page.route("**/cases/AD-004/fixed/", async (route) => {
          const response = await route.fetch();
          const body = (await response.text()).replace("5,242,880 bytes (5 MiB)", "5 MB");
          await route.fulfill({ response, body });
        });
      },
    });
    const f = report.findings[0]!;
    // Human guidance now states a different limit → the requirement fails →
    // the verdict must change from equivalent to agent_advantage.
    assert.equal(f.rawResult, "agent_advantage");
    assert.equal(f.reason, "missing_human_r04_support");
  });
});

test("C1 control: reviewed staff-only action is excluded with a named reason", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadAd003();
  const staffOnly: Mapping = structuredClone(mapping);
  staffOnly.checks[0]!.applicability = { roles: ["staff"] };
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping: staffOnly, mappingRaw: staffOnly, mappingText: JSON.stringify(staffOnly),
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: ADAPTER,
    });
    assert.equal(report.findings.length, 0);
    assert.equal(report.exclusions.length, 1);
    assert.match(report.exclusions[0]!.reason, /staff-only/);
    assert.equal(report.coverage.excluded, 1);
  });
});

test("C10 control: site with zero tools is supported_zero_tools and cannot produce agent evidence", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadAd003();
  await withServer(async (url) => {
    const first = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/controls/zero-tools/`,
      adapter: ADAPTER,
    });
    assert.equal(first.report.adapter.status, "supported_zero_tools");
    const f = first.report.findings[0]!;
    assert.equal(f.rawResult, "insufficient_evidence");
    assert.equal(f.agent.state, "unknown");
    assert.ok(first.report.diagnostics.some((d) => d.includes("tool not enumerated")));
    // Unchanged control, rerun: same verdict (false-positive guard).
    const second = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/controls/zero-tools/`,
      adapter: ADAPTER,
    });
    assert.equal(second.report.findings[0]!.rawResult, "insufficient_evidence");
  });
});
