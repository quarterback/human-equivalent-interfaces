import { randomUUID } from "node:crypto";
import {
  SCHEMA_VERSION,
  RULE_SET_VERSION,
  type Evidence,
  type Finding,
  type Mapping,
  type Report,
  type AdapterStatus,
  type ProbeResult,
} from "@accessiblemcp/contracts";
import { digestMapping } from "@accessiblemcp/contracts";

export interface ReportInput {
  mapping: Mapping;
  mappingRaw: unknown;
  findings: Finding[];
  evidence: Evidence[];
  exclusions: Report["exclusions"];
  diagnostics: string[];
  environment: { browserBuild: string; platform: string };
  adapterType: "native" | "simulated" | "prerecorded";
  adapterStatus: AdapterStatus;
  probe: ProbeResult | null;
}

export function buildReport(input: ReportInput): Report {
  const evidenceIndex: Record<string, Evidence> = {};
  for (const e of input.evidence) evidenceIndex[e.id] = e;
  const total = input.findings.length + input.exclusions.length;
  return {
    schemaVersion: SCHEMA_VERSION,
    engineVersion: "0.1.0",
    ruleSetVersion: RULE_SET_VERSION,
    runId: randomUUID(),
    startedAt: new Date().toISOString(),
    environment: input.environment,
    adapter: {
      type: input.adapterType,
      status: input.adapterStatus,
      probe: input.probe,
    },
    mappingDigest: digestMapping(input.mappingRaw),
    mappingId: input.mapping.id,
    scope: `${input.mapping.id} @ ${input.mapping.path}`,
    role: input.mapping.role,
    locale: input.mapping.locale,
    coverage: {
      total,
      evaluated: input.findings.length,
      excluded: input.exclusions.length,
    },
    findings: input.findings.sort((a, b) => a.key.localeCompare(b.key)),
    exclusions: input.exclusions,
    diagnostics: input.diagnostics,
    evidenceIndex,
  };
}

/** Plain-text terminal summary (spec §6: deterministic ordering). */
export function renderText(report: Report): string {
  const lines: string[] = [];
  lines.push(`AccessibleMCP report ${report.runId}`);
  lines.push(`mapping: ${report.mappingId} (digest ${report.mappingDigest.slice(0, 12)}…)`);
  lines.push(`adapter: ${report.adapter.type} [${report.adapter.status}]`);
  lines.push(
    `coverage: ${report.coverage.evaluated}/${report.coverage.total} evaluated, ${report.coverage.excluded} excluded`,
  );
  for (const f of report.findings) {
    const shared = f.sharedFailure ? " shared_failure" : "";
    lines.push(`  ${f.result.padEnd(20)} ${f.key} (${f.reason})${shared}`);
  }
  for (const ex of report.exclusions) lines.push(`  excluded           ${ex.checkId}: ${ex.reason}`);
  return lines.join("\n");
}
