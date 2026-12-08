/**
 * Fiat E2E scenarios (issue #70) run against the deterministic fake provider, the in-memory payment
 * orchestrator harness, and the in-memory double-entry ledger. They run in normal `pnpm test`.
 *
 * Scenarios that need code not in this base (on/off-ramp, KYC gate, FX quotes) are declared as
 * skipped tests with a TODO. The real sandbox harness lives in `tests-live/fiat-sandbox-e2e.live.ts`.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { EscrowServiceError, fundDepositEscrow } from "../server/deposits/escrow.ts";
import { getDepositLedgerReport } from "../server/ledger/reports.ts";
import {
  recordEscrowFundedEntries,
  recordEscrowReleasedOrSplitEntries,
  recordFiatIntentConfirmedEntries,
  recordPayoutSettledEntries,
} from "../server/ledger/service.ts";
import {
  confirmPaymentIntent,
  createPaymentIntentForDeposit,
  getPaymentIntentStatus,
  processPaymentWebhook,
} from "../server/payments/orchestrator.ts";
import { signWebhookPayload } from "../server/payments/webhook-signature.ts";
import { FakeFiatProvider, FakeProviderError } from "./helpers/fiat-fake-provider.ts";
import { createInMemoryLedgerHarness } from "./helpers/ledger-harness.ts";
import { createPaymentHarness } from "./helpers/payment-harness.ts";

const GUEST = { actorId: "guest_1", actorRole: "GUEST" } as const;
const PROVIDER = "testnet-mock-rail";

function createScenario(options?: Parameters<typeof createPaymentHarness>[0]) {
  const provider = new FakeFiatProvider();
  const payments = createPaymentHarness({ ...options, provider });
  const ledger = createInMemoryLedgerHarness();
  return { provider, payments, ledger };
}
type Scenario = ReturnType<typeof createScenario>;

async function createIntent(s: Scenario, key: string, extra?: { now?: Date; ttlMs?: number }) {
  return createPaymentIntentForDeposit(
    { depositRequestId: "dep_1", ...GUEST, method: "CARD", idempotencyKey: key, ...extra },
    s.payments.deps,
  );
}

async function sendWebhook(
  s: Scenario,
  event: { eventId: string; status: string; paymentIntentId: string },
  now = new Date(),
) {
  const rawBody = JSON.stringify({ eventType: `payment.${event.status.toLowerCase()}`, ...event });
  return processPaymentWebhook(
    {
      provider: PROVIDER,
      rawBody,
      signatureHeader: signWebhookPayload({
        rawBody,
        secret: s.payments.webhookSecret,
        timestampSeconds: Math.floor(now.getTime() / 1000),
      }),
      now,
    },
    s.payments.deps,
  );
}

/** Mirrors what the settlement glue does once an intent is CONFIRMED (idempotent via transactionId). */
async function postConfirmedIntentToLedger(s: Scenario, paymentIntentId: string) {
  const intent = s.payments.paymentIntents.get(paymentIntentId)!;
  return recordFiatIntentConfirmedEntries(
    {
      depositRequestId: String(intent.depositRequestId),
      paymentIntentId,
      fiatCurrency: "USD",
      grossFiatAmount: String(intent.fiatAmount),
      providerFeeAmount: "7.55",
    },
    s.ledger.serviceDeps,
  );
}

async function fundEscrow(s: Scenario, paymentIntentId: string) {
  const funded = await fundDepositEscrow(
    { depositRequestId: "dep_1", ...GUEST, paymentIntentId },
    s.payments.escrowDeps,
  );
  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_1",
      paymentIntentId,
      escrowRecordId: String(funded.escrow.id),
      fiatCurrency: "USD",
      fiatClearedAmount: "250.00",
      usdcFundedAmount: "250.00",
    },
    s.ledger.serviceDeps,
  );
  return funded;
}

async function assertLedgerBalanced(s: Scenario, depositId = "dep_1") {
  const report = await getDepositLedgerReport(depositId, s.ledger.serviceDeps);
  assert.equal(report.isBalanced, true, "ledger must be balanced");
  for (const [currency, summary] of Object.entries(report.summaryByCurrency)) {
    assert.equal(summary.totalDebit, summary.totalCredit, `${currency} debits must equal credits`);
  }
  return report;
}

