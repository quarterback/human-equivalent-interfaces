import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeValidator, checkImportLimits } from "@accessiblemcp/contracts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CASE_MAPPING = readFileSync(join(HERE, "../../../../cases/AD-003/mapping.json"), "utf8");

test("the AD-003 mapping validates against the v1 schema", () => {
  const result = makeValidator().validateMapping(JSON.parse(CASE_MAPPING));
  assert.deepEqual(result.issues, []);
  assert.equal(result.valid, true);
});

test("unknown operations and keys outside the fixed lists are rejected offline", () => {
  const doc = JSON.parse(CASE_MAPPING);
  doc.human.steps = [{ op: "hover", checkpoint: "x" }];
  const result = makeValidator().validateMapping(doc);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((i) => i.pointer === "/human/steps/0/op"));
});

test("press accepts only the fixed key list", () => {
  const doc = JSON.parse(CASE_MAPPING);
  doc.human.steps = [{ op: "press", key: "KeyA" }];
  const result = makeValidator().validateMapping(doc);
  assert.equal(result.valid, false);
  const ok = JSON.parse(CASE_MAPPING);
  ok.human.steps = [{ op: "press", key: "Tab" }, { op: "observe", checkpoint: "before-entry" }];
  assert.equal(makeValidator().validateMapping(ok).valid, true);
});

test("unsupported major versions are rejected with a correction", () => {
  const doc = JSON.parse(CASE_MAPPING);
  doc.schemaVersion = "2.0.0";
  const result = makeValidator().validateMapping(doc);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((i) => i.pointer === "/schemaVersion" && i.correction.includes("migrate")));
});

test("unknown tool aliases and checkpoints are cross-checked with pointers", () => {
  const doc = JSON.parse(CASE_MAPPING);
  doc.checks[0].agentSource.tool = "ghost";
  doc.checks[0].checkpoint = "never-observed";
  const result = makeValidator().validateMapping(doc);
  assert.ok(result.issues.some((i) => i.pointer === "/checks/gross-income/agentSource/tool"));
  assert.ok(result.issues.some((i) => i.pointer === "/checks/gross-income/checkpoint"));
});

test("import limits: depth and size", () => {
  assert.deepEqual(checkImportLimits(CASE_MAPPING), []);
  const deep = `${"[".repeat(25)}${"]".repeat(25)}`;
  assert.ok(checkImportLimits(deep).some((p) => p.includes("nesting")));
});
