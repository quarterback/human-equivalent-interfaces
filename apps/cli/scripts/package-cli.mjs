/**
 * Standalone CLI packaging spike (spec §6 "Packaging").
 *
 * Bundles the CLI to one CommonJS file with esbuild (Node SEA requires CJS),
 * then builds a single-executable application with `node --build-sea`.
 * Playwright is kept EXTERNAL on purpose: its driver locates itself via the
 * node_modules layout at runtime, which a SEA blob cannot provide. Result:
 * every non-browser command (validate, report, compare, --version, help)
 * runs on a machine with no Node and no checkout; browser commands need a
 * resolvable playwright (see docs/packaging.md, decision 0004).
 */
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, chmodSync, existsSync, rmSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..");
const ROOT = join(CLI, "../..");
const OUT = join(ROOT, "artifacts/pkg");
const VERSION = "0.1.0";
const PLATFORM = `${process.platform}-${process.arch}`;
const NAME = `accessiblemcp-v${VERSION}-${PLATFORM}`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const bundle = join(OUT, "bundle.cjs");
execFileSync(
  join(CLI, "node_modules", ".bin", "esbuild"),
  [
    join(CLI, "src/cli.ts"),
    "--bundle",
    "--platform=node",
    "--format=cjs",
    "--target=node24",
    `--outfile=${bundle}`,
    "--external:playwright",
    "--external:playwright-core",
  ],
  { stdio: "inherit" },
);
console.log("bundled", bundle);

const seaConfig = join(OUT, "sea-config.json");
writeFileSync(
  seaConfig,
  JSON.stringify({ main: bundle, output: join(OUT, "sea-prep.blob"), disableExperimentalSEAWarning: true }),
);
const binary = join(OUT, NAME);
try {
  execFileSync(process.execPath, ["--build-sea", seaConfig, binary], { stdio: "inherit" });
} catch (e) {
  console.log("node --build-sea failed; falling back to manual blob+postject:", String(e).split("\n")[0]);
  execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });
  copyFileSync(process.execPath, binary);
  execFileSync(
    "npx",
    ["postject", binary, "NODE_SEA_BLOB", join(OUT, "sea-prep.blob"), "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"],
    { stdio: "inherit" },
  );
}
// Apple Silicon: injection invalidates the signature; re-sign ad hoc or the
// kernel kills the binary.
try {
  execFileSync("codesign", ["--sign", "-", "--force", binary], { stdio: "inherit" });
} catch {
  console.log("codesign unavailable; the binary may be killed by the platform signature check");
}
chmodSync(binary, 0o755);

const sha = execFileSync("shasum", ["-a", "256", binary], { encoding: "utf8" }).trim();
writeFileSync(join(OUT, `${NAME}.sha256`), `${sha}\n`);
writeFileSync(
  join(OUT, "INSTALL.txt"),
  `accessiblemcp v${VERSION} (${PLATFORM})

Verify:    shasum -a 256 -c ${NAME}.sha256
Run:       ./${NAME} --version

This build is UNSIGNED. Browser commands (run/inspect/benchmark/doctor)
require a resolvable Playwright installation; validate, report, and compare
work without one. The browser is NOT embedded; use --browser-path with a
separately installed Chrome or Chromium.
`,
);
console.log("built", binary);
console.log(sha);
console.log("smoke: --version");
console.log(execFileSync(binary, ["--version"], { encoding: "utf8" }));
