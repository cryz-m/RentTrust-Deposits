import assert from "node:assert/strict";
import test from "node:test";
import { safeEqualSecret } from "../server/auth/secret-compare.ts";

test("safeEqualSecret matches only identical non-empty secrets", () => {
  assert.equal(safeEqualSecret("s3cret", "s3cret"), true);
  assert.equal(safeEqualSecret("s3cret", "s3creT"), false);
  assert.equal(safeEqualSecret("s3cret", "s3cret-longer"), false);
  assert.equal(safeEqualSecret("", ""), false);
  assert.equal(safeEqualSecret(null, "s3cret"), false);
  assert.equal(safeEqualSecret(undefined, "s3cret"), false);
});
