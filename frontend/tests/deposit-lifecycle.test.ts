import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { cancelDepositBeforeCheckIn, extendDepositDates, type LifecycleDeps } from "../server/deposits/lifecycle.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

function createHarness(status: DepositStatus = "FUNDED", withEscrow = true) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const currentCheckIn = new Date(Date.now() + 3 * 86_400_000);
  const currentCheckout = new Date(currentCheckIn.getTime() + 2 * 86_400_000);
  const escrowRecord = withEscrow
    ? { id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1", approverAddress: tw.userKey("host_1").publicKey(), serviceProviderAddress: tw.userKey("guest_1").publicKey(), releaseSignerAddress: tw.platform.releaseSigner.publicKey(), releaseTxHash: null as string | null, releasedToGuestAmount: "0" as unknown, resolvedAt: null as Date | null }
    : null;
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com", amount: "300.000000", status,
    checkInAt: currentCheckIn,
    checkoutAt: currentCheckout, reviewDeadlineAt: null as Date | null, property: { reviewWindowHours: 48 },
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST_KEY" }, escrowRecord,
  };
  const deps: LifecycleDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }), update: async ({ data }) => Object.assign(deposit, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => { auditEvents.push(data); return data; } },
    },
    ...tw.deps,
    paymentRail: {
      initiatePayout: async (input) => ({ payoutId: "payout_1", depositRequestId: input.depositRequestId, method: input.method, status: "COMPLETED", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1", mode: "simulated" }),
    },
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, deposit, auditEvents, tw, currentCheckout };
}

test("cancelDepositBeforeCheckIn refunds escrow when FUNDED and transitions to CANCELLED", async () => {
  const { deps, auditEvents, tw } = createHarness("FUNDED", true);
  const res = await cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST", reason: "Trip cancelled" }, deps);
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [
    ["approveMilestone", tw.userKey("host_1").publicKey()],
    ["releaseFunds", tw.platform.releaseSigner.publicKey()],
  ]);
  assert.match(String(res.releaseTxHash), /^[a-f0-9]{64}$/);
  // 300 gross - 1% (3) - 0.3% (0.9) = 296.1 refunded net.
  assert.equal(res.escrow?.releasedToGuestAmount, 296.1);
  assert.ok(res.escrow?.resolvedAt instanceof Date);
  assert.equal(auditEvents[0].toStatus, "CANCELLED");
  assert.equal(auditEvents[0].eventType, "DEPOSIT_CANCELLED");
});

test("cancelDepositBeforeCheckIn cancels PENDING_FUND without escrow calls", async () => {
  const { deps, auditEvents, tw } = createHarness("PENDING_FUND", false);
  const res = await cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps);
  assert.deepEqual(tw.calls, []);
  assert.equal(res.releaseTxHash, null);
  assert.equal(auditEvents[0].toStatus, "CANCELLED");
});

test("cancelDepositBeforeCheckIn rejects CHECKED_IN with 409", async () => {
  const { deps } = createHarness("CHECKED_IN", true);
  await assert.rejects(() => cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);
});

test("extendDepositDates updates checkoutAt, recalculates reviewDeadlineAt, and logs STAY_EXTENDED", async () => {
  const { deps, deposit, auditEvents, currentCheckout } = createHarness("CHECKED_IN", true);
  const newCheckoutAt = new Date(currentCheckout.getTime() + 3 * 86_400_000);
  const res = await extendDepositDates({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", newCheckoutAt, reason: "Late flight" }, deps);
  assert.equal(res.reviewDeadlineAt.getTime(), newCheckoutAt.getTime() + 48 * 3600_000);
  assert.equal(deposit.checkoutAt.getTime(), newCheckoutAt.getTime());
  assert.equal(auditEvents[0].eventType, "STAY_EXTENDED");
});

test("extendDepositDates rejects past or non-increasing dates with 400", async () => {
  const { deps, currentCheckout } = createHarness("FUNDED", true);
  await assert.rejects(() => extendDepositDates({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", newCheckoutAt: new Date(Date.now() - 1000) }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  await assert.rejects(() => extendDepositDates({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", newCheckoutAt: currentCheckout }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
});
