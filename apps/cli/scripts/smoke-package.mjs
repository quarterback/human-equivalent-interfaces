import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const dir = mkdtempSync(join(tmpdir(), "hei-smoke-"));
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version;
const name = `hei-v${version}-${process.platform}-${process.arch}`;
const binary = join(dir, "hei");
const run = (...args) => execFileSync(binary, args, {
  cwd: dir, encoding: "utf8", timeout: 120000,
  env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin", TMPDIR: tmpdir() },
});
try {
  copyFileSync(new URL("../../../artifacts/pkg/" + name, import.meta.url), binary);
  assert.ok(run("--version").includes(version));
  const result = JSON.parse(run("benchmark", "run", "--case", "AD-003", "--json",
    "--browser-path", process.argv[2] || chromium.executablePath(), "--out", "run"));
  assert.equal(result.total, 2);
  assert.equal(result.failures, 0);
  const before = "run/AD-003/broken/report.json";
  assert.match(run("report", before, "--format", "text"), /agent_advantage/);
  assert.match(run("compare", before, "run/AD-003/fixed/report.json"), /resolved/);
  console.log(name + " passed standalone benchmark, report and comparison checks");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
