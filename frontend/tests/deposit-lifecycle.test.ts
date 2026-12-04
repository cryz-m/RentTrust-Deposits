import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { cancelDepositBeforeCheckIn, extendDepositDates, type LifecycleDeps } from "../server/deposits/lifecycle.ts";

function createHarness(status: DepositStatus = "FUNDED", withEscrow = true) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const twCalls: string[] = [];
  const currentCheckout = new Date(Date.now() + 2 * 86_400_000);
  const escrowRecord = withEscrow
    ? { id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1", approverAddress: "GHOST_KEY", serviceProviderAddress: "GGUEST_KEY", releaseSignerAddress: "GHOST_KEY", releaseTxHash: null as string | null, releasedToGuestAmount: "0" as unknown, resolvedAt: null as Date | null }
    : null;
  const deposit = {
    id: "dep_1", hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com", amount: "300.000000", status,
    checkoutAt: currentCheckout, reviewDeadlineAt: null as Date | null, property: { reviewWindowHours: 48 },
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST_KEY" }, escrowRecord,
  };
  const deps: LifecycleDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit, update: async ({ data }) => Object.assign(deposit, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
      auditEvent: { create: async ({ data }) => { auditEvents.push(data); return data; } },
    },
    trustlessWork: {
      approveMilestone: async () => { twCalls.push("approveMilestone"); return { mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "YXBwcm92ZQ==", txHash: "tx_approve" }; },
      releaseFunds: async () => { twCalls.push("releaseFunds"); return { mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "cmVsZWFzZQ==", txHash: "tx_release" }; },
    },
    paymentRail: {
      initiatePayout: async (input) => ({ payoutId: "payout_1", depositRequestId: input.depositRequestId, method: input.method, status: "COMPLETED", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1", mode: "simulated" }),
    },
    signXdr: async (_userId, xdr) => ({ signedXdr: `${xdr}_signed`, publicKey: "GHOST_KEY" }),
    wrapFeeBump: async ({ innerXdr }) => ({ feeBumpXdr: innerXdr, txHash: "tx_feebump", sponsorPublicKey: "GSPONSOR", maxFeeStroops: 100_000, mode: "simulated" }),
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, deposit, auditEvents, twCalls, currentCheckout };
}

test("cancelDepositBeforeCheckIn refunds escrow when FUNDED and transitions to CANCELLED", async () => {
  const { deps, auditEvents, twCalls } = createHarness("FUNDED", true);
  const res = await cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST", reason: "Trip cancelled" }, deps);
  assert.deepEqual(twCalls, ["approveMilestone", "releaseFunds"]);
  assert.equal(res.releaseTxHash, "tx_release");
  assert.equal(res.escrow?.releasedToGuestAmount, "300.000000");
  assert.ok(res.escrow?.resolvedAt instanceof Date);
  assert.equal(auditEvents[0].toStatus, "CANCELLED");
  assert.equal(auditEvents[0].eventType, "DEPOSIT_CANCELLED");
});

test("cancelDepositBeforeCheckIn cancels PENDING_FUND without escrow calls", async () => {
  const { deps, auditEvents, twCalls } = createHarness("PENDING_FUND", false);
  const res = await cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps);
  assert.deepEqual(twCalls, []);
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
