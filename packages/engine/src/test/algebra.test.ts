import { test } from "node:test";
import assert from "node:assert/strict";
import type { Check, EvidenceState, SideObservation } from "@accessiblemcp/contracts";
import { evaluate, matchException, rawVerdict } from "../algebra.js";
import { matchesAcceptedPhrase, structuredFactsEqual, toBytes } from "../text.js";

const check: Check = {
  id: "gross-income",
  rule: "R03",
  checkpoint: "before-entry",
  agentSource: { tool: "incomeTool", pointer: "/inputSchema/properties/income/description" },
  humanSource: { target: "amount", scope: "group", channels: ["visibleGuidance", "accessibleDescription"] },
  fact: { id: "gross-before-tax", acceptedPhrases: ["Enter gross monthly income before taxes."] },
};

const obs = (state: EvidenceState): SideObservation => ({ state, evidence: [] });

test("verdict algebra truth table (published in rule catalog)", () => {
  const states: EvidenceState[] = ["present", "absent", "unknown"];
  const expected: Record<string, Record<string, string>> = {
    present: { present: "equivalent", absent: "agent_advantage", unknown: "insufficient_evidence" },
    absent: { present: "human_advantage", absent: "needs_review", unknown: "insufficient_evidence" },
    unknown: { present: "insufficient_evidence", absent: "insufficient_evidence", unknown: "insufficient_evidence" },
  };
  for (const a of states) {
    for (const h of states) {
      assert.equal(rawVerdict(a, h), expected[a]?.[h], `agent=${a} human=${h}`);
    }
  }
});

test("both-absent is a shared failure flagged for review, never a silent pass", () => {
  const f = evaluate({ check, agent: obs("absent"), human: obs("absent") });
  assert.equal(f.result, "needs_review");
  assert.equal(f.sharedFailure, true);
  assert.equal(f.reason, "both_missing");
});

test("unknown on either side is insufficient_evidence and cannot be waived by an exception", () => {
  const f = evaluate({ check, agent: obs("unknown"), human: obs("present") });
  assert.equal(f.result, "insufficient_evidence");
  const waived = matchException(
    f,
    [
      {
        key: f.key,
        rawResult: "insufficient_evidence",
        scope: f.scope,
        reason: "temporary waiver",
        reviewer: "test",
        reviewedDate: "2026-12-01T00:00:00Z",
        expiryDate: "2099-01-01",
      },
    ],
    new Date("2026-12-13T00:00:00Z"),
  );
  assert.equal(waived.result, "intentional_difference");
  assert.equal(waived.rawResult, "insufficient_evidence"); // raw evidence never suppressed
});

test("active exception converts result but keeps rawResult; expired exception does not", () => {
  const f = evaluate({ check, agent: obs("present"), human: obs("absent") });
  const ex = {
    key: f.key,
    rawResult: f.rawResult,
    scope: f.scope,
    reason: "documented gap, fix in Q1",
    reviewer: "ron",
    reviewedDate: "2026-12-01T00:00:00Z",
    expiryDate: "2027-01-01",
  };
  const active = matchException(f, [ex], new Date("2026-12-31T23:59:59Z"));
  assert.equal(active.result, "intentional_difference");
  assert.equal(active.rawResult, "agent_advantage");
  // Expires at the START of the expiry UTC date.
  const expired = matchException(f, [ex], new Date("2027-01-01T00:00:00Z"));
  assert.equal(expired.result, "agent_advantage");
});

test("exception mismatched on rawResult does not apply", () => {
  const f = evaluate({ check, agent: obs("present"), human: obs("absent") });
  const wrong = matchException(
    f,
    [
      {
        key: f.key,
        rawResult: "human_advantage" as never,
        scope: f.scope,
        reason: "wrong direction",
        reviewer: "ron",
        reviewedDate: "2026-12-01T00:00:00Z",
        expiryDate: "2099-01-01",
      },
    ],
    new Date("2026-12-13T00:00:00Z"),
  );
  assert.equal(wrong.result, "agent_advantage");
});

test("phrase matching: NFC, whitespace, case; unrecognized alternatives rejected", () => {
  assert.equal(matchesAcceptedPhrase("Enter gross monthly income before taxes.", ["enter  gross monthly income before taxes."]), true);
  assert.equal(matchesAcceptedPhrase("Enter your monthly pay before taxes.", ["Enter gross monthly income before taxes."]), false);
  // A valid paraphrase NOT on the reviewed list goes to review (never auto-pass).
  assert.equal(matchesAcceptedPhrase("Enter your gross pay each month.", ["Enter gross monthly income before taxes."]), false);
});

test("unlisted wording downgrades the verdict to needs_review and preserves raw evidence", () => {
  // Agent text observed but not on the reviewed list; human side fully meets it.
  const f = evaluate({
    check,
    agent: { state: "absent", evidence: [], wording: "unlisted" },
    human: { state: "present", evidence: [] },
  });
  assert.equal(f.rawResult, "human_advantage");
  assert.equal(f.result, "needs_review");
  assert.equal(f.reason, "unrecognized_wording");
});

test("structured facts compare after unit conversion", () => {
  assert.equal(toBytes("5 MiB"), 5242880);
  assert.equal(toBytes("5 MB"), 5e6);
  assert.equal(structuredFactsEqual({ maxBytes: "5 MiB", types: ["pdf", "jpg"] }, { maxBytes: 5242880, types: ["jpg", "pdf"] }), true);
  assert.equal(structuredFactsEqual({ maxBytes: "5 MB" }, { maxBytes: 5242880 }), false); // unequal units must not pass
});