function assertNoLedgerActivity(s: Scenario) {
  assert.equal(s.ledger.ledgerEntries.length, 0, "no ledger entries expected");
}

const isConflict = (e: unknown) => e instanceof EscrowServiceError && e.status === 409;
const hasStatus = (status: number) => (e: unknown) => (e as { status?: number }).status === status;

test("scenario 1: successful payment confirms via webhook, funds escrow, and reconciles ledger", async () => {
  const s = createScenario();
  const created = await createIntent(s, "e2e_success");
  const piId = created.paymentIntent.id;

  await sendWebhook(s, { eventId: "evt_ok_1", status: "CONFIRMED", paymentIntentId: piId });
  const confirmed = await confirmPaymentIntent(
    { paymentIntentId: piId, ...GUEST },
    s.payments.deps,
  );
  assert.equal(confirmed.paymentIntent.status, "CONFIRMED");
  assert.equal(confirmed.source, "persisted");
  assert.equal(s.provider.calls.pollStatus, 0, "verified webhook must not need a poll");

  await postConfirmedIntentToLedger(s, piId);
  const funded = await fundEscrow(s, piId);

  assert.equal((funded.deposit as { status: string }).status, "FUNDED");
  assert.equal(s.payments.deposits.get("dep_1")!.status, "FUNDED");
  assert.equal(funded.escrow.paymentIntentId, piId);
  assert.ok(funded.escrow.fundTxHash, "escrow must record the fund tx hash");

  const report = await assertLedgerBalanced(s);
  assert.equal(report.summaryByCurrency.USD?.remainingGuestRefundable, "0.000000");
  assert.equal(report.summaryByCurrency.USD?.providerFees, "7.550000");
  assert.equal(report.summaryByCurrency.USDC?.remainingGuestRefundable, "250.000000");
});

test("scenario 2a: expired payment never funds escrow nor touches the ledger", async () => {
  const s = createScenario();
  const createdAt = new Date("2026-12-08T00:00:00.000Z");
  const created = await createIntent(s, "e2e_expired", { now: createdAt, ttlMs: 15 * 60_000 });
  const piId = created.paymentIntent.id;

  const read = await getPaymentIntentStatus(
    { paymentIntentId: piId, ...GUEST, now: new Date("2026-12-08T00:30:00.000Z") },
    s.payments.deps,
  );
  assert.equal(read.status, "EXPIRED");
  assert.equal(read.nextStep.type, "RETRY_PAYMENT");

  await assert.rejects(() => fundEscrow(s, piId), isConflict);
  assert.equal(s.payments.deposits.get("dep_1")!.status, "PENDING_FUND");
  assert.equal(s.payments.escrows.get("esc_1")!.fundTxHash, null);
  assertNoLedgerActivity(s);
});

test("scenario 2b: provider-cancelled payment is FAILED and cannot be revived by a later CONFIRMED webhook", async () => {
  const s = createScenario();
  const created = await createIntent(s, "e2e_cancelled");
  const piId = created.paymentIntent.id;

  const cancelled = await sendWebhook(s, {
    eventId: "evt_cx_1",
    status: "CANCELLED",
    paymentIntentId: piId,
  });
  assert.equal(cancelled.ignored, false);
  assert.equal(s.payments.paymentIntents.get(piId)!.status, "FAILED");

  const late = await sendWebhook(s, {
    eventId: "evt_cx_2",
    status: "CONFIRMED",
    paymentIntentId: piId,
  });
  assert.equal(late.ignored, true);
  assert.equal(s.payments.paymentIntents.get(piId)!.status, "FAILED");

  await assert.rejects(
    () => confirmPaymentIntent({ paymentIntentId: piId, ...GUEST }, s.payments.deps),
    hasStatus(409),
  );
  await assert.rejects(() => fundEscrow(s, piId), isConflict);
  assert.equal(s.payments.deposits.get("dep_1")!.status, "PENDING_FUND");
  assertNoLedgerActivity(s);
});

