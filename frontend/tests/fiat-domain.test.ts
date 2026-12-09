import assert from "node:assert/strict";
import test from "node:test";
import {
  BENEFICIARY_CIPHERTEXT_VERSION,
  BeneficiaryCryptoError,
  ForbiddenBeneficiaryFieldError,
  InvalidPaymentIntentTransitionError,
  InvalidPayoutTransitionError,
  LedgerBalanceError,
  PAYMENT_INTENT_STATUSES,
  PAYMENT_INTENT_TRANSITIONS,
  PAYOUT_ENCRYPTION_KEY_ENV,
  PAYOUT_STATUSES,
  PAYOUT_TRANSITIONS,
  assertBalancedLedgerLines,
  assertNoForbiddenPaymentCardFields,
  assertPaymentIntentTransition,
  assertPayoutTransition,
  canTransitionPaymentIntentStatus,
  canTransitionPayoutStatus,
  decryptBeneficiaryAccountData,
  encryptBeneficiaryAccountData,
  extractBeneficiaryAccountMask,
  getAllowedPaymentIntentTransitions,
  getAllowedPayoutTransitions,
  getPayoutEncryptionKey,
  isTerminalPaymentIntentStatus,
  isTerminalPayoutStatus,
  maskBeneficiaryAccount,
  toLedgerMicroUnits,
} from "../lib/fiat-domain.ts";
import { KYC_ENCRYPTION_KEY_ENV } from "../lib/kyc-crypto.ts";

const KEY_A = Buffer.from("a".repeat(64), "hex");
const KEY_B = Buffer.from("b".repeat(64), "hex");

test("PaymentIntentStatus happy paths, refund, and terminal guards", () => {
  assert.equal(canTransitionPaymentIntentStatus("CREATED", "PENDING"), true);
  assert.equal(canTransitionPaymentIntentStatus("CREATED", "PROCESSING"), true);
  assert.equal(canTransitionPaymentIntentStatus("PENDING", "PROCESSING"), true);
  assert.equal(canTransitionPaymentIntentStatus("PENDING", "CONFIRMED"), true);
  assert.equal(canTransitionPaymentIntentStatus("PROCESSING", "CONFIRMED"), true);
  assert.equal(canTransitionPaymentIntentStatus("CONFIRMED", "REFUNDED"), true);

  for (const status of PAYMENT_INTENT_STATUSES) {
    assert.equal(canTransitionPaymentIntentStatus(status, status), false);
  }

  assert.equal(canTransitionPaymentIntentStatus("CREATED", "CONFIRMED"), false);
  assert.equal(canTransitionPaymentIntentStatus("CREATED", "REFUNDED"), false);
  assert.equal(canTransitionPaymentIntentStatus("CONFIRMED", "FAILED"), false);

  for (const terminal of ["FAILED", "EXPIRED", "REFUNDED"] as const) {
    assert.equal(isTerminalPaymentIntentStatus(terminal), true);
    assert.deepEqual(getAllowedPaymentIntentTransitions(terminal), []);
    for (const target of PAYMENT_INTENT_STATUSES) {
      assert.equal(canTransitionPaymentIntentStatus(terminal, target), false);
    }
  }
  assert.equal(isTerminalPaymentIntentStatus("CONFIRMED"), false);

  assert.doesNotThrow(() => assertPaymentIntentTransition("PENDING", "CONFIRMED"));
  assert.throws(
    () => assertPaymentIntentTransition("CREATED", "REFUNDED"),
    (error: unknown) => {
      assert.ok(error instanceof InvalidPaymentIntentTransitionError);
      assert.equal(error.fromStatus, "CREATED");
      assert.equal(error.toStatus, "REFUNDED");
      assert.deepEqual(error.allowedStatuses, PAYMENT_INTENT_TRANSITIONS.CREATED);
      return true;
    },
  );
});

