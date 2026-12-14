import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Mapping, Report } from "@accessiblemcp/contracts";
import { digestMapping, canonicalize } from "@accessiblemcp/contracts";
import { serveBenchmark } from "./server.js";
import { runMapping } from "./runner.js";

export interface SuiteOptions {
  casesRoot: string;
  publicRoot: string;
  outDir: string;
  adapter: "native" | "simulated";
  launchArgs?: string[];
  cases?: string[]; // default: all AD-* case folders
  executablePath?: string;
  log?: (line: string) => void;
}

export interface SuiteResult {
  total: number;
  failures: number;
  manifestPath: string;
}

interface ExpectedItem {
  check: string;
  checkpoint?: string;
  rawResult: string;
  reason: string;
  sharedFailure: boolean;
}

function expectedKey(e: ExpectedItem): string {
  return e.checkpoint ? `${e.check}/${e.checkpoint}` : e.check;
}

/** Reproducibility digest: everything except run identity and time. */
export function normalizedDigest(report: Report): string {
  const { findings, exclusions, coverage, adapter, mappingDigest, mappingId, role, locale } = report;
  return digestMapping(
    canonicalize({
      mappingId,
      mappingDigest,
      role,
      locale,
      adapter: adapter.type,
      status: adapter.status,
      findings: findings.map((f) => [f.key, f.rule, f.rawResult, f.result, f.sharedFailure, f.reason]),
      exclusions,
      coverage,
    }),
  );
}

export async function runSuite(options: SuiteOptions): Promise<SuiteResult> {
  const log = options.log ?? (() => {});
  const { casesRoot, publicRoot, outDir, adapter } = options;
  mkdirSync(outDir, { recursive: true });
  const allCases =
    options.cases ??
    readdirSync(casesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^AD-\d{3}$/.test(d.name))
      .map((d) => d.name)
      .sort();
  const launchArgs =
    options.launchArgs ?? (adapter === "native" ? ["--enable-features=WebMCP"] : []);
  const server = await serveBenchmark(publicRoot);
  log(`serving benchmark at ${server.url} (adapter: ${adapter})`);
  let failures = 0;
  let total = 0;
  const manifest: {
    caseId: string;
    variant: "broken" | "fixed";
    results: { key: string; rawResult: string; reason: string; sharedFailure: boolean; match: boolean }[];
    secondary: { id: string; value: unknown; expect?: string; match: boolean }[];
  }[] = [];

  try {
    for (const caseId of allCases) {
      const caseDir = join(casesRoot, caseId);
      const mappingText = readFileSync(join(caseDir, "mapping.json"), "utf8");
      const mappingId = (JSON.parse(mappingText) as Mapping).id;
      const inputs = JSON.parse(readFileSync(join(caseDir, "inputs.json"), "utf8")) as Record<string, unknown>;
      const expected = JSON.parse(readFileSync(join(caseDir, "expected.json"), "utf8")) as {
        variants: Record<string, ExpectedItem[]>;
        secondary?: Record<string, { id: string; expect: string }[]>;
      };
      for (const variant of ["broken", "fixed"] as const) {
        const { report } = await runMapping({
          mapping: JSON.parse(mappingText) as Mapping,
          mappingRaw: JSON.parse(mappingText),
          mappingText,
          baseUrl: `${server.url}/cases/${caseId}/${variant}/`,
          adapter,
          inputs,
          launchArgs,
          ...(options.executablePath ? { executablePath: options.executablePath } : {}),
        });
        const caseOut = join(outDir, caseId, variant);
        mkdirSync(caseOut, { recursive: true });
        writeFileSync(join(caseOut, "report.json"), JSON.stringify(report, null, 2));

        const rows = (expected.variants[variant] ?? []).map((exp) => {
          const key = `${mappingId}/${expectedKey(exp)}`;
          const f = report.findings.find((x) => x.key === key);
          const match =
            f !== undefined &&
            f.rawResult === exp.rawResult &&
            f.reason === exp.reason &&
            f.sharedFailure === exp.sharedFailure;
          return { exp, key, f, match };
        });
        // One primary assertion per (variant, check); branched rows must all match.
        const byCheck = new Map<string, typeof rows>();
        for (const r of rows) {
          const base = r.exp.check.split("/")[0]!;
          if (!byCheck.has(base)) byCheck.set(base, []);
          byCheck.get(base)!.push(r);
        }
        const results = [...byCheck.entries()].map(([base, group]) => {
          total += 1;
          const match = group.every((r) => r.match);
          if (!match) {
            failures += 1;
            for (const r of group.filter((x) => !x.match)) {
              log(
                `MISMATCH ${caseId}/${variant}: ${r.key} expected ${r.exp.rawResult} (${r.exp.reason}), got ${r.f?.rawResult ?? "NO FINDING"} (${r.f?.reason ?? "?"})`,
              );
            }
          }
          return {
            key: `${mappingId}/${base}${group.length > 1 ? ` (${group.length} branches)` : ""}`,
            rawResult: group[0]!.f?.rawResult ?? "missing",
            reason: group[0]!.f?.reason ?? "?",
            sharedFailure: group.every((r) => r.f?.sharedFailure),
            match,
          };
        });

        const secondary = (expected.secondary?.[variant] ?? []).map((sec) => {
          const found = (report as Report & { secondary?: { id: string; value: unknown }[] }).secondary?.find(
            (s) => s.id === sec.id,
          );
          const match = found !== undefined && String(found.value) === sec.expect;
          if (!match) {
            failures += 1;
            log(`MISMATCH ${caseId}/${variant}: secondary ${sec.id} expected ${sec.expect}, got ${JSON.stringify(found?.value)}`);
          }
          return { id: sec.id, value: found?.value ?? null, expect: sec.expect, match };
        });

        manifest.push({ caseId, variant, results, secondary });
        log(`${caseId}/${variant}: ${results.map((r) => `${r.match ? "✓" : "✗"}${r.rawResult}`).join(", ")}`);
      }
    }
  } finally {
    await server.close();
  }

  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify({ adapter, generatedAt: new Date().toISOString(), manifest }, null, 2),
  );
  log(`${total} primary assertions, ${failures} mismatch(es). Reports in ${outDir}`);
  return { total, failures, manifestPath: join(outDir, "manifest.json") };
}