test("scenario 3: duplicate webhook (sequential and concurrent) applies once and ledger posts once", async () => {
  const s = createScenario();
  const created = await createIntent(s, "e2e_dup");
  const piId = created.paymentIntent.id;
  const event = { eventId: "evt_dup_1", status: "CONFIRMED", paymentIntentId: piId };
  const now = new Date();

  const first = await sendWebhook(s, event, now);
  const replay = await sendWebhook(s, event, now);
  assert.equal(first.deduplicated, false);
  assert.equal(replay.deduplicated, true);
  assert.equal(s.payments.paymentAttempts.length, 1);
  assert.equal(s.payments.webhookEvents.size, 1);

  const burst = await Promise.all([sendWebhook(s, event, now), sendWebhook(s, event, now)]);
  assert.ok(burst.every((r) => r.deduplicated));
  assert.equal(s.payments.paymentAttempts.length, 1);

  // Settlement glue retried per delivery stays idempotent: same transaction, no duplicate lines.
  const a = await postConfirmedIntentToLedger(s, piId);
  const b = await postConfirmedIntentToLedger(s, piId);
  assert.equal(a.idempotentReplay, false);
  assert.equal(b.idempotentReplay, true);
  assert.equal(s.ledger.ledgerEntries.length, a.entries.length);
  await assertLedgerBalanced(s);
});

test("scenario 4: out-of-order webhooks never regress a CONFIRMED intent", async () => {
  const s = createScenario();
  const created = await createIntent(s, "e2e_ooo");
  const piId = created.paymentIntent.id;

  await sendWebhook(s, { eventId: "evt_ooo_3", status: "CONFIRMED", paymentIntentId: piId });
  for (const [eventId, status] of [
    ["evt_ooo_1", "PROCESSING"],
    ["evt_ooo_2", "FAILED"],
    ["evt_ooo_0", "EXPIRED"],
  ] as const) {
    const res = await sendWebhook(s, { eventId, status, paymentIntentId: piId });
    assert.equal(res.ignored, true, `${status} after CONFIRMED must be ignored`);
    assert.equal(s.payments.paymentIntents.get(piId)!.status, "CONFIRMED");
  }
  assert.equal(s.payments.webhookEvents.size, 4);

  await postConfirmedIntentToLedger(s, piId);
  await fundEscrow(s, piId);
  assert.equal(s.payments.deposits.get("dep_1")!.status, "FUNDED");
  await assertLedgerBalanced(s);
});

test("scenario 5a: provider timeout/500 on intent creation leaves no state and a retry succeeds once", async () => {
  const s = createScenario();
  s.provider.failNextCreate("TIMEOUT", "HTTP_500");

  for (const fault of ["TIMEOUT", "HTTP_500"]) {
    await assert.rejects(
      () => createIntent(s, "e2e_retry_create"),
      (e: unknown) => e instanceof FakeProviderError && e.fault === fault,
    );
    assert.equal(s.payments.paymentIntents.size, 0, "failed creation must not persist an intent");
  }

  const ok = await createIntent(s, "e2e_retry_create");
  assert.equal(ok.idempotentReplay, false);
  assert.equal(s.payments.paymentIntents.size, 1);
  assert.equal(s.provider.calls.createDepositIntent, 3);

  const replay = await createIntent(s, "e2e_retry_create");
  assert.equal(replay.paymentIntent.id, ok.paymentIntent.id);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(s.provider.calls.createDepositIntent, 3, "replay must not hit the provider");
  assertNoLedgerActivity(s);
});

