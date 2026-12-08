import assert from "node:assert/strict";
import test from "node:test";
import { computePolicySettlement } from "../lib/fee-policy.ts";
import { escalateExpiredClaims, getGuestClaimDeadline, respondToPartialClaim, type ClaimResponseDeps, type EscalateClaimsDeps } from "../server/deposits/claim-response.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

function createHarness() {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  const claim = { id: "cl_1", depositRequestId: "dep_1", claimedAmount: "65.000000", currency: "USDC", reason: "[DAMAGE] Broken lamp", status: "PROPOSED", createdAt: new Date("2026-06-01T12:00:00Z") };
  const escrow = { id: "esc_1", contractId: "C_1", approverAddress: tw.userKey("h_1").publicKey(), serviceProviderAddress: tw.userKey("g_1").publicKey(), disputeResolverAddress: tw.platform.disputeResolver.publicKey(), releaseTxHash: null as string | null } as Record<string, unknown> & { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null };
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "h_1", guestId: "g_1", guestEmail: "guest@test.com", amount: "200.000000", status: "CLAIM_PROPOSED" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null }, guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow, claimsDisputes: [claim],
  };
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const linkedEvidence: string[] = [];
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const notifications: Array<{ to: string; template: string; data?: Record<string, string | number | undefined> }> = [];
  const deps: ClaimResponseDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      evidenceFile: { updateMany: async ({ where }) => { linkedEvidence.push(...where.id.in); return { count: where.id.in.length }; } },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => data },
    },
    paymentRail: { initiatePayout: async (input) => { payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey }); return { payoutId: "pay_1", depositRequestId: "dep_1", status: "COMPLETED", mode: "simulated", method: "SINPE", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1" }; } },
    notify: (async (input: { to: string; template: string; data?: Record<string, string | number | undefined> }) => { notifications.push({ to: input.to, template: input.template, data: input.data }); return { sent: true }; }) as unknown as ClaimResponseDeps["notify"],
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return { ...deposit, status: input.toStatus }; },
  };
  return { deps, tw, claim, escrow, deposit, transitions, linkedEvidence, payouts, notifications };
}

test("ACCEPT opens the dispute as the guest, resolves with gross distributions signed by the platform resolver", async () => {
  const { deps, tw, claim, escrow, transitions, payouts, notifications } = createHarness();
  assert.equal(getGuestClaimDeadline(claim.createdAt).toISOString(), "2026-06-03T12:00:00.000Z");
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);

  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [
    ["startDispute", tw.userKey("g_1").publicKey()],
    ["resolveDispute", tw.platform.disputeResolver.publicKey()],
  ]);
  // Balance 200, claim 65: fees 2.6 split 1.3/1.3 (50/50), so nets are 63.7/133.7. Gross allocations
  // are scaled so the proportional on-chain fee deduction lands on those nets; they still sum 200.
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("h_1").publicKey(), amount: 64.539008 },
    { address: tw.userKey("g_1").publicKey(), amount: 135.460992 },
  ]);
  assert.equal(Math.round((resolve.distributions as Array<{ amount: number }>).reduce((a, d) => a + d.amount, 0) * 1e6) / 1e6, 200);
  assert.equal(res.claim.status, "RESOLVED_SPLIT");
  assert.match(String(escrow.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(escrow.feesWithheldAmount, 2.6);
  assert.deepEqual(payouts, [{ amountUsd: 133.7, destinationPublicKey: tw.userKey("g_1").publicKey() }]);
  const shown = computePolicySettlement({ depositGross: 200, retainedGross: 65, platformFeePercent: 1 }).guestNet;
  assert.equal(payouts[0].amountUsd, shown, "payout equals the net the guest UI displays");
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "CLAIM_ACCEPTED_SPLIT" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    notifications.map(({ to, template }) => ({ to, template })),
    [
      { to: "host@test.com", template: "CLAIM_ACCEPTED_BY_GUEST" },
      { to: "guest@test.com", template: "CLAIM_ACCEPTED_RECEIPT" },
    ],
  );
  for (const item of notifications) {
    const receipt = String(item.data?.receipt ?? "");
    assert.match(receipt, /Garantía en custodia \(exenta de IVA\)/);
    assert.match(receipt, /Monto bruto retenido: \$65\.00 USD/);
    assert.match(receipt, /factura electrónica/i);
    assert.match(receipt, /Comisión de plataforma \(1%\)/);
  }
});

test("DISPUTE requires a note, links evidence, opens the on-chain dispute and transitions to DISPUTE_OPEN", async () => {
  const { deps, tw, transitions, linkedEvidence, notifications } = createHarness();
  await assert.rejects(() => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "   " }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "It was already cracked", evidenceFileIds: ["ev_1"] }, deps);
  assert.equal(res.claim.status, "DISPUTED");
  assert.deepEqual(linkedEvidence, ["ev_1"]);
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["startDispute", tw.userKey("g_1").publicKey()]]);
  assert.equal(tw.state.disputed, true);
  assert.deepEqual(transitions[0], { toStatus: "DISPUTE_OPEN", eventType: "CLAIM_DISPUTED_BY_GUEST" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    notifications.map(({ to, template }) => ({ to, template })),
    [{ to: "host@test.com", template: "CLAIM_DISPUTED_BY_GUEST" }],
  );
});

test("escalateExpiredClaims: unanswered claims past the deadline go to mediation, opened by the host", async () => {
  const { tw, claim, deposit } = createHarness();
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const notifications: string[] = [];
  let where: unknown;
  const deps: EscalateClaimsDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findMany: async (args) => { where = args.where; return [deposit as never]; } },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) as never },
    },
    notify: (async (input: { to: string; template: string }) => { notifications.push(`${input.template}:${input.to}`); return { sent: true }; }) as unknown as EscalateClaimsDeps["notify"],
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return {}; },
  };
  const now = new Date("2026-06-04T00:00:00Z");
  const res = await escalateExpiredClaims({ now }, deps);
  assert.deepEqual(where, { status: "CLAIM_PROPOSED", reviewDeadlineAt: { lte: now } });
  assert.deepEqual(res, { escalatedIds: ["dep_1"], errors: [] });
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["startDispute", tw.userKey("h_1").publicKey()]]);
  assert.equal(claim.status, "DISPUTED");
  assert.deepEqual(transitions, [{ toStatus: "DISPUTE_OPEN", eventType: "CLAIM_ESCALATED_NO_RESPONSE" }]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(notifications.sort(), ["CLAIM_ESCALATED:guest@test.com", "CLAIM_ESCALATED:host@test.com"]);
});

test("escalateExpiredClaims skips claims already answered", async () => {
  const { tw, claim, deposit } = createHarness();
  claim.status = "DISPUTED";
  const res = await escalateExpiredClaims({}, { ...tw.deps, db: { depositRequest: { findMany: async () => [deposit as never] }, claimDispute: { update: async () => { throw new Error("must not update"); } } }, transitionStatus: async () => { throw new Error("must not transition"); } });
  assert.deepEqual(res, { escalatedIds: [], errors: [] });
  assert.deepEqual(tw.sent, []);
});
