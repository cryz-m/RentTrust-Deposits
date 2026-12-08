import assert from "node:assert/strict";
import test from "node:test";
import {
  COMPLIANCE_AUDIT_EVENTS,
  type ComplianceAuditEventData,
} from "../server/compliance/audit.ts";
import { assertReleaseAllowed } from "../server/compliance/release-guard.ts";
import { respondToPartialClaim, type ClaimResponseDeps } from "../server/deposits/claim-response.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { cancelDepositBeforeCheckIn, type LifecycleDeps } from "../server/deposits/lifecycle.ts";
import { resolveDisputeSplit, type MediationDeps } from "../server/deposits/mediation.ts";
import type { InitiatePayoutInput, PayoutResult } from "../server/payments/rail-provider.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";
import { createInMemoryHoldStore, type SeedDepositHold } from "./helpers/holds-harness.ts";

type HoldStore = ReturnType<typeof createInMemoryHoldStore>;

const mockRail = {
  initiatePayout: async (input: InitiatePayoutInput): Promise<PayoutResult> => ({
    payoutId: "payout_1",
    depositRequestId: input.depositRequestId,
    method: input.method,
    status: "COMPLETED",
    amountUsd: input.amountUsd,
    destinationPublicKey: input.destinationPublicKey,
    settlementReference: "ref_1",
    mode: "simulated",
  }),
};

const holdAudit = (audits: ComplianceAuditEventData[]) =>
  audits.find((event) => event.eventType === COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD);
const killSwitchAudit = (audits: ComplianceAuditEventData[]) =>
  audits.find((event) => event.eventType === COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH);

function createCancelHarness(holdStore: HoldStore) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const transitions: Array<Record<string, unknown>> = [];
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "host_1", guestId: "guest_1",
    guestEmail: "guest@example.com", amount: "300.000000", status: "FUNDED" as const,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: tw.userKey("host_1").publicKey() },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: tw.userKey("guest_1").publicKey() },
    escrowRecord: {
      id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1",
      approverAddress: tw.userKey("host_1").publicKey(), serviceProviderAddress: tw.userKey("guest_1").publicKey(),
      releaseSignerAddress: tw.platform.releaseSigner.publicKey(), releaseTxHash: null as string | null,
      releasedToGuestAmount: "0" as unknown, resolvedAt: null as Date | null,
    },
  };
  const deps: LifecycleDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit, update: async ({ data }) => Object.assign(deposit, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord, data) },
      depositHold: holdStore.db.depositHold,
      auditEvent: holdStore.db.auditEvent,
    },
    paymentRail: mockRail,
    transitionStatus: async (input) => {
      transitions.push(input as unknown as Record<string, unknown>);
      deposit.status = input.toStatus as typeof deposit.status;
      return { ...deposit };
    },
  };
  return { deps, tw, deposit, transitions };
}

function createClaimHarness(holdStore: HoldStore) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  const transitions: Array<Record<string, unknown>> = [];
  const claim = {
    id: "cl_1", depositRequestId: "dep_1", claimedAmount: "65.000000", currency: "USDC",
    reason: "[DAMAGE] Broken lamp", status: "PROPOSED", createdAt: new Date("2026-06-01T12:00:00Z"),
  };
  const escrow = {
    id: "esc_1", contractId: "C_1", approverAddress: tw.userKey("h_1").publicKey(),
    serviceProviderAddress: tw.userKey("g_1").publicKey(), disputeResolverAddress: tw.platform.disputeResolver.publicKey(),
    releaseTxHash: null as string | null,
  };
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "h_1", guestId: "g_1",
    guestEmail: "guest@test.com", amount: "200.000000", status: "CLAIM_PROPOSED" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null },
    guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow, claimsDisputes: [claim],
  };
  const deps: ClaimResponseDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      evidenceFile: { updateMany: async () => ({ count: 0 }) },
      depositHold: holdStore.db.depositHold,
      auditEvent: holdStore.db.auditEvent,
    },
    paymentRail: mockRail,
    notify: (async () => ({ sent: true })) as unknown as ClaimResponseDeps["notify"],
    transitionStatus: async (input) => {
      transitions.push(input as unknown as Record<string, unknown>);
      return { ...deposit, status: input.toStatus };
    },
  };
  return { deps, tw, deposit, claim, escrow, transitions };
}

