import assert from "node:assert/strict";
import test from "node:test";
import { parseKycLegalHoldBody } from "../server/kyc/legal-hold-request.ts";

test("legal hold payload requires a real boolean", () => {
  assert.deepEqual(parseKycLegalHoldBody({ legalHold: true, reason: "Case 26-000123" }), {
    legalHold: true,
    reason: "Case 26-000123",
  });
  assert.deepEqual(parseKycLegalHoldBody({ legalHold: false }), {
    legalHold: false,
    reason: undefined,
  });

  // A missing or non-boolean value must be rejected, never coerced to false
  // (which would silently release an existing hold).
  for (const body of [
    null,
    undefined,
    "true",
    [],
    {},
    { legalHold: "true" },
    { legalHold: "false" },
    { legalHold: 1 },
    { legalHold: 0 },
    { legalHold: null },
    { legalHold: undefined },
  ]) {
    assert.equal(parseKycLegalHoldBody(body), null, JSON.stringify(body));
  }
});
