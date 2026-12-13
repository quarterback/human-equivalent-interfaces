import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Mapping } from "@accessiblemcp/contracts";
import { serveBenchmark } from "../server.js";
import { runMapping } from "../runner.js";
import { renderText } from "@accessiblemcp/reports";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const PUBLIC_ROOT = join(REPO_ROOT, "apps/benchmark/public");
const CASE_DIR = join(REPO_ROOT, "cases/AD-003");
const ADAPTER = process.env.ADAPTER === "native" ? "native" : "simulated";
// Native WebMCP evidence requires a build/flag combination that exposes the
// API; recorded in docs/compatibility.md. Chromium 160: --enable-features=WebMCP.
const LAUNCH_ARGS = process.env.LAUNCH_ARGS ? process.env.LAUNCH_ARGS.split(" ") : ADAPTER === "native" ? ["--enable-features=WebMCP"] : [];

interface ExpectedItem {
  check: string;
  checkpoint: string;
  rawResult: string;
  reason: string;
  sharedFailure: boolean;
}

async function main(): Promise<number> {
  const mappingText = readFileSync(join(CASE_DIR, "mapping.json"), "utf8");
  const expected = JSON.parse(readFileSync(join(CASE_DIR, "expected.json"), "utf8")) as {
    variants: Record<string, ExpectedItem[]>;
  };
  const server = await serveBenchmark(PUBLIC_ROOT);
  console.log(`serving benchmark at ${server.url} (adapter: ${ADAPTER})`);
  let failures = 0;
  try {
    for (const variant of ["broken", "fixed"] as const) {
      const { report } = await runMapping({
        mapping: JSON.parse(mappingText) as Mapping,
        mappingRaw: JSON.parse(mappingText),
        mappingText,
        baseUrl: `${server.url}/cases/AD-003/${variant}/`,
        adapter: ADAPTER,
        launchArgs: LAUNCH_ARGS,
      });
      console.log(`\n== ${variant} ==`);
      console.log(renderText(report));
      if (report.adapter.probe) {
        console.log(
          `probe: locations ${JSON.stringify(report.adapter.probe.locations)} methods ${JSON.stringify(report.adapter.probe.methods)} secure=${report.adapter.probe.secureContext}`,
        );
      }
      for (const exp of expected.variants[variant] ?? []) {
        const f = report.findings.find((x) => x.key === `${exp.check}/${exp.checkpoint}`);
        const match =
          f !== undefined &&
          f.rawResult === exp.rawResult &&
          f.reason === exp.reason &&
          f.sharedFailure === exp.sharedFailure;
        if (!match) {
          failures += 1;
          console.log(
            `MISMATCH ${variant}/${exp.check}: expected ${exp.rawResult} (${exp.reason}), got ${f?.rawResult ?? "no finding"} (${f?.reason ?? "?"})`,
          );
        } else {
          console.log(`match     ${variant}/${exp.check}: ${f.rawResult}`);
        }
      }
    }
  } finally {
    await server.close();
  }
  if (failures > 0) {
    console.log(`\nbenchmark FAILED: ${failures} mismatch(es)`);
    return 1;
  }
  console.log("\nbenchmark OK: actual outcomes match expected outcomes (including known defects)");
  return 0;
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
