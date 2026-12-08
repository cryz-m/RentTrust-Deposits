import assert from "node:assert/strict";
import test from "node:test";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import {
  INTERNAL_REVIEW_APPEAL_WINDOW_HOURS,
  listDisputesForMediator,
  proposeInternalReviewResolution,
  recordPartyResolutionConsent,
  resolveDisputeSplit,
  submitResolutionAppeal,
  type MediationDeps,
} from "../server/deposits/mediation.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

interface ClaimFixture {
  id: string;
  claimedAmount: string;
  reason: string;
  status: string;
  guestResponseNote: string | null;
  createdAt: Date;
  mediatorId?: string | null;
  mediatorResolutionNote?: string | null;
  proposedHostAmount?: unknown;
  proposedGuestAmount?: unknown;
  proposedResolutionAt?: Date | null;
  hostResolutionConsentAt?: Date | null;
  guestResolutionConsentAt?: Date | null;
  appealDeadlineAt?: Date | null;
  appealedAt?: Date | null;
  appealedById?: string | null;
  appealReason?: string | null;
  resolvedHostAmount?: unknown;
  resolvedGuestAmount?: unknown;
  resolvedAt?: Date | null;
}

function createHarness(
  assignedMediatorId: string | null = "m_1",
  claimOverrides: Partial<ClaimFixture> = {},
  nowMs = Date.UTC(2026, 5, 2, 12, 0, 0),
) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  let currentNow = new Date(nowMs);
  const claim: ClaimFixture = {
    id: "cl_1",
    claimedAmount: "70.000000",
    reason: "Damaged sofa",
    status: "DISPUTED",
    guestResponseNote: "Pre-existing stain",
    createdAt: new Date("2026-06-01T12:00:00Z"),
    ...claimOverrides,
  };
  const escrow = {
    id: "esc_1",
    contractId: "C_1",
    approverAddress: tw.userKey("h_1").publicKey(),
    serviceProviderAddress: tw.userKey("g_1").publicKey(),
    disputeResolverAddress: tw.platform.disputeResolver.publicKey(),
    releaseTxHash: null as string | null,
  } as Record<string, unknown> & {
    id: string;
    contractId: string;
    approverAddress: string;
    serviceProviderAddress: string;
    disputeResolverAddress: string;
    releaseTxHash: string | null;
  };
  const deposit = {
    id: "dep_1",
    publicSlug: "slug-1",
    hostId: "h_1",
    guestId: "g_1",
    assignedMediatorId,
    guestEmail: "guest@test.com",
    amount: "200.000000",
    currency: "USDC",
    status: "DISPUTE_OPEN" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null },
    guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow,
    claimsDisputes: [claim],
  };
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const notifications: Array<{ to: string; template: string; data?: Record<string, unknown> }> = [];
  const deps: MediationDeps = {
    now: () => currentNow,
    db: {
      depositRequest: {
        findMany: async () => [deposit],
        findUnique: async () => deposit,
      },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      depositHold: { findMany: async () => [] },
      auditEvent: {
        create: async ({ data }) => {
          audits.push(data);
          return data;
        },
      },
    },
    ...tw.deps,
    paymentRail: {
      initiatePayout: async (input) => {
        payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey });
        return {
          payoutId: `pay_${payouts.length}`,
          depositRequestId: "dep_1",
          status: "COMPLETED",
          mode: "simulated",
          method: "SINPE",
          amountUsd: input.amountUsd,
          destinationPublicKey: input.destinationPublicKey,
          settlementReference: "ref",
        };
      },
    },
    transitionStatus: async (input) => {
      transitions.push({ toStatus: input.toStatus, eventType: input.eventType });
      deposit.status = input.toStatus as typeof deposit.status;
      return { ...deposit, status: input.toStatus };
    },
    notify: (async (input: { to: string; template: string; data?: Record<string, unknown> }) => {
      notifications.push({ to: input.to, template: input.template, data: input.data });
      return { ok: true };
    }) as unknown as MediationDeps["notify"],
  };
  return {
    deps,
    tw,
    claim,
    deposit,
    escrow,
    payouts,
    transitions,
    audits,
    notifications,
    setNow: (d: Date) => {
      currentNow = d;
    },
  };
}