test("PayoutStatus happy paths, return handling, and terminal guards", () => {
  assert.equal(canTransitionPayoutStatus("CREATED", "PENDING"), true);
  assert.equal(canTransitionPayoutStatus("CREATED", "PROCESSING"), true);
  assert.equal(canTransitionPayoutStatus("PENDING", "PROCESSING"), true);
  assert.equal(canTransitionPayoutStatus("PENDING", "PAID"), true);
  assert.equal(canTransitionPayoutStatus("PROCESSING", "PAID"), true);
  assert.equal(canTransitionPayoutStatus("PROCESSING", "RETURNED"), true);
  assert.equal(canTransitionPayoutStatus("PAID", "RETURNED"), true);

  for (const status of PAYOUT_STATUSES) {
    assert.equal(canTransitionPayoutStatus(status, status), false);
  }

  assert.equal(canTransitionPayoutStatus("CREATED", "PAID"), false);
  assert.equal(canTransitionPayoutStatus("PAID", "FAILED"), false);

  for (const terminal of ["FAILED", "RETURNED"] as const) {
    assert.equal(isTerminalPayoutStatus(terminal), true);
    assert.deepEqual(getAllowedPayoutTransitions(terminal), []);
    for (const target of PAYOUT_STATUSES) {
      assert.equal(canTransitionPayoutStatus(terminal, target), false);
    }
  }
  assert.equal(isTerminalPayoutStatus("PAID"), false);

  assert.doesNotThrow(() => assertPayoutTransition("PROCESSING", "PAID"));
  assert.throws(
    () => assertPayoutTransition("CREATED", "RETURNED"),
    (error: unknown) => {
      assert.ok(error instanceof InvalidPayoutTransitionError);
      assert.equal(error.fromStatus, "CREATED");
      assert.equal(error.toStatus, "RETURNED");
      assert.deepEqual(error.allowedStatuses, PAYOUT_TRANSITIONS.CREATED);
      return true;
    },
  );
});

test("assertBalancedLedgerLines accepts balanced multi-line and multi-currency entries", () => {
  assert.equal(toLedgerMicroUnits("100.123456"), 100_123_456n);
  assert.equal(toLedgerMicroUnits(0.1), 100_000n);
  assert.equal(toLedgerMicroUnits("0"), 0n);

  assert.doesNotThrow(() =>
    assertBalancedLedgerLines([
      { account: "fiat:clearing:sinpe", debit: "100.50", credit: "0", currency: "USD" },
      { account: "escrow:liability:dep_1", debit: "0", credit: "100.20", currency: "USD" },
      { account: "fee:platform:revenue", debit: "0", credit: "0.30", currency: "USD" },
      { account: "fx:clearing:crc", debit: "51000.000001", credit: 0, currency: "crc" },
      { account: "fx:settlement:crc", debit: 0, credit: "51000.000001", currency: "CRC" },
    ]),
  );

  // Floating-point classic 0.1 + 0.2 === 0.3 must balance exactly in micro-units
  assert.doesNotThrow(() =>
    assertBalancedLedgerLines([
      { account: "cash", debit: 0.3, credit: 0, currency: "USDC" },
      { account: "a", debit: 0, credit: 0.1, currency: "USDC" },
      { account: "b", debit: 0, credit: 0.2, currency: "USDC" },
    ]),
  );
});

test("assertBalancedLedgerLines rejects unbalanced, negative, zero, dual-sided, and malformed lines", () => {
  assert.throws(() => assertBalancedLedgerLines([]), LedgerBalanceError);

  // Unbalanced by 1 micro-unit
  assert.throws(
    () =>
      assertBalancedLedgerLines([
        { account: "cash", debit: "100.000001", credit: "0", currency: "USD" },
        { account: "liability", debit: "0", credit: "100.000000", currency: "USD" },
      ]),
    LedgerBalanceError,
  );

  // Balanced in total across currencies, but unbalanced per currency
  assert.throws(
    () =>
      assertBalancedLedgerLines([
        { account: "cash_usd", debit: "100", credit: "0", currency: "USD" },
        { account: "cash_crc", debit: "0", credit: "100", currency: "CRC" },
      ]),
    LedgerBalanceError,
  );

  // Negative amount
  assert.throws(
    () =>
      assertBalancedLedgerLines([
        { account: "cash", debit: "-10", credit: "0", currency: "USD" },
        { account: "liability", debit: "0", credit: "-10", currency: "USD" },
      ]),
    LedgerBalanceError,
  );

  // Both sides zero
  assert.throws(
    () =>
      assertBalancedLedgerLines([
        { account: "cash", debit: "0", credit: "0", currency: "USD" },
        { account: "liability", debit: "0", credit: "0", currency: "USD" },
      ]),
    LedgerBalanceError,
  );

  // Both sides positive
  assert.throws(
    () =>
      assertBalancedLedgerLines([
        { account: "cash", debit: "10", credit: "5", currency: "USD" },
        { account: "liability", debit: "5", credit: "10", currency: "USD" },
      ]),
    LedgerBalanceError,
  );

  // Precision beyond 6 decimals
  assert.throws(() => toLedgerMicroUnits("1.0000001"), LedgerBalanceError);
  assert.throws(() => toLedgerMicroUnits(Number.NaN), LedgerBalanceError);
});