function createMediationHarness(holdStore: HoldStore) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  const transitions: Array<Record<string, unknown>> = [];
  const claim = {
    id: "cl_1", claimedAmount: "70.000000", reason: "Damaged sofa", status: "PROPOSED_RESOLUTION",
    guestResponseNote: "Pre-existing stain", createdAt: new Date("2026-06-01T12:00:00Z"),
    proposedHostAmount: "50.000000", proposedGuestAmount: "150.000000",
    proposedResolutionAt: new Date("2026-06-02T12:00:00Z"),
    hostResolutionConsentAt: new Date("2026-06-02T13:00:00Z"),
    guestResolutionConsentAt: new Date("2026-06-02T14:00:00Z"),
  };
  const escrow = {
    id: "esc_1", contractId: "C_1", approverAddress: tw.userKey("h_1").publicKey(),
    serviceProviderAddress: tw.userKey("g_1").publicKey(), disputeResolverAddress: tw.platform.disputeResolver.publicKey(),
    releaseTxHash: null as string | null,
  };
  const deposit = {
    id: "dep_1", publicSlug: "slug-1", hostId: "h_1", guestId: "g_1", assignedMediatorId: "m_1",
    guestEmail: "guest@test.com", amount: "200.000000", currency: "USDC", status: "DISPUTE_OPEN" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null },
    guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow, claimsDisputes: [claim],
  };
  const deps: MediationDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findMany: async () => [deposit], findUnique: async () => deposit },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      depositHold: holdStore.db.depositHold,
      auditEvent: holdStore.db.auditEvent,
    },
    paymentRail: mockRail,
    transitionStatus: async (input) => {
      transitions.push(input as unknown as Record<string, unknown>);
      return { ...deposit, status: input.toStatus };
    },
  };
  return { deps, tw, deposit, claim, escrow, transitions };
}

const activeHold: SeedDepositHold = {
  id: "hold_1",
  depositRequestId: "dep_1",
  type: "LEGAL",
  reason: "Legal review requested",
  actorId: "admin_1",
  actorRole: "ADMIN_MEDIATOR",
};

