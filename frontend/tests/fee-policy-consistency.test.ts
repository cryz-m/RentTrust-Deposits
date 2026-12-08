import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  computeOnRampFee,
  computeOnChainPolicySplit,
  evaluateCancellationPolicy,
} from "../lib/fee-policy.ts";
import { buildFiscalReceiptBreakdown } from "../lib/legal-cr.ts";
import { TestnetMockRailProvider } from "../server/payments/rail-provider.ts";
import { cancelDepositBeforeCheckIn, type LifecycleDeps } from "../server/deposits/lifecycle.ts";
import { resolveEscrowSplit } from "../server/deposits/escrow-split.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

test("50/50 fee policy: on-chain split payouts match the fiscal receipt across claims and full retention", async () => {
  const cases = [
    { depositGross: 500, hostGross: 100 },
    { depositGross: 250, hostGross: 75 },
    { depositGross: 500, hostGross: 500 },
    { depositGross: 500, hostGross: 2 },
  ];

  for (const c of cases) {
    const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: c.depositGross });
    tw.state.disputed = true;
    const split = await resolveEscrowSplit({
      depositId: "dep_split", contractId: "C_SPLIT", depositGross: c.depositGross, hostGross: c.hostGross,
      host: { id: "host_1", email: "host@example.com" }, guest: { id: "guest_1", email: "guest@example.com" },
      alreadyDisputed: true, opener: { id: "guest_1", email: "guest@example.com" },
    }, tw.deps);
    const receipt = buildFiscalReceiptBreakdown({
      depositAmount: c.depositGross, retainedAmount: c.hostGross, currency: "USD", platformFeePercent: 1,
    });

    assert.equal(Math.round((split.hostDistribution + split.guestDistribution) * 1e7) / 1e7, c.depositGross, "distributions sum the balance");
    assert.ok(Math.abs(split.hostNet + split.guestNet + split.feesWithheld - c.depositGross) < 1e-6, "on-chain nets + fees equal the balance");
    assert.ok(Math.abs(split.hostPayoutAmount - receipt.retainedNetAmount) < 2e-6, `host payout matches receipt (${JSON.stringify(c)})`);
    assert.ok(Math.abs(split.guestPayoutAmount - receipt.refundedNetAmount) < 2e-6, `guest payout matches receipt (${JSON.stringify(c)})`);
    assert.match(receipt.summaryText, /50\/50/);
    assert.match(receipt.summaryText, /tipo de cambio vigente/);
  }
});

test("partial claim: on-chain allocations follow the 50/50 split, not a pro-rata split", () => {
  // 500 deposit, host claims 100: fees 6.5 split 3.25/3.25 → host 96.75, guest 396.75, no advance needed.
  const split = computeOnChainPolicySplit({ balance: 500, depositGross: 500, hostGross: 100, platformFeePercent: 1 });
  assert.equal(split.hostNet, 96.75);
  assert.equal(split.guestNet, 396.75);
  assert.equal(split.hostTopUp, 0);
  assert.equal(split.guestTopUp, 0);
});

test("full retention: RentTrust advances the guest's fee share to the host and records it as receivable", () => {
  const split = computeOnChainPolicySplit({ balance: 300, depositGross: 300, hostGross: 300, platformFeePercent: 1 });
  assert.equal(split.hostNet, 296.1);
  assert.equal(split.guestDistribution, 0);
  assert.equal(split.hostTopUp, 1.95);
  assert.equal(split.guestFeeReceivable, 1.95);
  assert.equal(split.hostPayoutAmount, 298.05);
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

test("cancellation policy: guest 48h+ refunds; guest under 48h forfeits with IVA; host cancel always refunds", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  const twoDays = evaluateCancellationPolicy({ checkInAt: new Date("2026-12-12T12:00:00Z"), cancelledBy: "GUEST", now });
  assert.equal(twoDays.refundable, true);
  assert.equal(twoDays.recipient, "GUEST");
  assert.equal(twoDays.ivaApplicable, false);

  const thirtySixHours = evaluateCancellationPolicy({ checkInAt: new Date("2026-12-12T00:00:00Z"), cancelledBy: "GUEST", now });
  assert.equal(thirtySixHours.refundable, false);
  assert.equal(thirtySixHours.recipient, "HOST");
  assert.equal(thirtySixHours.ivaApplicable, true);

  for (const cancelledBy of ["HOST", "ADMIN_MEDIATOR"] as const) {
    const late = evaluateCancellationPolicy({ checkInAt: new Date("2026-12-10T18:00:00Z"), cancelledBy, now });
    assert.equal(late.refundable, true, `${cancelledBy} late cancellation refunds the guest`);
    assert.equal(late.recipient, "GUEST");
  }

  assert.throws(() => evaluateCancellationPolicy({ checkInAt: "not-a-date", cancelledBy: "GUEST", now }), /Invalid check-in date/);
});

function createCancelHarness(opts: { checkInAt: Date | string }) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const payouts: Array<{ amountUsd: number; beneficiaryReference?: string }> = [];
  const auditEvents: Array<Record<string, unknown>> = [];
  const deposit = {
    id: "dep_late",
    publicSlug: "villa-late",
    currency: "USDC",
    hostId: "host_1",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    amount: "300.000000",
    status: "FUNDED" as const,
    checkInAt: opts.checkInAt,
    checkoutAt: new Date("2026-12-13T12:00:00Z"),
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: tw.userKey("host_1").publicKey() },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: tw.userKey("guest_1").publicKey() },
    escrowRecord: {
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
    },
  };
  tw.state.balance = 300;

  const deps: LifecycleDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }), update: async ({ data }) => Object.assign(deposit, data) },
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
  return { tw, deps, payouts, auditEvents };
}

