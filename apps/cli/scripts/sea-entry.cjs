// Node SEA's built-in require cannot load files. Give Playwright its normal
// package layout in a private directory and keep user paths relative to cwd.
const { getAssetKeys, getRawAsset } = require("node:sea");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { tmpdir } = require("node:os");
const root = mkdtempSync(join(tmpdir(), "hei-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
for (const key of getAssetKeys()) {
  const dest = join(root, key);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, new Uint8Array(getRawAsset(key)));
}
process.env.AMCP_ROOT = root;
const entry = join(root, "bundle.cjs");
require("node:module").createRequire(entry)(entry);
