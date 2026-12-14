import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runSuite } from "../suite.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const ADAPTER = process.env.ADAPTER === "native" ? "native" : "simulated";
const OUT_DIR = process.env.OUT_DIR ?? join(REPO_ROOT, "artifacts", `suite-${ADAPTER}`);

runSuite({
  casesRoot: join(REPO_ROOT, "cases"),
  publicRoot: join(REPO_ROOT, "apps/benchmark/public"),
  outDir: OUT_DIR,
  adapter: ADAPTER,
  log: (line) => console.log(line),
}).then(
  (r) => {
    if (r.failures > 0) {
      console.log("\nbenchmark FAILED: actual results differ from expected results");
      process.exitCode = 1;
      return;
    }
    console.log("\nbenchmark OK: actual outcomes match expected outcomes (including known defects)");
  },
  (err) => {
    console.error(err);
    process.exitCode = 4;
  },
);
