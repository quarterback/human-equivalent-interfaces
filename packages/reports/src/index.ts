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

function esc(s: unknown): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Standalone accessible HTML report (spec §5): no remote assets, no scripts,
 * no executable content. Counts by outcome act as the filter; each finding
 * carries human evidence, tool evidence, consequence, correction,
 * reproduction context, and limitations. The document is its own text
 * alternative — everything is real text, nothing is conveyed by color alone.
 */
export function renderHtml(report: Report): string {
  const counts = new Map<string, number>();
  for (const f of report.findings) counts.set(f.result, (counts.get(f.result) ?? 0) + 1);
  const countChips = [...counts.entries()]
    .sort()
    .map(([k, v]) => `<li><strong>${esc(k)}</strong>: ${v}</li>`)
    .join("\n        ");

  const findingSections = report.findings
    .map((f) => {
      const ev = (ids: string[]) =>
        ids
          .map((id) => report.evidenceIndex[id])
          .filter((e): e is Evidence => e !== undefined)
          .map(
            (e) =>
              `          <li><code>${esc(e.id)}</code> — ${esc(e.source)} · ${esc(e.channel)} · ${esc(
                e.method,
              )}${e.excerpt !== undefined ? ` · excerpt: “${esc(e.excerpt)}”` : ""}${
                e.value !== undefined ? ` · value: <code>${esc(JSON.stringify(e.value)).slice(0, 300)}</code>` : ""
              }${e.redacted ? " · redacted" : ""}</li>`,
          )
          .join("\n");
      return `      <section aria-labelledby="h-${esc(f.key)}">
        <h3 id="h-${esc(f.key)}"><code>${esc(f.key)}</code> — ${esc(f.result)}</h3>
        <p>Rule ${esc(f.rule)} v${esc(f.ruleVersion)} · reason: <code>${esc(f.reason)}</code>${
          f.sharedFailure ? " · <strong>shared failure flagged</strong>" : ""
        }${f.result === "intentional_difference" ? ` · raw result retained: <code>${esc(f.rawResult)}</code>` : ""}</p>
        <p>Scope: ${esc(f.scope)}.</p>
        ${
          f.correction
            ? `        <p><strong>Suggested correction:</strong> ${esc(f.correction)}</p>\n`
            : ""
        }        <p><strong>Human-path evidence:</strong></p>
        <ul>
${ev(f.human.evidence) || "          <li>none</li>"}
        </ul>
        <p><strong>Agent-path evidence:</strong></p>
        <ul>
${ev(f.agent.evidence) || "          <li>none</li>"}
        </ul>
        <details>
          <summary>Reproduction context</summary>
          <p>Role ${esc(report.role)}, locale ${esc(report.locale)}, checkpoint <code>${esc(
            f.key.split("/").pop() ?? "",
          )}</code>. Adapter ${esc(report.adapter.type)} [${esc(report.adapter.status)}]; browser ${
            esc(report.environment.browserBuild)
          } on ${esc(report.environment.platform)}; mapping digest <code>${esc(
            report.mappingDigest.slice(0, 16),
          )}…</code>.</p>
        </details>
      </section>`;
    })
    .join("\n");

  const exclusions = report.exclusions
    .map((x) => `        <li><code>${esc(x.checkId)}</code> — ${esc(x.reason)}</li>`)
    .join("\n");

  const diagnostics = report.diagnostics.map((d) => `        <li>${esc(d)}</li>`).join("\n");

  return `<!doctype html>
<html lang="en-US">
  <head>
    <meta charset="utf-8" />
    <title>AccessibleMCP report — ${esc(report.mappingId)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font-family: system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; color: #1a1a1a; }
      code { background: #f2f2f2; padding: 0 0.2em; border-radius: 3px; overflow-wrap: anywhere; }
      section { border-top: 1px solid #767676; padding-top: 1rem; margin-top: 1.5rem; }
      .meta { color: #444; }
    </style>
  </head>
  <body>
    <main>
      <h1>AccessibleMCP report</h1>
      <p class="meta">Run <code>${esc(report.runId)}</code> · started ${esc(report.startedAt)} · engine v${
        esc(report.engineVersion)
      } · rule set v${esc(report.ruleSetVersion)}</p>
      <p class="meta">Provenance: adapter ${esc(report.adapter.type)} [${esc(report.adapter.status)}]${
        report.adapter.probe
          ? ` — ${esc(report.adapter.probe.browserBuild)} on ${esc(report.adapter.probe.platform)}${report.adapter.probe.launchFlags.length ? `, flags ${esc(report.adapter.probe.launchFlags.join(" "))}` : ""}, API at <code>${
              report.adapter.probe.locations.document ? "document" : report.adapter.probe.locations.navigator ? "navigator" : "none"
            }</code>.${report.adapter.type === "simulated" ? " Every trace labeled Simulated WebMCP; not native evidence." : ""}`
          : ""
      }</p>
      <h2>Counts by outcome</h2>
      <ul>
        ${countChips || "        <li>no findings</li>"}
      </ul>
      <p>Coverage: ${report.coverage.evaluated} evaluated, ${report.coverage.excluded} excluded, ${
        report.coverage.total
      } total. Role ${esc(report.role)} · locale ${esc(report.locale)}.</p>
      <h2>Findings</h2>
${findingSections || "      <p>No findings.</p>"}
      <h2>Exclusions</h2>
      <ul>
${exclusions || "        <li>none</li>"}
      </ul>
      <h2>Limitations</h2>
      <p>Findings record observed behavior differences under matched conditions. They do not certify conformance to any standard, award scores, or claim what assistive technology announced. Axe results, where present, are supplementary and cannot change a comparison result.</p>
      <ul>
${diagnostics ? `        <li>Diagnostics:</li>\n      </ul>\n      <ul>\n${diagnostics}` : "        <li>none</li>"}
      </ul>
    </main>
  </body>
</html>
`;
}

export interface ComparisonView {
  runIds: [string, string];
  entries: {
    key: string;
    classification: string;
    before: string | null;
    after: string | null;
  }[];
  incompatibilities?: string[];
}

export function renderComparisonHtml(c: ComparisonView): string {
  const rows = c.entries
    .map(
      (e) =>
        `        <tr><td><code>${esc(e.key)}</code></td><td>${esc(e.classification)}</td><td>${esc(
          e.before ?? "—",
        )}</td><td>${esc(e.after ?? "—")}</td></tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en-US">
  <head>
    <meta charset="utf-8" />
    <title>AccessibleMCP comparison</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font-family: system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
      code { background: #f2f2f2; padding: 0 0.2em; border-radius: 3px; overflow-wrap: anywhere; }
      table { border-collapse: collapse; }
      td, th { border: 1px solid #767676; padding: 0.4rem 0.8rem; text-align: left; }
    </style>
  </head>
  <body>
    <main>
      <h1>Baseline comparison</h1>
      <p>Comparing runs <code>${esc(c.runIds[0])}</code> and <code>${esc(c.runIds[1])}</code>. Classifications: new, resolved, persistent, direction_changed, newly_inconclusive, missing_coverage, incompatible. A disappeared check is missing coverage; a resolution requires a comparable observed pass.</p>
      ${
        c.incompatibilities?.length
          ? `<p><strong>Incompatible comparison across:</strong> ${esc(c.incompatibilities.join(", "))}. Results shown for inspection only.</p>`
          : ""
      }
      <table>
        <thead><tr><th>Stable key</th><th>Classification</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
${rows}
        </tbody>
      </table>
    </main>
  </body>
</html>
`;
}
