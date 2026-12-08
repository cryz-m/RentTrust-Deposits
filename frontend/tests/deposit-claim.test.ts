import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { proposePartialClaim, type ClaimDb } from "../server/deposits/claim.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";

function createHarness(status: DepositStatus = "CHECKOUT_REVIEW") {
  const deposit = { id: "dep_1", hostId: "host_1", amount: "200.000000", currency: "USDC", status };
  const linked: string[] = [];
  const unverified = new Set(["ev_unverified"]);
  const audits: Array<Record<string, unknown>> = [];
  const db: ClaimDb = {
    depositRequest: { findUnique: async () => deposit, update: async ({ data }) => Object.assign(deposit, data) },
    evidenceFile: {
      findMany: async ({ where }) => where.id.in.filter((id) => !(where.verifiedAt && unverified.has(id))).map((id) => ({ id })),
      updateMany: async ({ where }) => { linked.push(...where.id.in); return { count: where.id.in.length }; },
    },
    claimDispute: {
      create: async ({ data }) => ({ id: "claim_1", depositRequestId: String(data.depositRequestId), proposedById: String(data.proposedById), category: data.category as never, claimedAmount: data.claimedAmount, currency: String(data.currency), reason: String(data.reason), status: "PROPOSED" }),
    },
    auditEvent: { create: async ({ data }) => audits.push(data) },
  };
  return { db, deposit, linked, audits };
}

test("proposePartialClaim rejects missing evidence and out-of-bounds amounts with 400", async () => {
  const { db } = createHarness();
  await assert.rejects(() => proposePartialClaim({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: 50, reason: "Broken lamp", evidenceFileIds: [] }, { db }), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  await assert.rejects(() => proposePartialClaim({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: 0, reason: "Broken lamp", evidenceFileIds: ["ev_1"] }, { db }), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  await assert.rejects(() => proposePartialClaim({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: 250, reason: "Broken lamp", evidenceFileIds: ["ev_1"] }, { db }), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
});

test("proposePartialClaim creates CLAIM_PROPOSED, links evidence, and pauses auto-release", async () => {
  const { db, deposit, linked, audits } = createHarness("CHECKED_IN");
  const res = await proposePartialClaim({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "EXTRA_CONSUMPTION", claimedAmount: 65, reason: "Minibar items", evidenceFileIds: ["ev_1", "ev_2"] }, { db });
  assert.equal(res.claim.status, "PROPOSED");
  assert.equal(res.claim.category, "EXTRA_CONSUMPTION");
  assert.equal(res.claim.reason, "[EXTRA_CONSUMPTION] Minibar items");
  assert.equal(deposit.status, "CLAIM_PROPOSED");
  assert.deepEqual(linked, ["ev_1", "ev_2"]);
  assert.deepEqual(res.breakdown, { depositAmount: 200, claimedAmount: 65, guestRefundAmount: 135 });
  assert.equal(audits[0].eventType, "CLAIM_PROPOSED");
});

test("proposePartialClaim rejects evidence whose stored object was never verified", async () => {
  const { db } = createHarness();
  await assert.rejects(
    () => proposePartialClaim({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: 50, reason: "Broken lamp", evidenceFileIds: ["ev_1", "ev_unverified"] }, { db }),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 400 && /not verified/.test(e.message),
  );
});