test("proposeInternalReviewResolution saves proposal, justification, and 72h appeal window without moving funds", async () => {
  const { deps, tw, claim, deposit, escrow, payouts, transitions, audits, notifications } = createHarness();
  const res = await proposeInternalReviewResolution(
    {
      depositRequestId: "dep_1",
      reviewerId: "m_1",
      reviewerRole: "ADMIN_MEDIATOR",
      hostAmount: 50,
      guestAmount: 150,
      justification: "Evidencia fotográfica muestra daño parcial en el sofá.",
    },
    deps,
  );

  assert.equal(res.claim.status, "PROPOSED_RESOLUTION");
  assert.equal(claim.proposedHostAmount, 50);
  assert.equal(claim.proposedGuestAmount, 150);
  assert.equal(claim.mediatorResolutionNote, "Evidencia fotográfica muestra daño parcial en el sofá.");
  assert.ok(claim.proposedResolutionAt instanceof Date);
  assert.equal(
    claim.appealDeadlineAt?.getTime(),
    claim.proposedResolutionAt.getTime() + INTERNAL_REVIEW_APPEAL_WINDOW_HOURS * 3_600_000,
  );
  assert.equal(claim.hostResolutionConsentAt, null);
  assert.equal(claim.guestResolutionConsentAt, null);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(escrow.releaseTxHash, null);
  assert.deepEqual(tw.sent, []);
  assert.deepEqual(payouts, []);
  assert.deepEqual(transitions, []);
  assert.equal(audits[0]?.eventType, "INTERNAL_REVIEW_PROPOSED");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    notifications.map((n) => ({ to: n.to, template: n.template })),
    [
      { to: "host@test.com", template: "INTERNAL_REVIEW_PROPOSED" },
      { to: "guest@test.com", template: "INTERNAL_REVIEW_PROPOSED" },
    ],
  );
});