test("scenario 5b: provider timeout/500 while polling keeps the intent PENDING and a retry confirms", async () => {
  const s = createScenario();
  s.provider
    .failNextPoll("TIMEOUT", "HTTP_500")
    .setPollOutcome({ status: "CONFIRMED", providerStatus: "settled" });
  const created = await createIntent(s, "e2e_retry_poll");
  const piId = created.paymentIntent.id;

  for (const fault of ["TIMEOUT", "HTTP_500"]) {
    await assert.rejects(
      () => confirmPaymentIntent({ paymentIntentId: piId, ...GUEST }, s.payments.deps),
      (e: unknown) => e instanceof FakeProviderError && e.fault === fault,
    );
    assert.equal(s.payments.paymentIntents.get(piId)!.status, "PENDING");
    await assert.rejects(() => fundEscrow(s, piId), isConflict);
  }
  assertNoLedgerActivity(s);
  assert.equal(s.payments.deposits.get("dep_1")!.status, "PENDING_FUND");

  const confirmed = await confirmPaymentIntent(
    { paymentIntentId: piId, ...GUEST },
    s.payments.deps,
  );
  assert.equal(confirmed.source, "provider_poll");
  await postConfirmedIntentToLedger(s, piId);
  await fundEscrow(s, piId);
  assert.equal(s.payments.deposits.get("dep_1")!.status, "FUNDED");
  await assertLedgerBalanced(s);
});

test("scenario 5c: provider-reported FAILED on poll marks the intent FAILED without ledger activity", async () => {
  const s = createScenario();
  s.provider.setPollOutcome({
    status: "FAILED",
    providerStatus: "declined",
    errorMessage: "Card declined",
  });
  const created = await createIntent(s, "e2e_poll_failed");
  const piId = created.paymentIntent.id;

  await assert.rejects(
    () => confirmPaymentIntent({ paymentIntentId: piId, ...GUEST }, s.payments.deps),
    hasStatus(409),
  );
  const row = s.payments.paymentIntents.get(piId)!;
  assert.equal(row.status, "FAILED");
  assert.equal(row.failureReason, "Card declined");
  assertNoLedgerActivity(s);
});

test("scenario 12: cancellation after funding refunds the guest and clears every custody account", async () => {
  const s = createScenario();
  const created = await createIntent(s, "e2e_refund");
  const piId = created.paymentIntent.id;
  await sendWebhook(s, { eventId: "evt_rf_1", status: "CONFIRMED", paymentIntentId: piId });
  await postConfirmedIntentToLedger(s, piId);
  await fundEscrow(s, piId);

  await recordEscrowReleasedOrSplitEntries(
    {
      depositRequestId: "dep_1",
      referenceId: "cancel_1",
      currency: "USDC",
      fundedUsdcAmount: "250.00",
      guestRefundAmount: "250.00",
      hostPayableAmount: "0",
      platformFeeAmount: "0",
    },
    s.ledger.serviceDeps,
  );
  const payout = {
    depositRequestId: "dep_1",
    payoutId: "po_refund_1",
    beneficiaryRole: "GUEST" as const,
    usdcAmount: "250.00",
    payoutCurrency: "USD",
    payoutAmount: "250.00",
  };
  const first = await recordPayoutSettledEntries(payout, s.ledger.serviceDeps);
  const replay = await recordPayoutSettledEntries(payout, s.ledger.serviceDeps);
  assert.equal(first.idempotentReplay, false);
  assert.equal(replay.idempotentReplay, true, "refund payout must not double-post");

  const report = await assertLedgerBalanced(s);
  assert.equal(report.summaryByCurrency.USDC?.remainingGuestRefundable, "0.000000");
  assert.equal(report.summaryByCurrency.USDC?.remainingHostPayable, "0.000000");
  assert.equal(report.summaryByCurrency.USDC?.paidOutToGuest, "250.000000");
});

// Scenarios blocked on code that is not in this base. Keep the skeletons visible in CI output.
test(
  "scenario 6: KYC pending/rejected blocks payment",
  { skip: "TODO(#66): KYC gate not in this base" },
  () => {},
);
test(
  "scenario 7: insufficient funds on the provider",
  { skip: "TODO(#62): insufficient-funds outcome not modeled in this base" },
  () => {},
);
test(
  "scenario 8: expired FX quote is rejected",
  { skip: "TODO(#62): FX quotes not in this base" },
  () => {},
);
test(
  "scenario 9: release triggers a successful payout",
  { skip: "TODO(#63): off-ramp payout orchestration not in this base" },
  () => {},
);
test(
  "scenario 10: failed or returned payout",
  { skip: "TODO(#63): off-ramp payout orchestration not in this base" },
  () => {},
);
test(
  "scenario 11: chargeback after release",
  { skip: "TODO(#63): chargeback handling not in this base" },
  () => {},
);
