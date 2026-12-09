import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSupportedEscrowCurrency,
  isSupportedEscrowCurrency,
  SUPPORTED_ESCROW_CURRENCY,
  UnsupportedEscrowCurrencyError,
} from "../lib/escrow-currency.ts";

test("assertSupportedEscrowCurrency accepts USDC and rejects CRC or other currencies with 422", () => {
  assert.equal(SUPPORTED_ESCROW_CURRENCY, "USDC");
  assert.equal(isSupportedEscrowCurrency("USDC"), true);
  assert.equal(assertSupportedEscrowCurrency("USDC"), "USDC");

  for (const invalid of ["CRC", "USD", "EUR", "", null, undefined]) {
    assert.equal(isSupportedEscrowCurrency(invalid), false);
    assert.throws(
      () => assertSupportedEscrowCurrency(invalid),
      (error: unknown) =>
        error instanceof UnsupportedEscrowCurrencyError &&
        error.status === 422 &&
        /USDC/i.test(error.message),
    );
  }
});
