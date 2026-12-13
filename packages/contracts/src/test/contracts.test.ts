import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalize, checkImportLimits, digestMapping } from "../index.js";

test("digestMapping is stable across key order and differs across content", () => {
  const a = { schemaVersion: "1.0.0", id: "x", checks: [1] };
  const reordered = { checks: [1], id: "x", schemaVersion: "1.0.0" };
  const changed = { schemaVersion: "1.0.0", id: "x", checks: [2] };
  assert.equal(digestMapping(a), digestMapping(reordered));
  assert.notEqual(digestMapping(a), digestMapping(changed));
  assert.match(digestMapping(a), /^[0-9a-f]{64}$/);
});

test("canonicalize handles nested structures deterministically", () => {
  assert.equal(canonicalize({ b: [1, { d: null, c: "x" }], a: true }), '{"a":true,"b":[1,{"c":"x","d":null}]}');
});

test("import limits: size and nesting enforced before parsing", () => {
  assert.deepEqual(checkImportLimits('{"a":1}'), []);
  assert.ok(checkImportLimits("x".repeat(1024 * 1024 + 1)).some((p) => p.includes("bytes")));
  assert.ok(checkImportLimits(`${"[".repeat(21)}${"]".repeat(21)}`).some((p) => p.includes("nesting")));
  assert.deepEqual(checkImportLimits('["quoted { brackets"]'), []); // strings don't count as nesting
});
