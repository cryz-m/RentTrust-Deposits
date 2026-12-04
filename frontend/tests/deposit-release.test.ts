import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { approveAndReleaseDeposit, type ReleaseDepositDeps } from "../server/deposits/release.ts";

function createHarness(status: DepositStatus = "CHECKED_IN", withEscrow = true) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const signedBy: string[] = [];
  const twCalls: string[] = [];
  const escrowRecord = withEscrow
    ? {
        id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1", approverAddress: "GHOST_KEY",
        serviceProviderAddress: "GGUEST_KEY", releaseSignerAddress: "GHOST_KEY",
        releaseTxHash: null as string | null, releasedToGuestAmount: "0" as unknown, resolvedAt: null as Date | null,
      }
    : null;
  const deposit = {
    id: "dep_1", hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com", amount: "250.000000", status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST_KEY" },
    escrowRecord,
  };
  const deps: ReleaseDepositDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
    },
    trustlessWork: {
      approveMilestone: async () => { twCalls.push("approveMilestone"); return { mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "YXBwcm92ZQ==", txHash: "tx_approve" }; },
      releaseFunds: async () => { twCalls.push("releaseFunds"); return { mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "cmVsZWFzZQ==", txHash: "tx_release" }; },
    },
    paymentRail: {
      initiatePayout: async (input) => ({
        payoutId: "payout_1", depositRequestId: input.depositRequestId, method: input.method, status: "COMPLETED",
        amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1", mode: "simulated",
      }),
    },
    signXdr: async (userId, xdr) => { signedBy.push(userId); return { signedXdr: `${xdr}_signed`, publicKey: "GHOST_KEY" }; },
    wrapFeeBump: async ({ innerXdr }) => ({ feeBumpXdr: innerXdr, txHash: "tx_feebump", sponsorPublicKey: "GSPONSOR", maxFeeStroops: 100_000, mode: "simulated" }),
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, auditEvents, signedBy, twCalls };
}

test("approveAndReleaseDeposit releases from CHECKED_IN and updates EscrowRecord + DEPOSIT_RELEASED audit", async () => {
  const { deps, auditEvents, signedBy, twCalls } = createHarness("CHECKED_IN");
  const res = await approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", reason: "Clean checkout" }, deps);

  assert.deepEqual(twCalls, ["approveMilestone", "releaseFunds"]);
  assert.deepEqual(signedBy, ["host_1", "host_1"]);
  assert.equal(res.releaseTxHash, "tx_release");
  assert.equal(res.escrow.releaseTxHash, "tx_release");
  assert.equal(res.escrow.releasedToGuestAmount, "250.000000");
  assert.ok(res.escrow.resolvedAt instanceof Date);
  assert.equal(res.payout.status, "COMPLETED");
  assert.equal(auditEvents[0].toStatus, "RELEASED");
  assert.equal(auditEvents[0].eventType, "DEPOSIT_RELEASED");
});

test("approveAndReleaseDeposit supports CHECKOUT_REVIEW and isAutoRelease timeout audit", async () => {
  const { deps, auditEvents } = createHarness("CHECKOUT_REVIEW");
  await approveAndReleaseDeposit({ depositRequestId: "dep_1", isAutoRelease: true }, deps);

  assert.equal(auditEvents[0].toStatus, "RELEASED");
  assert.equal(auditEvents[0].eventType, "AUTO_RELEASED_TIMEOUT");
  assert.equal(auditEvents[0].actorId, undefined);
});

test("approveAndReleaseDeposit rejects non-owner HOST with 403 and invalid state or missing escrow with 409", async () => {
  const wrongHost = createHarness("CHECKED_IN");
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_other", actorRole: "HOST" }, wrongHost.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);

  const invalidState = createHarness("DRAFT");
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, invalidState.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);

  const noEscrow = createHarness("CHECKED_IN", false);
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, noEscrow.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);
});