const NOW = new Date("2026-12-10T12:00:00Z");
const LATE_CHECK_IN = new Date("2026-12-11T06:00:00Z"); // 18h before check-in

test("guest cancelling under 48h forfeits to host; host is paid the 50/50 net with RentTrust's advance", async () => {
  const h = createCancelHarness({ checkInAt: LATE_CHECK_IN });
  const res = await cancelDepositBeforeCheckIn(
    { depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", reason: "Last-minute change", now: NOW },
    h.deps,
  );
  const receipt = buildFiscalReceiptBreakdown({ depositAmount: 300, retainedAmount: 300, currency: "USDC", platformFeePercent: 1 });

  assert.equal(res.refunded, false);
  assert.equal(res.cancellationPolicy.recipient, "HOST");
  assert.equal(res.cancellationPolicy.ivaApplicable, true);
  assert.equal(res.escrow?.releasedToGuestAmount, 0);
  assert.equal(res.escrow?.releasedToHostAmount, 296.1, "escrow record keeps the on-chain net");
  assert.equal(h.payouts.length, 1);
  assert.equal(h.payouts[0].beneficiaryReference, "host@example.com");
  assert.equal(h.payouts[0].amountUsd, 298.05);
  assert.equal(h.payouts[0].amountUsd, receipt.retainedNetAmount, "payout matches the fiscal receipt");
  const startDispute = h.tw.calls.find((c) => c.path.endsWith("/dispute-escrow"));
  assert.ok(startDispute, "a dispute is opened to resolve the forfeiture");
  assert.equal(startDispute.body.signer, h.tw.userKey("guest_1").publicKey(), "the cancelling guest opens the dispute");
  const event = h.auditEvents.find((e) => e.eventType === "DEPOSIT_CANCELLED")!;
  assert.equal((event.metadata as Record<string, unknown>).guestFeeReceivable, 1.95);
});

test("host cancelling under 48h refunds the guest the 50/50 net and never forfeits to the host", async () => {
  const h = createCancelHarness({ checkInAt: LATE_CHECK_IN });
  const res = await cancelDepositBeforeCheckIn(
    { depositRequestId: "dep_late", actorId: "host_1", actorRole: "HOST", reason: "Property unavailable", now: NOW },
    h.deps,
  );
  const receipt = buildFiscalReceiptBreakdown({ depositAmount: 300, retainedAmount: 0, currency: "USDC", platformFeePercent: 1 });

  assert.equal(res.refunded, true);
  assert.equal(res.cancellationPolicy.recipient, "GUEST");
  assert.equal(res.escrow?.releasedToGuestAmount, 296.1, "escrow record keeps the on-chain net");
  assert.equal(h.payouts.length, 1);
  assert.equal(h.payouts[0].beneficiaryReference, "guest@example.com");
  assert.equal(h.payouts[0].amountUsd, 298.05);
  assert.equal(h.payouts[0].amountUsd, receipt.refundedNetAmount, "payout matches the fiscal receipt");
});

test("mediator cancelling under 48h refunds the guest and never forfeits to the host", async () => {
  const h = createCancelHarness({ checkInAt: LATE_CHECK_IN });
  const base = h.deps.db!.depositRequest.findUnique;
  h.deps.db!.depositRequest.findUnique = async (args) => ({ ...((await base(args)) as object), assignedMediatorId: "admin_1" }) as never;
  const res = await cancelDepositBeforeCheckIn(
    { depositRequestId: "dep_late", actorId: "admin_1", actorRole: "ADMIN_MEDIATOR", reason: "Mediation", now: NOW },
    h.deps,
  );
  assert.equal(res.refunded, true);
  assert.equal(res.cancellationPolicy.recipient, "GUEST");
  assert.equal(h.payouts.length, 1);
  assert.equal(h.payouts[0].beneficiaryReference, "guest@example.com");
  assert.equal(h.payouts[0].amountUsd, 298.05);
});

test("a missing check-in date never forfeits the deposit to the host", async () => {
  const h = createCancelHarness({ checkInAt: LATE_CHECK_IN });
  const base = h.deps.db!.depositRequest.findUnique;
  h.deps.db!.depositRequest.findUnique = async (args) => ({ ...((await base(args)) as object), checkInAt: null }) as never;
  const res = await cancelDepositBeforeCheckIn(
    { depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", now: NOW },
    h.deps,
  );
  assert.equal(res.refunded, true);
  assert.equal(h.payouts.length, 1);
  assert.equal(h.payouts[0].beneficiaryReference, "guest@example.com");
});

test("an unreadable check-in date fails closed instead of forfeiting the deposit", async () => {
  const h = createCancelHarness({ checkInAt: "not-a-date" });
  await assert.rejects(
    () => cancelDepositBeforeCheckIn({ depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", now: NOW }, h.deps),
    /invalid check-in date/,
  );
  assert.equal(h.payouts.length, 0);
  assert.equal(h.tw.sent.length, 0);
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

test("on-chain split edge cases: tiny deposits and host share below its fee share stay balanced and match the policy", () => {
  const cases = [
    { depositGross: 1, hostGross: 0.5 },
    { depositGross: 0.01, hostGross: 0 },
    { depositGross: 500, hostGross: 2 },
  ];
  for (const c of cases) {
    const split = computeOnChainPolicySplit({ balance: c.depositGross, ...c, platformFeePercent: 1 });
    assert.equal(Math.round((split.hostDistribution + split.guestDistribution) * 1e7) / 1e7, c.depositGross, `distributions sum the balance (${JSON.stringify(c)})`);
    assert.ok(split.hostDistribution >= 0 && split.guestDistribution >= 0);
    assert.ok(Math.abs(split.hostPayoutAmount - split.policy.hostNet) < 2e-6, `host payout equals policy net (${JSON.stringify(c)})`);
    assert.ok(Math.abs(split.guestPayoutAmount - split.policy.guestNet) < 2e-6, `guest payout equals policy net (${JSON.stringify(c)})`);
  }
  // Host claims 2 of 500: its fee share is 3.25, so its net is 0 and RentTrust advances 1.25 to the guest.
  const below = computeOnChainPolicySplit({ balance: 500, depositGross: 500, hostGross: 2, platformFeePercent: 1 });
  assert.equal(below.hostPayoutAmount, 0);
  assert.equal(below.hostFeeReceivable, 1.25);
  assert.equal(below.guestTopUp, 1.25);
});

test("non-refundable <48h guest cancel runs under the atomic escrow operation claim and rejects concurrent cancels", async () => {
  const h = createCancelHarness({ checkInAt: LATE_CHECK_IN });
  const depositObj = (await h.deps.db!.depositRequest.findUnique({ where: { id: "dep_late" }, include: {} })) as Record<string, unknown>;
  depositObj.escrowOperation = null;
  depositObj.escrowOperationStartedAt = null;
  depositObj.escrowOperationTxHash = null;
  depositObj.escrowOperationSteps = null;
  depositObj.escrowOperationToken = null;
  h.deps.db!.depositRequest.updateMany = async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    for (const [k, expected] of Object.entries(where)) {
      if (k === "status") {
        if (!(expected as { in: string[] }).in.includes(String(depositObj.status))) return { count: 0 };
        continue;
      }
      if ((depositObj[k] ?? null) !== expected) return { count: 0 };
    }
    Object.assign(depositObj, data);
    return { count: 1 };
  };
  const origTransition = h.deps.transitionStatus!;
  h.deps.transitionStatus = async (input) => {
    depositObj.status = input.toStatus;
    return origTransition(input);
  };

  const results = await Promise.allSettled([
    cancelDepositBeforeCheckIn({ depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", now: NOW }, h.deps),
    cancelDepositBeforeCheckIn({ depositRequestId: "dep_late", actorId: "guest_1", actorRole: "GUEST", now: NOW }, h.deps),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  assert.equal(h.payouts.length, 1);
  assert.equal(depositObj.escrowOperation, null);
});
