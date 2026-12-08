import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  computeOnRampFee,
  computePolicySettlement,
  evaluateCancellationPolicy,
} from "../lib/fee-policy.ts";
import { buildFiscalReceiptBreakdown } from "../lib/legal-cr.ts";
import { TestnetMockRailProvider } from "../server/payments/rail-provider.ts";
import { cancelDepositBeforeCheckIn, type LifecycleDeps } from "../server/deposits/lifecycle.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

test("50/50 fee policy: server settlement matches fiscal receipt across release, partial claim, and full retention", () => {
  const cases = [
    { depositGross: 500, retainedGross: 0, platformFeePercent: 1 },
    { depositGross: 500, retainedGross: 100, platformFeePercent: 1 },
    { depositGross: 250, retainedGross: 75, platformFeePercent: 1 },
    { depositGross: 500, retainedGross: 500, platformFeePercent: 1 },
  ];

  for (const c of cases) {
    const server = computePolicySettlement(c);
    const receipt = buildFiscalReceiptBreakdown({
      depositAmount: c.depositGross,
      retainedAmount: c.retainedGross,
      currency: "USD",
      platformFeePercent: c.platformFeePercent,
    });

    assert.equal(receipt.platformFee, server.escrowFees.platformFee);
    assert.equal(receipt.networkFee, server.escrowFees.trustlessWorkFee);
    assert.equal(receipt.guestFeeShare, server.guestEscrowFeeShare);
    assert.equal(receipt.hostFeeShare, server.hostEscrowFeeShare);
    assert.equal(receipt.refundedNetAmount, server.guestNet);
    assert.equal(receipt.retainedNetAmount, server.hostNet);
    assert.match(receipt.summaryText, /50\/50/);
    assert.match(receipt.summaryText, /tipo de cambio vigente/);
  }
});

test("SINPE discount vs CARD on-ramp fees split 50/50 in both fee-policy and payment rail", () => {
  const sinpe = computeOnRampFee(500, "SINPE");
  assert.equal(sinpe.onRampFee, 0);
  assert.equal(sinpe.guestOnRampShare, 0);
  assert.equal(sinpe.hostOnRampShare, 0);
  assert.equal(sinpe.sinpeSavings, 14.8);

  const card = computeOnRampFee(500, "CARD");
  assert.equal(card.onRampFee, 14.8);
  assert.equal(card.guestOnRampShare, 7.4);
  assert.equal(card.hostOnRampShare, 7.4);
  assert.equal(card.sinpeSavings, 0);

  const rail = new TestnetMockRailProvider();
  const railCardSplit = rail.estimateFees({ amountUsd: 500, method: "CARD", policy: "SPLIT_50_50" });
  assert.equal(railCardSplit.feeAmount, card.onRampFee);
  assert.equal(railCardSplit.guestChargedAmount, 500 + card.guestOnRampShare);
  assert.equal(railCardSplit.hostFeeAmount, card.hostOnRampShare);
});

test("cancellation policy: >= 2 days before check-in refunds guest; <= 1 day forfeits to host with IVA", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  const twoDays = evaluateCancellationPolicy({
    checkInAt: new Date("2026-12-12T12:00:00Z"),
    now,
  });
  assert.equal(twoDays.refundable, true);
  assert.equal(twoDays.recipient, "GUEST");
  assert.equal(twoDays.ivaApplicable, false);

  const oneDay = evaluateCancellationPolicy({
    checkInAt: new Date("2026-12-11T12:00:00Z"),
    now,
  });
  assert.equal(oneDay.refundable, false);
  assert.equal(oneDay.recipient, "HOST");
  assert.equal(oneDay.ivaApplicable, true);
});

test("cancelDepositBeforeCheckIn with <= 1 day before check-in forfeits deposit to host instead of refunding guest", async () => {
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const now = new Date("2026-12-10T12:00:00Z");
  const checkInAt = new Date("2026-12-11T06:00:00Z"); // 18h before check-in (<= 1 day)
  const payouts: Array<{ amountUsd: number; beneficiaryReference?: string }> = [];
  const auditEvents: Array<Record<string, unknown>> = [];

  const escrowRecord = {
    id: "esc_late",
    depositRequestId: "dep_late",
    contractId: "C_ESCROW_LATE",
    approverAddress: tw.userKey("host_1").publicKey(),
    serviceProviderAddress: tw.userKey("guest_1").publicKey(),
    releaseSignerAddress: tw.platform.releaseSigner.publicKey(),
    releaseTxHash: null as string | null,
    releasedToGuestAmount: "0" as unknown,
    releasedToHostAmount: "0" as unknown,
    resolvedAt: null as Date | null,
  };
  const deposit = {
    id: "dep_late",
    publicSlug: "villa-late",
    currency: "USDC",
    hostId: "host_1",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    amount: "300.000000",
    status: "FUNDED" as const,
    checkInAt,
    checkoutAt: new Date("2026-12-13T12:00:00Z"),
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: tw.userKey("host_1").publicKey() },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: tw.userKey("guest_1").publicKey() },
    escrowRecord,
  };
  tw.state.balance = 300;

  const deps: LifecycleDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit, update: async ({ data }) => Object.assign(deposit, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord, data) },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => { auditEvents.push(data); return data; } },
    },
    ...tw.deps,
    paymentRail: {
      initiatePayout: async (input) => {
        payouts.push({ amountUsd: input.amountUsd, beneficiaryReference: input.beneficiaryReference });
        return {
          payoutId: "payout_late",
          depositRequestId: input.depositRequestId,
          method: input.method,
          status: "COMPLETED",
          amountUsd: input.amountUsd,
          destinationPublicKey: input.destinationPublicKey,
          settlementReference: "ref_late",
          mode: "simulated",
        };
      },
    },
    transitionStatus: async (input) => {
      auditEvents.push(input as unknown as Record<string, unknown>);
      return { ...deposit, status: input.toStatus };
    },
  };

  const res = await cancelDepositBeforeCheckIn(
    { depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", reason: "Last-minute change", now },
    deps,
  );

  assert.equal(res.refunded, false);
  assert.equal(res.cancellationPolicy.recipient, "HOST");
  assert.equal(res.cancellationPolicy.ivaApplicable, true);
  assert.equal(res.escrow?.releasedToGuestAmount, 0);
  assert.equal(res.escrow?.releasedToHostAmount, 296.1);
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].beneficiaryReference, "host@example.com");
  assert.equal(payouts[0].amountUsd, 296.1);
});

test("UI and legal terms never promise 'sin cargos' when fees apply", () => {
  const files = [
    new URL("../components/guest-payment-flow.tsx", import.meta.url),
    new URL("../components/guest-claim-response-card.tsx", import.meta.url),
    new URL("../app/legal/terms/page.tsx", import.meta.url),
  ];

  for (const fileUrl of files) {
    const content = readFileSync(fileUrl, "utf8");
    assert.doesNotMatch(content, /sin cargos/i, `${fileUrl.pathname} must not claim 'sin cargos'`);
  }
});