test("release guard blocks every operation with 423 on the compliance kill switch and audits it", async () => {
  const holdStore = createInMemoryHoldStore();
  for (const operation of ["manual-release", "auto-release", "cancel", "claim-accept", "mediation"] as const) {
    holdStore.audits.length = 0;
    await assert.rejects(
      () =>
        assertReleaseAllowed(
          { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", operation, reason: "Refund" },
          { db: holdStore.db, isComplianceKillSwitchEnabled: () => true },
        ),
      (error: unknown) =>
        error instanceof EscrowServiceError && error.status === 423 && /kill switch/i.test(error.message),
    );
    const audit = killSwitchAudit(holdStore.audits);
    assert.ok(audit, `missing kill-switch audit for ${operation}`);
    assert.equal(audit.depositRequestId, "dep_1");
    assert.equal(audit.actorId, "host_1");
    assert.equal(audit.actorRole, "HOST");
    assert.equal(audit.metadata?.operation, operation);
    assert.equal(audit.metadata?.isAutoRelease, false);
    assert.equal(audit.metadata?.reason, "Compliance kill switch is active; releases are paused.");
  }
});

test("release guard marks auto-release audits as SYSTEM_CRON and keeps the last hold check after the kill switch", async () => {
  const holdStore = createInMemoryHoldStore([activeHold]);
  await assert.rejects(
    () =>
      assertReleaseAllowed(
        { depositRequestId: "dep_1", actorId: "SYSTEM_CRON", actorRole: "ADMIN_MEDIATOR", operation: "auto-release", isAutoRelease: true },
        { db: holdStore.db, isComplianceKillSwitchEnabled: () => true },
      ),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 423,
  );
  const audit = killSwitchAudit(holdStore.audits);
  assert.equal(audit?.actorId, null);
  assert.equal(audit?.actorRole, null);
  assert.equal(audit?.metadata?.actorLabel, "SYSTEM_CRON");
  assert.equal(audit?.metadata?.isAutoRelease, true);
  assert.equal(audit?.metadata?.operation, "auto-release");
  // The kill switch short-circuits before holds, so no hold-block event is written.
  assert.equal(holdAudit(holdStore.audits), undefined);
});

test("release guard blocks with 409 on an active hold, auditing ids, types, actor and operation", async () => {
  const holdStore = createInMemoryHoldStore([activeHold]);
  await assert.rejects(
    () =>
      assertReleaseAllowed(
        { depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST", operation: "cancel", reason: "Trip cancelled" },
        { db: holdStore.db },
      ),
    (error: unknown) =>
      error instanceof EscrowServiceError && error.status === 409 && /active LEGAL hold/.test(error.message),
  );
  const audit = holdAudit(holdStore.audits);
  assert.equal(audit?.depositRequestId, "dep_1");
  assert.equal(audit?.actorId, "guest_1");
  assert.equal(audit?.actorRole, "GUEST");
  assert.deepEqual(audit?.metadata?.holdIds, ["hold_1"]);
  assert.deepEqual(audit?.metadata?.holdTypes, ["LEGAL"]);
  assert.equal(audit?.metadata?.operation, "cancel");
  assert.equal(audit?.metadata?.isAutoRelease, false);
  assert.equal(audit?.metadata?.reason, "Trip cancelled");
});

test("release guard fails closed when the audit store rejects and never checks holds", async () => {
  let holdChecks = 0;
  await assert.rejects(
    () =>
      assertReleaseAllowed(
        { depositRequestId: "dep_1", operation: "manual-release" },
        {
          db: {
            depositHold: { findMany: async () => { holdChecks += 1; return []; } },
            auditEvent: { create: async () => { throw new Error("audit down"); } },
          },
          isComplianceKillSwitchEnabled: () => true,
        },
      ),
    /audit down/,
  );
  assert.equal(holdChecks, 0);

  await assert.rejects(
    () =>
      assertReleaseAllowed(
        { depositRequestId: "dep_1", operation: "manual-release" },
        {
          db: {
            depositHold: { findMany: async () => [activeHold as never] },
            auditEvent: { create: async () => { throw new Error("audit down"); } },
          },
        },
      ),
    /audit down/,
  );
});

test("cancel FUNDED is blocked by an active hold before any escrow transaction", async () => {
  const holdStore = createInMemoryHoldStore([activeHold]);
  const { deps, tw, deposit, transitions } = createCancelHarness(holdStore);

  await assert.rejects(
    () => cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST", reason: "Trip cancelled" }, deps),
    (error: unknown) =>
      error instanceof EscrowServiceError && error.status === 409 && /active LEGAL hold/.test(error.message),
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "FUNDED");
  const audit = holdAudit(holdStore.audits);
  assert.equal(audit?.actorId, "guest_1");
  assert.equal(audit?.actorRole, "GUEST");
  assert.equal(audit?.metadata?.operation, "cancel");
});

test("cancel FUNDED is blocked with 423 by the kill switch before any escrow transaction", async () => {
  const holdStore = createInMemoryHoldStore();
  const { deps, tw, deposit, transitions } = createCancelHarness(holdStore);
  deps.isComplianceKillSwitchEnabled = () => true;

  await assert.rejects(
    () => cancelDepositBeforeCheckIn({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST", reason: "Trip cancelled" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 423,
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "FUNDED");
  const audit = killSwitchAudit(holdStore.audits);
  assert.equal(audit?.actorId, "guest_1");
  assert.equal(audit?.metadata?.operation, "cancel");
});

test("claim ACCEPT is blocked by an active hold, leaving the claim, deposit and chain untouched", async () => {
  const holdStore = createInMemoryHoldStore([activeHold]);
  const { deps, tw, deposit, claim, escrow, transitions } = createClaimHarness(holdStore);

  await assert.rejects(
    () => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps),
    (error: unknown) =>
      error instanceof EscrowServiceError && error.status === 409 && /active LEGAL hold/.test(error.message),
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "CLAIM_PROPOSED");
  assert.equal(claim.status, "PROPOSED");
  assert.equal(escrow.releaseTxHash, null);
  const audit = holdAudit(holdStore.audits);
  assert.equal(audit?.actorId, "g_1");
  assert.equal(audit?.actorRole, "GUEST");
  assert.equal(audit?.metadata?.operation, "claim-accept");
  assert.equal(audit?.metadata?.reason, "Active compliance hold blocks release.");
});

test("claim ACCEPT is blocked with 423 by the kill switch, leaving the claim, deposit and chain untouched", async () => {
  const holdStore = createInMemoryHoldStore();
  const { deps, tw, deposit, claim, escrow, transitions } = createClaimHarness(holdStore);
  deps.isComplianceKillSwitchEnabled = () => true;

  await assert.rejects(
    () => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 423,
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "CLAIM_PROPOSED");
  assert.equal(claim.status, "PROPOSED");
  assert.equal(escrow.releaseTxHash, null);
  const audit = killSwitchAudit(holdStore.audits);
  assert.equal(audit?.metadata?.operation, "claim-accept");
});

test("mediation split is blocked by an active hold before resolveDispute", async () => {
  const holdStore = createInMemoryHoldStore([activeHold]);
  const { deps, tw, deposit, claim, escrow, transitions } = createMediationHarness(holdStore);

  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" }, deps),
    (error: unknown) =>
      error instanceof EscrowServiceError && error.status === 409 && /active LEGAL hold/.test(error.message),
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(claim.status, "PROPOSED_RESOLUTION");
  assert.equal(escrow.releaseTxHash, null);
  const audit = holdAudit(holdStore.audits);
  assert.equal(audit?.actorId, "m_1");
  assert.equal(audit?.actorRole, "ADMIN_MEDIATOR");
  assert.equal(audit?.metadata?.operation, "mediation");
});

test("mediation split is blocked with 423 by the kill switch before resolveDispute", async () => {
  const holdStore = createInMemoryHoldStore();
  const { deps, tw, deposit, claim, escrow, transitions } = createMediationHarness(holdStore);
  deps.isComplianceKillSwitchEnabled = () => true;

  await assert.rejects(
    () => resolveDisputeSplit({ depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 50, guestAmount: 150, justification: "Partial cleaning fee" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 423,
  );

  assert.deepEqual(tw.sent, []);
  assert.deepEqual(transitions, []);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(claim.status, "PROPOSED_RESOLUTION");
  assert.equal(escrow.releaseTxHash, null);
  const audit = killSwitchAudit(holdStore.audits);
  assert.equal(audit?.metadata?.operation, "mediation");
});
