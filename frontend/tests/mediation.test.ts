import assert from "node:assert/strict";
import test from "node:test";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { listDisputesForMediator, resolveDisputeSplit, type MediationDeps } from "../server/deposits/mediation.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

function createHarness(assignedMediatorId: string | null = "m_1") {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  const claim = { id: "cl_1", claimedAmount: "70.000000", reason: "Damaged sofa", status: "DISPUTED", guestResponseNote: "Pre-existing stain", createdAt: new Date("2026-06-01T12:00:00Z") };
  const escrow = { id: "esc_1", contractId: "C_1", approverAddress: tw.userKey("h_1").publicKey(), serviceProviderAddress: tw.userKey("g_1").publicKey(), disputeResolverAddress: tw.platform.disputeResolver.publicKey(), releaseTxHash: null as string | null } as Record<string, unknown> & { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null };
  const deposit = { id: "dep_1", publicSlug: "slug-1", hostId: "h_1", guestId: "g_1", assignedMediatorId, guestEmail: "guest@test.com", amount: "200.000000", currency: "USDC", status: "DISPUTE_OPEN" as const, host: { id: "h_1", email: "host@test.com", stellarPublicKey: null }, guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null }, escrowRecord: escrow, claimsDisputes: [claim] };
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const deps: MediationDeps = {
    db: { depositRequest: { findMany: async () => [deposit], findUnique: async () => deposit, updateMany: async () => ({ count: 1 }) }, escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) }, claimDispute: { update: async ({ data }) => Object.assign(claim, data) }, depositHold: { findMany: async () => [] }, auditEvent: { create: async ({ data }) => data } },
    ...tw.deps,
    paymentRail: { initiatePayout: async (input) => { payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey }); return { payoutId: `pay_${payouts.length}`, depositRequestId: "dep_1", status: "COMPLETED", mode: "simulated", method: "SINPE", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref" }; } },
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return { ...deposit, status: input.toStatus }; },
  };
  return { deps, tw, claim, escrow, payouts, transitions };
}

test("rejects non-mediator role with 403 and invalid split sum with 400", async () => {
  const { deps } = createHarness();
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "h_1", mediatorRole: "HOST", hostAmount: 100, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 120, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
});

test("resolves valid split, initiates host and guest payouts, and transitions to RESOLVED_SPLIT", async () => {
  const { deps, tw, claim, escrow, payouts, transitions } = createHarness();
  // The deposit is already DISPUTE_OPEN on-chain, so only resolve is sent, by the platform resolver.
  tw.state.disputed = true;
  const res = await resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" }, deps);
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["resolveDispute", tw.platform.disputeResolver.publicKey()]]);
  // Balance 200: gross distributions sum 200 and are scaled so each net carries 50% of the 2.6 fees.
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("h_1").publicKey(), amount: 49.341439 },
    { address: tw.userKey("g_1").publicKey(), amount: 150.658561 },
  ]);
  assert.match(String(res.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(escrow.releaseTxHash, res.releaseTxHash);
  assert.equal(escrow.feesWithheldAmount, 2.6);
  assert.equal(claim.status, "RESOLVED_SPLIT");
  // 197.4 distributable; fees split 1.3/1.3: 50 - 1.3 and 150 - 1.3.
  assert.deepEqual(payouts, [{ amountUsd: 48.7, destinationPublicKey: tw.userKey("h_1").publicKey() }, { amountUsd: 148.7, destinationPublicKey: tw.userKey("g_1").publicKey() }]);
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "DISPUTE_RESOLVED_SPLIT" });
});

test("mediator cannot resolve a case assigned to another mediator or an unassigned case", async () => {
  const otherCase = createHarness("m_2");
  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" }, otherCase.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );
  const unassigned = createHarness(null);
  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" }, unassigned.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );
});

test("mediation list only queries cases assigned to the requesting mediator", async () => {
  const findManyArgs: Record<string, unknown>[] = [];
  const deps: MediationDeps = {
    db: {
      depositRequest: {
        findMany: async (args) => { findManyArgs.push(args); return []; },
        findUnique: async () => null,
      },
      escrowRecord: { update: async ({ data }) => data as never },
      claimDispute: { update: async ({ data }) => data as never },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => data },
    },
  };
  assert.deepEqual(await listDisputesForMediator("m_1", deps), []);
  assert.equal((findManyArgs[0]?.where as { assignedMediatorId?: string }).assignedMediatorId, "m_1");
});