test("beneficiary account encryption round-trips, masks safely, and never leaks plaintext", () => {
  const bankData = {
    iban: "CR05015202001026284066",
    bankCode: "BNCR",
    bankName: "Banco Nacional",
  };

  const ciphertext = encryptBeneficiaryAccountData(bankData, KEY_A);
  assert.match(
    ciphertext,
    new RegExp(
      `^${BENEFICIARY_CIPHERTEXT_VERSION}\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$`,
    ),
  );
  assert.equal(ciphertext.includes("CR05015202001026284066"), false);
  assert.equal(ciphertext.includes("4066"), false);

  const decrypted = decryptBeneficiaryAccountData(ciphertext, KEY_A);
  assert.deepEqual(decrypted, bankData);

  const second = encryptBeneficiaryAccountData(bankData, KEY_A);
  assert.notEqual(ciphertext, second, "fresh random IV must be generated per encryption");

  assert.equal(maskBeneficiaryAccount("CR05 0152 0200 1026 2840 66"), "****4066");
  assert.equal(maskBeneficiaryAccount("8888-1234"), "****1234");
  assert.equal(maskBeneficiaryAccount("123"), "****");
  assert.equal(extractBeneficiaryAccountMask(bankData), "****4066");
  assert.equal(extractBeneficiaryAccountMask({ sinpePhone: "8888-9999" }), "****9999");

  assert.throws(() => decryptBeneficiaryAccountData(ciphertext, KEY_B), BeneficiaryCryptoError);
  const parts = ciphertext.split(".");
  // Always change the first character: replacing the tail with a fixed value is a no-op
  // whenever the payload already ends with it, which made this test flaky.
  const flipped = parts[3][0] === "A" ? "B" : "A";
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${flipped}${parts[3].slice(1)}`;
  assert.notEqual(tampered, ciphertext);
  assert.throws(() => decryptBeneficiaryAccountData(tampered, KEY_A), BeneficiaryCryptoError);
});

test("beneficiary encryption rejects PAN, CVV, and other cardholder keys", () => {
  assert.throws(
    () =>
      encryptBeneficiaryAccountData(
        { iban: "CR05015202001026284066", pan: "4111111111111111" },
        KEY_A,
      ),
    ForbiddenBeneficiaryFieldError,
  );
  assert.throws(
    () =>
      encryptBeneficiaryAccountData(
        { sinpePhone: "88881234", nested: { card_cvv: "123", cvv: "123" } },
        KEY_A,
      ),
    ForbiddenBeneficiaryFieldError,
  );
  assert.throws(
    () => assertNoForbiddenPaymentCardFields({ meta: [{ cardNumber: "4111" }] }),
    ForbiddenBeneficiaryFieldError,
  );
  assert.throws(
    () => assertNoForbiddenPaymentCardFields({ security_code: "999" }),
    ForbiddenBeneficiaryFieldError,
  );
  assert.throws(
    () => encryptBeneficiaryAccountData({ bankName: "Empty" }, KEY_A),
    BeneficiaryCryptoError,
  );
});

test("payout encryption key loading prefers PAYOUT_ENCRYPTION_KEY, falls back to KYC_ENCRYPTION_KEY, and fails closed in production", () => {
  const payoutKeyEnv = {
    [PAYOUT_ENCRYPTION_KEY_ENV]: "d".repeat(64),
    [KYC_ENCRYPTION_KEY_ENV]: "e".repeat(64),
    NODE_ENV: "production",
  } as unknown as NodeJS.ProcessEnv;
  assert.equal(getPayoutEncryptionKey(payoutKeyEnv).toString("hex"), "d".repeat(64));

  const fallbackToKycEnv = {
    [KYC_ENCRYPTION_KEY_ENV]: "e".repeat(64),
    NODE_ENV: "production",
  } as unknown as NodeJS.ProcessEnv;
  assert.equal(getPayoutEncryptionKey(fallbackToKycEnv).toString("hex"), "e".repeat(64));

  assert.throws(
    () =>
      getPayoutEncryptionKey({
        [PAYOUT_ENCRYPTION_KEY_ENV]: "replace-with-key",
        [KYC_ENCRYPTION_KEY_ENV]: "replace-with-64-hex-character-kyc-key",
        NODE_ENV: "production",
      } as NodeJS.ProcessEnv),
    BeneficiaryCryptoError,
  );

  assert.equal(getPayoutEncryptionKey({ NODE_ENV: "test" } as NodeJS.ProcessEnv).length, 32);
});

test("ledger micro-units: exact numbers, exponent forms, Decimal(18,6) bound, no PROCESSING->EXPIRED", () => {
  assert.equal(toLedgerMicroUnits(0.1 + 0.2), 300000n);
  assert.equal(toLedgerMicroUnits(1e-6), 1n);
  assert.throws(() => toLedgerMicroUnits(1e21));
  assert.throws(() => toLedgerMicroUnits("1000000000000.000000"));
  assert.equal(toLedgerMicroUnits("999999999999.999999"), 999999999999999999n);
  assert.equal(canTransitionPaymentIntentStatus("PROCESSING", "EXPIRED"), false);
});
