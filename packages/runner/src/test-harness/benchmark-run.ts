import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Mapping, Report } from "@accessiblemcp/contracts";
import { serveBenchmark } from "../server.js";
import { runMapping } from "../runner.js";
import { renderText } from "@accessiblemcp/reports";
import { digestMapping, canonicalize } from "@accessiblemcp/contracts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const PUBLIC_ROOT = join(REPO_ROOT, "apps/benchmark/public");
const CASES_ROOT = join(REPO_ROOT, "cases");
const ADAPTER = process.env.ADAPTER === "native" ? "native" : "simulated";
const LAUNCH_ARGS = process.env.LAUNCH_ARGS
  ? process.env.LAUNCH_ARGS.split(" ")
  : ADAPTER === "native"
    ? ["--enable-features=WebMCP"]
    : [];
const OUT_DIR = process.env.OUT_DIR ?? join(REPO_ROOT, "artifacts", `suite-${ADAPTER}`);

const CASES = ["AD-001", "AD-002", "AD-003", "AD-004", "AD-005", "AD-006", "AD-007", "AD-008"] as const;
type Variant = "broken" | "fixed";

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

async function main(): Promise<number> {
  mkdirSync(OUT_DIR, { recursive: true });
  const server = await serveBenchmark(PUBLIC_ROOT);
  console.log(`serving benchmark at ${server.url} (adapter: ${ADAPTER})`);
  const manifest: {
    caseId: string;
    variant: Variant;
    results: { key: string; rawResult: string; reason: string; sharedFailure: boolean; match: boolean }[];
    secondary: { id: string; value: unknown; expect?: string; match: boolean }[];
  }[] = [];
  let failures = 0;
  let total = 0;
  const allDigests = new Set<string>();

  try {
    for (const caseId of CASES) {
      const caseDir = join(CASES_ROOT, caseId);
      const mappingText = readFileSync(join(caseDir, "mapping.json"), "utf8");
      const inputs = JSON.parse(readFileSync(join(caseDir, "inputs.json"), "utf8")) as Record<string, unknown>;
      const expected = JSON.parse(readFileSync(join(caseDir, "expected.json"), "utf8")) as {
        variants: Record<string, ExpectedItem[]>;
        secondary?: Record<string, { id: string; expect: string }[]>;
      };
      for (const variant of ["broken", "fixed"] as Variant[]) {
        const { report } = await runMapping({
          mapping: JSON.parse(mappingText) as Mapping,
          mappingRaw: JSON.parse(mappingText),
          mappingText,
          baseUrl: `${server.url}/cases/${caseId}/${variant}/`,
          adapter: ADAPTER,
          inputs,
          launchArgs: LAUNCH_ARGS,
        });
        const caseOut = join(OUT_DIR, caseId, variant);
        mkdirSync(caseOut, { recursive: true });
        writeFileSync(join(caseOut, "report.json"), JSON.stringify(report, null, 2));
        allDigests.add(normalizedDigest(report));

        // Spec accounting: one primary assertion per (variant, check).
        // Branched rows (e.g. AD-005 decline+commit) must ALL match for the
        // assertion to pass: 16 primaries total, expecting 7 agent advantages,
        // 1 human advantage, 8 equivalent.
        interface Row extends ExpectedItem {
          key: string;
          actual: string;
          actualReason: string;
          match: boolean;
        }
        const rows: Row[] = (expected.variants[variant] ?? []).map((exp) => {
          const key = `${(JSON.parse(mappingText) as Mapping).id}/${expectedKey(exp)}`;
          const f = report.findings.find((x) => x.key === key);
          const match =
            f !== undefined &&
            f.rawResult === exp.rawResult &&
            f.reason === exp.reason &&
            f.sharedFailure === exp.sharedFailure;
          return { ...exp, key, actual: f?.rawResult ?? "missing", actualReason: f?.reason ?? "?", match };
        });
        const byCheck = new Map<string, Row[]>();
        for (const r of rows) {
          const base = r.check.split("/")[0]!;
          if (!byCheck.has(base)) byCheck.set(base, []);
          byCheck.get(base)!.push(r);
        }
        const results = [...byCheck.entries()].map(([base, group]) => {
          total += 1;
          const match = group.every((r) => r.match);
          if (!match) {
            failures += 1;
            for (const r of group.filter((x) => !x.match)) {
              console.log(
                `MISMATCH ${caseId}/${variant}: ${r.key} expected ${r.rawResult} (${r.reason}), got ${r.actual} (${r.actualReason})`,
              );
            }
          }
          return {
            key: `${(JSON.parse(mappingText) as Mapping).id}/${base}${group.length > 1 ? ` (${group.length} branches)` : ""}`,
            rawResult: group[0]!.actual,
            reason: group[0]!.actualReason,
            sharedFailure: group.every((r) => r.sharedFailure),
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
            console.log(`MISMATCH ${caseId}/${variant}: secondary ${sec.id} expected ${sec.expect}, got ${JSON.stringify(found?.value)}`);
          }
          return { id: sec.id, value: found?.value ?? null, expect: sec.expect, match };
        });

        manifest.push({ caseId, variant, results, secondary });
        const summary = `${caseId}/${variant}: ${results.map((r) => `${r.match ? "✓" : "✗"}${r.rawResult}`).join(", ")}`;
        console.log(summary);
      }
    }
  } finally {
    await server.close();
  }

  writeFileSync(join(OUT_DIR, "manifest.json"), JSON.stringify({ adapter: ADAPTER, generatedAt: new Date().toISOString(), manifest }, null, 2));
  console.log(`\n${total} primary assertions, ${failures} mismatch(es). Reports in ${OUT_DIR}`);
  if (failures > 0) {
    console.log("benchmark FAILED: actual results differ from expected results");
    return 1;
  }
  console.log("benchmark OK: actual outcomes match expected outcomes (including known defects)");
  console.log(`normalized result digests: ${allDigests.size} unique across ${CASES.length * 2} runs`);
  return 0;
}

/** Reproducibility digest: everything except run identity and time. */
function normalizedDigest(report: Report): string {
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

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err);
    process.exitCode = 4;
  },
);
