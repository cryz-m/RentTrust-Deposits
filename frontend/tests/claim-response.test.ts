import assert from "node:assert/strict";
import test from "node:test";
import { getGuestClaimDeadline, respondToPartialClaim, type ClaimResponseDeps } from "../server/deposits/claim-response.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";

function createHarness() {
  const claim = { id: "cl_1", depositRequestId: "dep_1", claimedAmount: "65.000000", currency: "USDC", reason: "[DAMAGE] Broken lamp", status: "PROPOSED", createdAt: new Date("2026-06-01T12:00:00Z") };
  const escrow = { id: "esc_1", contractId: "C_1", approverAddress: "GHOST", serviceProviderAddress: "GGUEST", disputeResolverAddress: "GRESOLVER", releaseTxHash: null as string | null };
  const deposit = {
    id: "dep_1", hostId: "h_1", guestId: "g_1", guestEmail: "guest@test.com", amount: "200.000000", status: "CLAIM_PROPOSED" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: "GHOST" }, guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: "GGUEST" },
    escrowRecord: escrow, claimsDisputes: [claim],
  };
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const linkedEvidence: string[] = [];
  const deps: ClaimResponseDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      evidenceFile: { updateMany: async ({ where }) => { linkedEvidence.push(...where.id.in); return { count: where.id.in.length }; } },
    },
    trustlessWork: { disputeResolverAddress: "GRESOLVER", resolveDispute: async () => ({ mode: "simulated", contractId: "C_1", unsignedTransaction: "dHgtMQ==", txHash: "tx_split" }), startDispute: async () => ({ mode: "simulated", contractId: "C_1", txHash: "tx_dispute" }) },
    paymentRail: { initiatePayout: async () => ({ payoutId: "pay_1", depositRequestId: "dep_1", status: "COMPLETED", mode: "simulated", method: "SINPE", amountUsd: 135, destinationPublicKey: "GGUEST", settlementReference: "ref_1" }) },
    wrapFeeBump: async ({ innerXdr }) => ({ feeBumpXdr: innerXdr, txHash: "tx_fb", sponsorPublicKey: null, maxFeeStroops: 1000, mode: "simulated" }),
    signXdr: async (_uid, xdr) => ({ signedXdr: xdr, publicKey: "GGUEST" }),
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return { ...deposit, status: input.toStatus }; },
  };
  return { deps, claim, escrow, transitions, linkedEvidence };
}

test("ACCEPT resolves split payout and transitions deposit to RESOLVED_SPLIT", async () => {
  const { deps, claim, escrow, transitions } = createHarness();
  assert.equal(getGuestClaimDeadline(claim.createdAt).toISOString(), "2026-06-03T12:00:00.000Z");
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
  assert.equal(res.claim.status, "RESOLVED_SPLIT");
  assert.equal(escrow.releaseTxHash, "tx_split");
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "CLAIM_ACCEPTED_SPLIT" });
});

test("DISPUTE requires non-empty note, links evidence, and transitions to DISPUTE_OPEN", async () => {
  const { deps, transitions, linkedEvidence } = createHarness();
  await assert.rejects(() => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "   " }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "It was already cracked", evidenceFileIds: ["ev_1"] }, deps);
  assert.equal(res.claim.status, "DISPUTED");
  assert.deepEqual(linkedEvidence, ["ev_1"]);
  assert.deepEqual(transitions[0], { toStatus: "DISPUTE_OPEN", eventType: "CLAIM_DISPUTED_BY_GUEST" });
});
