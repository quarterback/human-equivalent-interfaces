import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Mapping, ReviewedException } from "@accessiblemcp/contracts";
import { serveBenchmark } from "../server.js";
import { runMapping } from "../runner.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const PUBLIC_ROOT = join(REPO_ROOT, "apps/benchmark/public");
const CASE_DIR = join(REPO_ROOT, "cases/AD-003");

function loadCase(): { mapping: Mapping; mappingRaw: unknown; mappingText: string } {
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

test("Gate 1: broken variant yields agent_advantage with the same mapping", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: "simulated",
    });
    assert.equal(report.findings.length, 1);
    const f = report.findings[0]!;
    assert.equal(f.rule, "R03");
    assert.equal(f.rawResult, "agent_advantage");
    assert.equal(f.result, "agent_advantage");
    assert.equal(f.reason, "missing_human_r03_support");
    assert.equal(f.sharedFailure, false);
    assert.equal(report.adapter.type, "simulated");
    assert.equal(report.findings[0]!.agent.state, "present");
    assert.equal(report.findings[0]!.human.state, "absent");
  });
});

test("Gate 1: fixed variant yields equivalent with the SAME mapping file", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/fixed/`,
      adapter: "simulated",
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "equivalent");
    assert.equal(f.result, "equivalent");
    assert.equal(f.reason, "both_paths_meet_requirement");
    assert.equal(f.sharedFailure, false);
    // Both channels carry evidence: visible guidance AND accessible description.
    const channels = Object.values(report.evidenceIndex).filter((e) => e.source === "human").map((e) => e.channel);
    assert.ok(channels.includes("visibleGuidance"));
    assert.ok(channels.includes("accessibleDescription"));
  });
});

test("Gate 1: valid paraphrase NOT on the reviewed list goes to review, never auto-pass", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: "simulated",
      beforeGoto: async (page) => {
        await page.addInitScript(() => {
          // Intercept the fixture's tool assignment: init scripts run before
          // page scripts, so mutating early would be overwritten.
          let tools: { inputSchema: { properties: { income: { description: string } } } }[] | undefined;
          Object.defineProperty(window, "__accessiblemcpFixtureTools", {
            get: () => tools,
            set: (v: typeof tools) => {
              tools = v;
              if (tools?.[0]) {
                // Conveys the same fact, but is not a reviewed phrase.
                tools[0].inputSchema.properties.income.description = "Enter your gross pay each month.";
              }
            },
            configurable: true,
          });
        });
      },
    });
    const f = report.findings[0]!;
    assert.equal(f.result, "needs_review");
    assert.equal(f.reason, "unrecognized_wording");
  });
});

test("Gate 1: missing WebMCP API on the native path yields insufficient_evidence, never a simulation fallback", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/fixed/`,
      adapter: "native",
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "insufficient_evidence");
    assert.equal(f.agent.state, "unknown");
    assert.equal(report.adapter.type, "native");
    assert.notEqual(report.adapter.status, "supported_zero_tools");
    // Native evidence recorded separately (decision 0001).
    assert.ok(report.adapter.probe);
  });
});

test("Gate 1: stale locator yields insufficient_evidence with a diagnostic", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  const stale: Mapping = structuredClone(mapping);
  stale.human.targets["amount"] = { css: "#does-not-exist" };
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping: stale, mappingRaw: stale, mappingText: JSON.stringify(stale),
      baseUrl: `${url}/cases/AD-003/fixed/`,
      adapter: "simulated",
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "insufficient_evidence");
    assert.equal(f.human.state, "unknown");
    assert.ok(report.diagnostics.some((d) => d.includes("stale locator")));
  });
});

