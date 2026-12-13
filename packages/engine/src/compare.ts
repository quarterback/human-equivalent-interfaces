import type { Comparison, ComparisonClassification, ComparisonEntry, Report, Verdict } from "@accessiblemcp/contracts";

/**
 * Baseline comparison over stable keys (spec §5).
 * A disappeared check is missing coverage; a resolution requires a
 * comparable observed pass; cross-context comparison is incompatible.
 */
export function compareReports(before: Report, after: Report): Comparison {
  const incompatibilities: string[] = [];
  if (before.role !== after.role) incompatibilities.push("role");
  if (before.locale !== after.locale) incompatibilities.push("locale");
  if (before.adapter.type !== after.adapter.type) incompatibilities.push("adapter mode");
  if (before.mappingDigest !== after.mappingDigest) incompatibilities.push("mapping digest");

  const beforeMap = new Map(before.findings.map((f) => [f.key, f]));
  const afterMap = new Map(after.findings.map((f) => [f.key, f]));
  const keys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();

  const entries: ComparisonEntry[] = keys.map((key) => {
    const b = beforeMap.get(key) ?? null;
    const a = afterMap.get(key) ?? null;
    let classification: ComparisonClassification;
    if (incompatibilities.length > 0) {
      classification = "incompatible";
    } else if (!b) {
      classification = "new";
    } else if (!a) {
      classification = "missing_coverage";
    } else {
      classification = classify(b.result, a.result);
    }
    return { key, classification, before: b?.result ?? null, after: a?.result ?? null };
  });

  return {
    schemaVersion: "1.0.0",
    runIds: [before.runId, after.runId],
    entries,
    ...(incompatibilities.length > 0 ? { incompatibilities } : {}),
  } as Comparison;
}

const ADVANTAGES: Verdict[] = ["agent_advantage", "human_advantage"];

function classify(b: Verdict, a: Verdict): ComparisonClassification {
  if (b === a) {
    if (a === "insufficient_evidence") return "newly_inconclusive";
    return "persistent";
  }
  if (isPass(a) && !isPass(b)) return "resolved";
  const bDir = ADVANTAGES.includes(b);
  const aDir = ADVANTAGES.includes(a);
  if (bDir && aDir && b !== a) return "direction_changed";
  if (a === "insufficient_evidence" && b !== "insufficient_evidence") return "newly_inconclusive";
  if (isPass(b) && !isPass(a)) return "new"; // regression: treated as new discrepancy
  return "persistent";
}

function isPass(v: Verdict): boolean {
  return v === "equivalent" || v === "intentional_difference";
}