test("proposeInternalReviewResolution enforces reviewer role, case assignment, amounts, and justification", async () => {
  const hostAttempt = createHarness();
  await assert.rejects(
    () =>
      proposeInternalReviewResolution(
        { depositRequestId: "dep_1", reviewerId: "h_1", reviewerRole: "HOST", hostAmount: 50, guestAmount: 150, justification: "Reason" },
        hostAttempt.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );

  const otherAdmin = createHarness("m_2");
  await assert.rejects(
    () =>
      proposeInternalReviewResolution(
        { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Reason" },
        otherAdmin.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );

  const unassigned = createHarness(null);
  await assert.rejects(
    () =>
      proposeInternalReviewResolution(
        { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Reason" },
        unassigned.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );

  const badSum = createHarness();
  await assert.rejects(
    () =>
      proposeInternalReviewResolution(
        { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 120, guestAmount: 100, justification: "Reason" },
        badSum.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 400,
  );

  const noNote = createHarness();
  await assert.rejects(
    () =>
      proposeInternalReviewResolution(
        { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "   " },
        noNote.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 400,
  );
});

test("resolveDisputeSplit rejects with 409 when 0 or 1 party has consented or when appealed", async () => {
  const zeroConsent = createHarness("m_1", {
    status: "PROPOSED_RESOLUTION",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
  });
  await assert.rejects(
    () =>
      resolveDisputeSplit(
        { depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" },
        zeroConsent.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );
  assert.deepEqual(zeroConsent.tw.sent, []);

  const hostOnlyConsent = createHarness("m_1", {
    status: "PROPOSED_RESOLUTION",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: null,
  });
  await assert.rejects(
    () =>
      resolveDisputeSplit(
        { depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" },
        hostOnlyConsent.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );
  assert.deepEqual(hostOnlyConsent.tw.sent, []);

  const appealedCase = createHarness("m_1", {
    status: "APPEALED",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: new Date("2026-06-02T14:00:00Z"),
    appealedAt: new Date("2026-06-02T15:00:00Z"),
    appealedById: "g_1",
    appealReason: "No estoy de acuerdo con el monto propuesto.",
  });
  await assert.rejects(
    () =>
      resolveDisputeSplit(
        { depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" },
        appealedCase.deps,
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );
  assert.deepEqual(appealedCase.tw.sent, []);
});

test("rejects non-mediator role with 403 and invalid split sum with 400", async () => {
  const { deps } = createHarness("m_1", {
    status: "PROPOSED_RESOLUTION",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: new Date("2026-06-02T14:00:00Z"),
  });
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "h_1", mediatorRole: "HOST", hostAmount: 100, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);
  await assert.rejects(() => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 120, guestAmount: 100, justification: "Split" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
});

test("resolves valid split when bilateral consent is recorded, initiates payouts, and transitions to RESOLVED_SPLIT", async () => {
  const { deps, tw, claim, escrow, payouts, transitions } = createHarness("m_1", {
    status: "PROPOSED_RESOLUTION",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: new Date("2026-06-02T14:00:00Z"),
  });
  // The deposit is already DISPUTE_OPEN on-chain, so only resolve is sent, by the platform resolver.
  tw.state.disputed = true;
  const res = await resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" }, deps);
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["resolveDispute", tw.platform.disputeResolver.publicKey()]]);
  // Balance 200: on-chain distributions are gross (50/150, sum 200); payouts stay net.
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("h_1").publicKey(), amount: 50 },
    { address: tw.userKey("g_1").publicKey(), amount: 150 },
  ]);
  assert.match(String(res.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(escrow.releaseTxHash, res.releaseTxHash);
  assert.equal(escrow.feesWithheldAmount, 2.6);
  assert.equal(claim.status, "RESOLVED_SPLIT");
  // 197.4 distributable split 25% / 75%.
  assert.deepEqual(payouts, [{ amountUsd: 49.35, destinationPublicKey: tw.userKey("h_1").publicKey() }, { amountUsd: 148.05, destinationPublicKey: tw.userKey("g_1").publicKey() }]);
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "DISPUTE_RESOLVED_SPLIT" });
});

test("both host and guest consenting via recordPartyResolutionConsent unlocks and executes on-chain split", async () => {
  const { deps, tw, claim, deposit, escrow, payouts, transitions, audits } = createHarness();
  tw.state.disputed = true;

  await proposeInternalReviewResolution(
    {
      depositRequestId: "dep_1",
      reviewerId: "m_1",
      reviewerRole: "ADMIN_MEDIATOR",
      hostAmount: 50,
      guestAmount: 150,
      justification: "Partial cleaning fee",
    },
    deps,
  );

  // Only host consents -> no on-chain split yet.
  const first = await recordPartyResolutionConsent(
    { depositRequestId: "dep_1", actorId: "h_1", actorRole: "HOST" },
    deps,
  );
  assert.equal(first.bothConsented, false);
  assert.equal(first.executed, false);
  assert.ok(claim.hostResolutionConsentAt instanceof Date);
  assert.equal(claim.guestResolutionConsentAt, null);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.deepEqual(tw.sent, []);

  // Guest also consents -> bilateral consent complete, executes on-chain split!
  const second = await recordPartyResolutionConsent(
    { depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST" },
    deps,
  );
  assert.equal(second.bothConsented, true);
  assert.equal(second.executed, true);
  assert.ok((claim as ClaimFixture).guestResolutionConsentAt instanceof Date);
  assert.equal(claim.status, "RESOLVED_SPLIT");
  assert.equal(deposit.status, "RESOLVED_SPLIT");
  assert.match(String(escrow.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.deepEqual((tw.sent as Array<{ operation: string; source: string }>).map((t) => [t.operation, t.source]), [["resolveDispute", tw.platform.disputeResolver.publicKey()]]);
  assert.deepEqual(payouts, [
    { amountUsd: 49.35, destinationPublicKey: tw.userKey("h_1").publicKey() },
    { amountUsd: 148.05, destinationPublicKey: tw.userKey("g_1").publicKey() },
  ]);
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "DISPUTE_RESOLVED_SPLIT" });
  assert.equal(audits.filter((a) => a.eventType === "INTERNAL_REVIEW_CONSENTED").length, 2);
});

test("recordPartyResolutionConsent and submitResolutionAppeal enforce deposit party authorization", async () => {
  const { deps } = createHarness();
  await proposeInternalReviewResolution(
    { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" },
    deps,
  );

  for (const actor of [
    { actorId: "m_1", actorRole: "ADMIN_MEDIATOR" as const },
    { actorId: "h_other", actorRole: "HOST" as const },
    { actorId: "g_other", actorEmail: "other@test.com", actorRole: "GUEST" as const },
  ]) {
    await assert.rejects(
      () => recordPartyResolutionConsent({ depositRequestId: "dep_1", ...actor }, deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
    );
    await assert.rejects(
      () => submitResolutionAppeal({ depositRequestId: "dep_1", ...actor, reason: "Disagree" }, deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
    );
  }
});

test("submitResolutionAppeal records appeal before deadline, blocks split, returns Ley 7727 RAC notice, and rejects expired appeals", async () => {
  const { deps, tw, claim, deposit, escrow, audits, notifications } = createHarness();
  await proposeInternalReviewResolution(
    { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" },
    deps,
  );

  // Empty reason rejected with 400
  await assert.rejects(
    () => submitResolutionAppeal({ depositRequestId: "dep_1", actorId: "g_1", actorRole: "GUEST", reason: "   " }, deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 400,
  );

  // Valid appeal before 72h deadline
  const appealed = await submitResolutionAppeal(
    { depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", reason: "El daño ya existía al hacer check-in." },
    deps,
  );
  assert.equal(appealed.claim.status, "APPEALED");
  assert.equal(claim.appealedById, "g_1");
  assert.equal(claim.appealReason, "El daño ya existía al hacer check-in.");
  assert.ok(claim.appealedAt instanceof Date);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(escrow.releaseTxHash, null);
  assert.deepEqual(tw.sent, []);
  assert.equal(appealed.racNotice.optInRequired, true);
  assert.match(appealed.racNotice.leyRef, /7727/);
  assert.ok(audits.some((a) => a.eventType === "INTERNAL_REVIEW_APPEALED"));
  await new Promise((r) => setImmediate(r));
  assert.ok(notifications.some((n) => n.template === "INTERNAL_REVIEW_APPEALED"));

  // Consenting or resolving after appeal is blocked with 409
  await assert.rejects(
    () => recordPartyResolutionConsent({ depositRequestId: "dep_1", actorId: "h_1", actorRole: "HOST" }, deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );
  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" }, deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );

  // Expired appeal window rejects with 409
  const expiredHarness = createHarness();
  await proposeInternalReviewResolution(
    { depositRequestId: "dep_1", reviewerId: "m_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" },
    expiredHarness.deps,
  );
  expiredHarness.setNow(new Date(Date.UTC(2026, 5, 5, 12, 0, 1)));
  await assert.rejects(
    () => submitResolutionAppeal({ depositRequestId: "dep_1", actorId: "h_1", actorRole: "HOST", reason: "Late appeal" }, expiredHarness.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 409,
  );
});

test("mediator cannot resolve a case assigned to another mediator or an unassigned case", async () => {
  const consented = {
    status: "PROPOSED_RESOLUTION",
    proposedHostAmount: "50.000000",
    proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: new Date("2026-06-02T14:00:00Z"),
  };
  const otherCase = createHarness("m_2", consented);
  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Split" }, otherCase.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );
  const unassigned = createHarness(null, consented);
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
