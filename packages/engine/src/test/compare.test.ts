import { test } from "node:test";
import assert from "node:assert/strict";
import type { Finding, Report } from "@accessiblemcp/contracts";
import { compareReports } from "../compare.js";

function finding(key: string, result: Finding["result"]): Finding {
  return {
    key,
    rule: "R03",
    ruleVersion: "1.0.0",
    rawResult: result,
    result,
    sharedFailure: false,
    reason: "test",
    human: { state: "present", evidence: [] },
    agent: { state: "present", evidence: [] },
    scope: "test",
  };
}

function report(findings: Finding[], over: Partial<Report> = {}): Report {
  return {
    schemaVersion: "1.0.0",
    engineVersion: "0.1.0",
    ruleSetVersion: "1.0.0",
    runId: over.runId ?? "run-1",
    startedAt: "2026-12-13T00:00:00Z",
    environment: { browserBuild: "test", platform: "test" },
    adapter: { type: "simulated", status: "supported_zero_tools", probe: null },
    mappingDigest: over.mappingDigest ?? "digest-a",
    mappingId: "m",
    scope: "s",
    role: "applicant",
    locale: "en-US",
    coverage: { total: findings.length, evaluated: findings.length, excluded: 0 },
    findings,
    exclusions: [],
    diagnostics: [],
    evidenceIndex: {},
    ...over,
  } as Report;
}

test("classifies persistent, resolved, direction changed, missing coverage, new", () => {
  const before = report([
    finding("a/1", "agent_advantage"),
    finding("b/1", "agent_advantage"),
    finding("c/1", "equivalent"),
    finding("d/1", "human_advantage"),
  ]);
  const after = report(
    [
      finding("a/1", "agent_advantage"),
      finding("b/1", "equivalent"),
      finding("c/1", "insufficient_evidence"),
      finding("e/1", "agent_advantage"),
    ],
    { runId: "run-2" },
  );
  const cmp = compareReports(before, after);
  const byKey = new Map(cmp.entries.map((e) => [e.key, e.classification]));
  assert.equal(byKey.get("a/1"), "persistent");
  assert.equal(byKey.get("b/1"), "resolved");
  assert.equal(byKey.get("c/1"), "newly_inconclusive");
  assert.equal(byKey.get("d/1"), "missing_coverage"); // disappeared check
  assert.equal(byKey.get("e/1"), "new");
});

test("rejects silent comparison across roles and adapter modes as incompatible", () => {
  const before = report([finding("a/1", "agent_advantage")]);
  const after = report([finding("a/1", "agent_advantage")], { role: "admin", adapter: { type: "native", status: "supported_zero_tools", probe: null } });
  const cmp = compareReports(before, after);
  assert.equal(cmp.entries[0]?.classification, "incompatible");
});
