// Build with the pinned workspace dependencies. No downloads during packaging.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../", import.meta.url));
const root = join(cli, "../..");
const out = join(root, "artifacts/pkg");
const version = JSON.parse(readFileSync(join(cli, "package.json"))).version;
const name = `hei-v${version}-${process.platform}-${process.arch}`;
const binary = join(out, name);
const mac = process.platform === "darwin";
const run = (file, args) => execFileSync(file, args, { stdio: "inherit" });
const bin = tool => join(cli, "node_modules/.bin", tool);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const bundle = join(out, "bundle.cjs");
run(bin("esbuild"), [join(cli, "src/cli.ts"), "--bundle", "--platform=node",
  "--format=cjs", "--target=node24", "--external:playwright", "--external:playwright-core",
  "--define:import.meta.url=undefined", "--outfile=" + bundle]);

const assets = { "bundle.cjs": bundle };
function addFiles(prefix, dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const key = prefix + "/" + item.name;
    const file = join(dir, item.name);
    if (item.isDirectory()) addFiles(key, file);
    else if (item.isFile()) assets[key] = file;
  }
}
const pw = createRequire(import.meta.url).resolve("playwright/package.json");
addFiles("node_modules/playwright", dirname(pw));
addFiles("node_modules/playwright-core", dirname(createRequire(pw).resolve("playwright-core/package.json")));
addFiles("cases", join(root, "cases"));
addFiles("apps/benchmark/public", join(root, "apps/benchmark/public"));
const config = join(out, "sea-config.json");
const blob = join(out, "sea-prep.blob");
writeFileSync(config, JSON.stringify({
  main: join(cli, "scripts/sea-entry.cjs"), output: blob, assets, disableExperimentalSEAWarning: true,
}));
run(process.execPath, ["--experimental-sea-config", config]);
copyFileSync(process.execPath, binary);
chmodSync(binary, 0o755);
if (mac) run("codesign", ["--remove-signature", binary]);
run(bin("postject"), [binary, "NODE_SEA_BLOB", blob,
  "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  ...(mac ? ["--macho-segment-name", "NODE_SEA"] : [])]);
if (mac) run("codesign", ["--sign", "-", "--force", binary]);
run(binary, ["--version"]);
const sha = createHash("sha256").update(readFileSync(binary)).digest("hex");
writeFileSync(binary + ".sha256", sha + "  " + name + "\n");
writeFileSync(join(out, "INSTALL.txt"), `Human-Equivalent Interfaces v${version}
Verify from this directory: shasum -a 256 -c ${name}.sha256
Run: ./${name} --version
Run: ./${name} benchmark run --adapter simulated --browser-path /path/to/chromium
Includes the runtime and Playwright. Supply Chrome or Chromium separately.
No publisher signature. macOS builds use an ad hoc signature.
`);
console.log("Verified startup:", name);
