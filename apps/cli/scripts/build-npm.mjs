// npm runs this in the repository root before pack and publish. Build directly
// from source so a clean root npm install works without publishing workspaces.
import { build } from "esbuild";
import { chmodSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const out = resolve("dist/npm");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const file = join(out, "hei-web.cjs");
const packages = ["contracts", "browser", "engine", "reports", "runner"];
await build({
  entryPoints: ["apps/cli/src/cli.ts"],
  outfile: file,
  platform: "node",
  target: "node24",
  format: "cjs",
  bundle: true,
  external: ["playwright", "playwright-core"],
  alias: Object.fromEntries(
    packages.map((p) => ["@accessiblemcp/" + p, resolve("packages", p, "src/index.ts")]),
  ),
  define: { "import.meta.url": "undefined" },
  banner: { js: "process.env.AMCP_ROOT = __dirname;" },
});
chmodSync(file, 0o755);

// Only ship the benchmark inputs and public assets. Never include saved
// inspection reports, local drafts, test canaries or extension builds.
function include(path) {
  const dest = join(out, path);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(path, dest);
}
const web = "apps/benchmark/public/";
for (const name of ["assets/fixture-harness.js", "assets/style.css"]) include(web + name);
for (let i = 1; i <= 8; i++) {
  const id = "AD-" + String(i).padStart(3, "0");
  for (const name of ["README.md", "mapping.json", "inputs.json", "expected.json"])
    include("cases/" + id + "/" + name);
  for (const variant of ["broken", "fixed"]) include(web + "cases/" + id + "/" + variant + "/index.html");
}
execFileSync(process.execPath, ["apps/benchmark/src/build-demo.mjs", "--npm"]);
execFileSync(process.execPath, [file, "--version"]);
