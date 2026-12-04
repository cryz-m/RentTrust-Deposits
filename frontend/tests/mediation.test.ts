import assert from "node:assert/strict";
import test from "node:test";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { resolveDisputeSplit, type MediationDeps } from "../server/deposits/mediation.ts";

function createHarness() {
  const claim = { id: "cl_1", claimedAmount: "70.000000", reason: "Damaged sofa", status: "DISPUTED", guestResponseNote: "Pre-existing stain", createdAt: new Date("2026-06-01T12:00:00Z") };
  const escrow = { id: "esc_1", contractId: "C_1", approverAddress: "GHOST", serviceProviderAddress: "GGUEST", disputeResolverAddress: "GRESOLVER", releaseTxHash: null as string | null };
  const deposit = { id: "dep_1", publicSlug: "slug-1", hostId: "h_1", guestId: "g_1", guestEmail: "guest@test.com", amount: "200.000000", currency: "USDC", status: "DISPUTE_OPEN" as const, host: { id: "h_1", email: "host@test.com", stellarPublicKey: "GHOST" }, guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: "GGUEST" }, escrowRecord: escrow, claimsDisputes: [claim] };
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const deps: MediationDeps = {
    db: { depositRequest: { findMany: async () => [deposit], findUnique: async () => deposit }, escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) }, claimDispute: { update: async ({ data }) => Object.assign(claim, data) } },
    trustlessWork: { disputeResolverAddress: "GRESOLVER", resolveDispute: async () => ({ mode: "simulated", contractId: "C_1", unsignedTransaction: "dHgtMQ==", txHash: "tx_med_split" }) },
    paymentRail: { initiatePayout: async (input) => { payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey }); return { payoutId: `pay_${payouts.length}`, depositRequestId: "dep_1", status: "COMPLETED", mode: "simulated", method: "SINPE", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref" }; } },
    wrapFeeBump: async ({ innerXdr }) => ({ feeBumpXdr: innerXdr, txHash: "tx_fb", sponsorPublicKey: null, maxFeeStroops: 1000, mode: "simulated" }),
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return { ...deposit, status: input.toStatus }; },
  };
  return { deps, claim, escrow, payouts, transitions };
}

test("rejects non-mediator role with 403 and invalid split sum with 400", async () => {
  const { deps } = createHarness();
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "h_1", mediatorRole: "HOST", hostAmount: 100, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 120, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
});

test("resolves valid split, initiates host and guest payouts, and transitions to RESOLVED_SPLIT", async () => {
  const { deps, claim, escrow, payouts, transitions } = createHarness();
  const res = await resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" }, deps);
  assert.equal(res.releaseTxHash, "tx_med_split");
  assert.equal(escrow.releaseTxHash, "tx_med_split");
  assert.equal(claim.status, "RESOLVED_SPLIT");
  assert.deepEqual(payouts, [{ amountUsd: 50, destinationPublicKey: "GHOST" }, { amountUsd: 150, destinationPublicKey: "GGUEST" }]);
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "DISPUTE_RESOLVED_SPLIT" });
});
