import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "hei-npm-"));
const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8" });
try {
  const [pack] = JSON.parse(npm(["pack", "--json", "--pack-destination", dir], process.cwd()));
  for (const { path } of pack.files) {
    assert.ok(/^(README.md|LICENSE|package.json|dist\/npm\/)/.test(path), path);
    assert.doesNotMatch(path, /canary|\.env|node_modules|report\.json|artifacts\//);
  }
  npm(["install", "--ignore-scripts", "--no-fund", "--no-audit", join(dir, pack.filename)], dir);
  const meta = JSON.parse(readFileSync(join(dir, "node_modules", pack.name, "package.json")));
  assert.equal(meta.private, undefined);
  assert.deepEqual(Object.keys(meta.dependencies), ["playwright"]);
  const run = (...args) =>
    execFileSync(join(dir, "node_modules/.bin/hei-web"), args, { cwd: dir, encoding: "utf8" });
  assert.ok(run("--version").includes(pack.version));
  const browser = process.argv[2] ? ["--browser-path", process.argv[2]] : [];
  const suite = JSON.parse(
    run("benchmark", "run", "--adapter", "simulated", "--out", "run", "--json", ...browser),
  );
  assert.equal(suite.total, 16);
  assert.equal(suite.failures, 0);
  assert.match(run("compare", "run/AD-003/broken/report.json", "run/AD-003/fixed/report.json"), /resolved/);
  console.log(pack.id, "passed isolated installation, 16 benchmark checks and report comparison.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