test("Gate 1: an active reviewed exception converts to intentional_difference but keeps raw evidence", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  const exceptions: ReviewedException[] = [
    {
      key: "benefits.monthly-income/gross-income/before-entry",
      rawResult: "agent_advantage",
      scope: "declared field group before entry",
      reason: "backlog item AD3-111, fix scheduled before public launch",
      reviewer: "ron",
      reviewedDate: "2026-12-01T00:00:00Z",
      expiryDate: "2027-03-01",
    },
  ];
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/broken/`,
      adapter: "simulated",
      exceptions,
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "agent_advantage");
    assert.equal(f.result, "intentional_difference");
  });
});

test("Gate 1: reintroducing the defect flips the fixed variant back to agent_advantage (the regression test)", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  await withServer(async (url) => {
    const { report } = await runMapping({
      mapping, mappingRaw, mappingText,
      baseUrl: `${url}/cases/AD-003/fixed/`,
      adapter: "simulated",
      beforeGoto: async (page) => {
        await page.route("**/cases/AD-003/fixed/", async (route) => {
          const response = await route.fetch();
          let body = await response.text();
          // Intentionally reintroduce the defect: strip the instruction.
          body = body
            .replace(/<p id="income-instruction"[^>]*>.*?<\/p>/, "")
            .replace(/\s*aria-describedby="income-instruction"/, "");
          await route.fulfill({ response, body });
        });
      },
    });
    const f = report.findings[0]!;
    assert.equal(f.rawResult, "agent_advantage");
    assert.equal(f.reason, "missing_human_r03_support");
    // A CI job asserting fixed==equivalent would fail on this evidence.
    assert.notEqual(f.rawResult, "equivalent");
  });
});

test("Gate 1: evaluator isolation — renaming the fixture and changing only observed behavior changes the verdict", { timeout: 60000 }, async () => {
  const { mapping, mappingRaw, mappingText } = loadCase();
  const renamedRoot = join(PUBLIC_ROOT, "cases", "RENAMED-AD-003");
  rmSync(renamedRoot, { recursive: true, force: true });
  mkdirSync(join(renamedRoot, "renamed-broken"), { recursive: true });
  mkdirSync(join(renamedRoot, "renamed-flipped"), { recursive: true });
  const brokenHtml = readFileSync(join(PUBLIC_ROOT, "cases/AD-003/broken/index.html"), "utf8");
  const fixedHtml = readFileSync(join(PUBLIC_ROOT, "cases/AD-003/fixed/index.html"), "utf8");
  // Same defect, different fixture identity.
  writeFileSync(join(renamedRoot, "renamed-broken/index.html"), brokenHtml.replace("SYNTHETIC-CASE-003", "RENAMED-CASE-9"));
  // New difference, same mapping: the tool uses the SECOND reviewed phrase.
  // Observed behavior changed; the verdict must change without touching the mapping.
  const flipped = fixedHtml.replace(
    'description: "Enter gross monthly income before taxes.",',
    'description: "Enter your monthly pay before taxes.",',
  );
  assert.ok(flipped.includes("Enter your monthly pay before taxes."));
  writeFileSync(join(renamedRoot, "renamed-flipped/index.html"), flipped);

  try {
    await withServer(async (url) => {
      const renamed = await runMapping({
        mapping, mappingRaw, mappingText,
        baseUrl: `${url}/cases/RENAMED-AD-003/renamed-broken/`,
        adapter: "simulated",
      });
      assert.equal(renamed.report.findings[0]!.rawResult, "agent_advantage");

      const flippedReport = await runMapping({
        mapping, mappingRaw, mappingText,
        baseUrl: `${url}/cases/RENAMED-AD-003/renamed-flipped/`,
        adapter: "simulated",
      });
      assert.equal(flippedReport.report.findings[0]!.rawResult, "equivalent");
      assert.equal(flippedReport.report.findings[0]!.reason, "both_paths_meet_requirement");
    });
  } finally {
    rmSync(renamedRoot, { recursive: true, force: true });
  }
});

for (const missing of ["visible instruction", "description association"]) {
  test("R03 does not pass with a missing " + missing, async () => {
    await withServer(async (url) => {
      const { report } = await runMapping({
        ...loadCase(),
        baseUrl: url + "/cases/AD-003/fixed/",
        adapter: "simulated",
        beforeGoto: async (page) => {
          await page.addInitScript((missing) => {
            document.addEventListener("DOMContentLoaded", () => {
              if (missing === "visible instruction") document.getElementById("income-instruction")!.hidden = true;
              else document.getElementById("income")!.removeAttribute("aria-describedby");
            });
          }, missing);
        },
      });
      assert.equal(report.findings[0]!.result, "agent_advantage");
    });
  });
}
