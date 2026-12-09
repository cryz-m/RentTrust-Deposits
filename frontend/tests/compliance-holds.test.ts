import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import {
  COMPLIANCE_AUDIT_EVENTS,
  type ComplianceAuditEventData,
} from "../server/compliance/audit.ts";
import { isComplianceKillSwitchEnabled } from "../server/compliance/controls.ts";
import {
  approveHoldRelease,
  isReleaseBlocked,
  listActiveHolds,
  placeHold,
  releaseHold,
  requestHoldRelease,
} from "../server/compliance/holds.ts";
import {
  isProductionEnvironment,
  screenDepositForRelease,
} from "../server/compliance/screening.ts";
import { runAutoReleaseCron, type AutoReleaseCronDeps } from "../server/cron/auto-release.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { approveAndReleaseDeposit, type ReleaseDepositDeps } from "../server/deposits/release.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";
import { createInMemoryHoldStore, type SeedDepositHold } from "./helpers/holds-harness.ts";

function createReleaseHarness(
  status: DepositStatus,
  holdStore: ReturnType<typeof createInMemoryHoldStore>,
) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const escrowRecord = {
    id: "esc_1",
    depositRequestId: "dep_1",
    contractId: "CESCROWTEST",
    approverAddress: tw.userKey("host_1").publicKey(),
    serviceProviderAddress: tw.userKey("guest_1").publicKey(),
    releaseSignerAddress: tw.platform.releaseSigner.publicKey(),
    releaseTxHash: null as string | null,
    releasedToGuestAmount: "0" as unknown,
    resolvedAt: null as Date | null,
  };
  const deposit = {
    id: "dep_1",
    publicSlug: "villa-azul",
    currency: "USDC",
    hostId: "host_1",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    amount: "250.000000",
    status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: tw.userKey("host_1").publicKey() },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: tw.userKey("guest_1").publicKey() },
    escrowRecord,
  };
  const deps: ReleaseDepositDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
      depositHold: holdStore.db.depositHold,
      auditEvent: holdStore.db.auditEvent,
    },
    paymentRail: {
      initiatePayout: async (input) => ({
        payoutId: "payout_1",
        depositRequestId: input.depositRequestId,
        method: input.method,
        status: "COMPLETED",
        amountUsd: input.amountUsd,
        destinationPublicKey: input.destinationPublicKey,
        settlementReference: "ref_1",
        mode: "simulated",
      }),
    },
    transitionStatus: async (input) => {
      deposit.status = input.toStatus;
      return { ...deposit };
    },
  };
  const twCalls = () => tw.sent.map((entry) => entry.operation);
  return { deps, twCalls };
}

function createCronDb(
  ids: string[],
  holdStore: ReturnType<typeof createInMemoryHoldStore>,
): NonNullable<AutoReleaseCronDeps["db"]> {
  return {
    depositRequest: {
      findMany: async ({ take }) => ids.slice(0, take).map((id) => ({ id })),
    },
    depositHold: holdStore.db.depositHold,
    auditEvent: holdStore.db.auditEvent,
  };
}

function clearScreening() {
  return {
    status: "CLEAR" as const,
    provider: "fake",
    checkedAt: new Date("2026-12-04T10:00:00Z"),
    referenceId: null,
    matches: null,
    reason: null,
  };
}

function findAudit(
  audits: ComplianceAuditEventData[],
  eventType: string,
): ComplianceAuditEventData | undefined {
  return audits.find((event) => event.eventType === eventType);
}

test("deposit holds can be placed, listed, released, and expose release blocking", async () => {
  const store = createInMemoryHoldStore();
  const hold = await placeHold(
    {
      depositRequestId: "dep_1",
      type: "SANCTIONS",
      reason: "Potential OFAC SDN match",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      metadata: { list: "OFAC SDN" },
    },
    { db: store.db },
  );

  assert.equal(hold.status, "ACTIVE");
  assert.equal(hold.type, "SANCTIONS");
  assert.equal(hold.actorId, "admin_1");
  assert.deepEqual(hold.metadata, { list: "OFAC SDN" });
  assert.equal(await isReleaseBlocked("dep_1", { db: store.db }), true);

  const active = await listActiveHolds("dep_1", { db: store.db });
  assert.equal(active.length, 1);
  assert.equal(active[0].id, hold.id);

  const released = await releaseHold(
    {
      holdId: hold.id,
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      approverId: "admin_2",
      approverRole: "ADMIN_MEDIATOR",
      reason: "False positive",
    },
    { db: store.db },
  );
  assert.equal(released.status, "RELEASED");
  assert.ok(released.releasedAt instanceof Date);
  assert.equal(released.releasedById, "admin_2");
  assert.equal(released.releaseReason, "False positive");
  assert.equal(released.releaseStatus, "APPROVED");
  assert.equal(released.releaseRequestedById, "admin_1");
  assert.equal(released.releaseApprovedById, "admin_2");
  assert.equal(await isReleaseBlocked("dep_1", { db: store.db }), false);
  assert.deepEqual(await listActiveHolds("dep_1", { db: store.db }), []);

  const placedAudit = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_PLACED);
  const releasedAudit = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASED);
  assert.equal(placedAudit?.actorId, "admin_1");
  assert.equal(placedAudit?.actorRole, "ADMIN_MEDIATOR");
  assert.equal(placedAudit?.metadata?.holdType, "SANCTIONS");
  assert.equal(placedAudit?.metadata?.reason, "Potential OFAC SDN match");
  assert.equal(releasedAudit?.actorId, "admin_2");
  assert.equal(releasedAudit?.actorRole, "ADMIN_MEDIATOR");
  assert.equal(releasedAudit?.metadata?.requestedById, "admin_1");
});

test("manual release rejects an active hold and succeeds after dual-control release", async () => {
  const holdStore = createInMemoryHoldStore();
  const hold = await placeHold(
    {
      depositRequestId: "dep_1",
      type: "SANCTIONS",
      reason: "Pending sanctions review",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
    },
    { db: holdStore.db },
  );
  const { deps, twCalls } = createReleaseHarness("CHECKOUT_REVIEW", holdStore);

  await assert.rejects(
    () =>
      approveAndReleaseDeposit(
        { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" },
        deps,
      ),
    (error: unknown) =>
      error instanceof EscrowServiceError &&
      error.status === 409 &&
      /active SANCTIONS hold/.test(error.message),
  );
  assert.deepEqual(twCalls(), []);
  const blockedAudit = findAudit(
    holdStore.audits,
    COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD,
  );
  assert.equal(blockedAudit?.actorId, "host_1");
  assert.equal(blockedAudit?.actorRole, "HOST");
  assert.deepEqual(blockedAudit?.metadata?.holdIds, [hold.id]);
  assert.equal(blockedAudit?.metadata?.operation, "manual-release");
  assert.equal(blockedAudit?.metadata?.isAutoRelease, false);

  await requestHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Screening cleared",
    },
    { db: holdStore.db },
  );
  await approveHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_2",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Screening cleared",
    },
    { db: holdStore.db },
  );

  const released = await approveAndReleaseDeposit(
    { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" },
    deps,
  );
  assert.equal((released.deposit as { status: string }).status, "RELEASED");
  assert.deepEqual(twCalls(), ["approveMilestone", "releaseFunds"]);
});

test("auto-release skips a held deposit and resumes after dual-control release", async () => {
  const holdStore = createInMemoryHoldStore();
  const hold = await placeHold(
    {
      depositRequestId: "dep_held",
      type: "LEGAL",
      reason: "Legal review requested",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
    },
    { db: holdStore.db },
  );
  const db = createCronDb(["dep_held"], holdStore);
  const releaseCalls: string[] = [];
  const deps: AutoReleaseCronDeps = {
    db,
    releaseDeposit: async (input) => {
      releaseCalls.push(input.depositRequestId);
      return { ok: true };
    },
    compliance: { screenDepositForRelease: async () => clearScreening() },
  };

  const blocked = await runAutoReleaseCron({ now: new Date("2026-12-04T10:00:00Z") }, deps);
  assert.deepEqual(blocked.skippedIds, ["dep_held"]);
  assert.deepEqual(blocked.releasedIds, []);
  assert.deepEqual(blocked.errors, []);
  assert.equal(releaseCalls.length, 0);
  assert.ok(findAudit(holdStore.audits, COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD));

  await requestHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Legal review completed",
    },
    { db: holdStore.db },
  );
  await approveHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_2",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Legal review completed",
    },
    { db: holdStore.db },
  );

  const allowed = await runAutoReleaseCron({ now: new Date("2026-12-04T10:00:00Z") }, deps);
  assert.deepEqual(allowed.releasedIds, ["dep_held"]);
  assert.deepEqual(allowed.skippedIds, []);
  assert.deepEqual(allowed.errors, []);
  assert.equal(releaseCalls.length, 1);
});

test("dual control rejects the same admin and the hold placer for legal/sanctions holds", async () => {
  const store = createInMemoryHoldStore();
  const sanctionsHold = await placeHold(
    {
      depositRequestId: "dep_1",
      type: "SANCTIONS",
      reason: "Sanctions review",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
    },
    { db: store.db },
  );
  await requestHoldRelease(
    {
      holdId: sanctionsHold.id,
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Potential false positive",
    },
    { db: store.db },
  );

  await assert.rejects(
    () =>
      approveHoldRelease(
        {
          holdId: sanctionsHold.id,
          actorId: "admin_1",
          actorRole: "ADMIN_MEDIATOR",
          reason: "Self approval",
        },
        { db: store.db },
      ),
    (error: unknown) =>
      error instanceof Error && error.name === "DepositHoldError" && /second distinct/.test(error.message),
  );
  assert.equal((await listActiveHolds("dep_1", { db: store.db }))[0].releaseStatus, "PENDING");

  const blockedAudit = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASE_BLOCKED);
  assert.equal(blockedAudit?.actorId, "admin_1");
  assert.equal(blockedAudit?.actorRole, "ADMIN_MEDIATOR");
  assert.equal(blockedAudit?.metadata?.violation, "SAME_AS_REQUESTER");

  const legalHold = await placeHold(
    {
      depositRequestId: "dep_2",
      type: "LEGAL",
      reason: "Legal review",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
    },
    { db: store.db },
  );
  await requestHoldRelease(
    {
      holdId: legalHold.id,
      actorId: "admin_2",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Review completed",
    },
    { db: store.db },
  );

  await assert.rejects(
    () =>
      approveHoldRelease(
        {
          holdId: legalHold.id,
          actorId: "admin_1",
          actorRole: "ADMIN_MEDIATOR",
          reason: "Placer tries to approve",
        },
        { db: store.db },
      ),
    (error: unknown) =>
      error instanceof Error && error.name === "DepositHoldError" && /second distinct/.test(error.message),
  );
  const placerViolation = store.audits
    .filter((event) => event.eventType === COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASE_BLOCKED)
    .at(-1);
  assert.equal(placerViolation?.metadata?.violation, "SAME_AS_PLACER");

  const released = await approveHoldRelease(
    {
      holdId: legalHold.id,
      actorId: "admin_3",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Review completed",
    },
    { db: store.db },
  );
  assert.equal(released.status, "RELEASED");
  assert.equal(released.releaseApprovedById, "admin_3");
});

test("manual holds also require a second distinct admin", async () => {
  const store = createInMemoryHoldStore([
    {
      id: "hold_manual",
      depositRequestId: "dep_1",
      type: "MANUAL",
      reason: "Operator review",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
    },
  ]);

  await assert.rejects(
    () =>
      releaseHold(
        {
          holdId: "hold_manual",
          actorId: "admin_1",
          actorRole: "ADMIN_MEDIATOR",
          approverId: "admin_1",
          approverRole: "ADMIN_MEDIATOR",
          reason: "Self release",
        },
        { db: store.db },
      ),
    (error: unknown) => error instanceof Error && error.name === "DepositHoldError",
  );

  const released = await releaseHold(
    {
      holdId: "hold_manual",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      approverId: "admin_2",
      approverRole: "ADMIN_MEDIATOR",
      reason: "Operator review completed",
    },
    { db: store.db },
  );
  assert.equal(released.status, "RELEASED");
  assert.equal(released.releasedById, "admin_2");
});

test("hold audits carry actor, role, type and reason without raw screening payload", async () => {
  const store = createInMemoryHoldStore();
  const hold = await placeHold(
    {
      depositRequestId: "dep_1",
      type: "SANCTIONS",
      reason: "Potential list match",
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      metadata: {
        providerPayload: { matches: [{ name: "Sensitive Person", email: "sensitive@example.com" }] },
      },
    },
    { db: store.db },
  );
  await requestHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_1",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Manual clearance",
    },
    { db: store.db },
  );
  await approveHoldRelease(
    {
      holdId: hold.id,
      actorId: "admin_2",
      actorRole: "ADMIN_MEDIATOR",
      reason: "Second admin confirmed",
    },
    { db: store.db },
  );

  const placed = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_PLACED);
  const requested = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASE_REQUESTED);
  const released = findAudit(store.audits, COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASED);

  for (const event of [placed, requested, released]) {
    assert.ok(event);
    assert.equal(typeof event.metadata?.holdType, "string");
    assert.equal(typeof event.metadata?.reason, "string");
  }
  assert.equal(placed?.actorId, "admin_1");
  assert.equal(requested?.actorId, "admin_1");
  assert.equal(released?.actorId, "admin_2");
  const serialized = JSON.stringify(store.audits);
  assert.equal(serialized.includes("Sensitive Person"), false);
  assert.equal(serialized.includes("sensitive@example.com"), false);
  assert.equal(serialized.includes('"matches"'), false);
});

test("screening decisions are audited without raw matches or subject PII", async () => {
  const holdStore = createInMemoryHoldStore();
  const db = createCronDb(["dep_1"], holdStore);
  const result = await runAutoReleaseCron(
    { now: new Date("2026-12-04T10:00:00Z") },
    {
      db,
      releaseDeposit: async () => ({ ok: true }),
      compliance: {
        screenDepositForRelease: async () => ({
          status: "BLOCKED",
          provider: "fake-sanctions",
          checkedAt: new Date("2026-12-04T10:00:00Z"),
          referenceId: "screen_ref_1",
          matches: [{ name: "Sensitive Person", email: "sensitive@example.com" }],
          reason: "Potential match",
        }),
      },
    },
  );

  assert.deepEqual(result.skippedIds, ["dep_1"]);
  const screeningAudit = findAudit(holdStore.audits, COMPLIANCE_AUDIT_EVENTS.SCREENING_EVALUATED);
  assert.ok(screeningAudit);
  assert.equal(screeningAudit.actorId, null);
  assert.equal(screeningAudit.actorRole, null);
  assert.equal(screeningAudit.metadata?.screeningStatus, "BLOCKED");
  assert.equal(screeningAudit.metadata?.screeningProvider, "fake-sanctions");
  assert.equal(screeningAudit.metadata?.screeningReferenceId, "screen_ref_1");
  const serialized = JSON.stringify(screeningAudit);
  assert.equal(serialized.includes("Sensitive Person"), false);
  assert.equal(serialized.includes("sensitive@example.com"), false);
  assert.equal(serialized.includes('"matches"'), false);
});

test("compliance kill switch pauses auto-release for every deposit", async () => {
  const holdStore = createInMemoryHoldStore();
  const db = createCronDb(["dep_1", "dep_2"], holdStore);
  let releaseCount = 0;

  const result = await runAutoReleaseCron(
    { now: new Date("2026-12-04T10:00:00Z") },
    {
      db,
      isComplianceKillSwitchEnabled: () => true,
      releaseDeposit: async () => {
        releaseCount += 1;
        return { ok: true };
      },
      compliance: { screenDepositForRelease: async () => clearScreening() },
    },
  );

  assert.equal(result.paused, true);
  assert.equal(result.processed, 0);
  assert.deepEqual(result.releasedIds, []);
  assert.deepEqual(result.skippedIds, []);
  assert.equal(releaseCount, 0);
  const audit = findAudit(holdStore.audits, COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH);
  assert.equal(audit?.depositRequestId, null);
  assert.equal(audit?.metadata?.scope, "auto-release-cron");
});

test("compliance kill switch blocks manual release even without active holds", async () => {
  const holdStore = createInMemoryHoldStore();
  const { deps, twCalls } = createReleaseHarness("CHECKOUT_REVIEW", holdStore);
  deps.isComplianceKillSwitchEnabled = () => true;

  await assert.rejects(
    () =>
      approveAndReleaseDeposit(
        { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" },
        deps,
      ),
    (error: unknown) =>
      error instanceof EscrowServiceError && error.status === 423 && /kill switch/i.test(error.message),
  );
  assert.deepEqual(twCalls(), []);
  const audit = findAudit(holdStore.audits, COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH);
  assert.equal(audit?.actorId, "host_1");
  assert.equal(audit?.actorRole, "HOST");
  assert.equal(audit?.metadata?.reason, "Compliance kill switch is active; releases are paused.");
  assert.equal(audit?.metadata?.operation, "manual-release");
});

test("kill switch helper accepts explicit truthy values only", () => {
  for (const value of ["1", "true", "TRUE", "yes", "on"]) {
    assert.equal(isComplianceKillSwitchEnabled({ COMPLIANCE_KILL_SWITCH: value }), true);
  }
  for (const value of [undefined, "", "0", "false", "off", "no"]) {
    assert.equal(isComplianceKillSwitchEnabled({ COMPLIANCE_KILL_SWITCH: value }), false);
  }
});

test("production detection trims APP_ENV and falls back to NODE_ENV when it is empty", () => {
  assert.equal(isProductionEnvironment({ APP_ENV: " Production ", NODE_ENV: "test" }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: "prod" }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: "mainnet" }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: "", NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: "   ", NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ APP_ENV: "development", NODE_ENV: "production" }), false);
  assert.equal(isProductionEnvironment({ NODE_ENV: "test" }), false);
});

test("production screening fails closed when no provider is configured", async () => {
  const checkedAt = new Date("2026-12-04T10:00:00Z");
  const result = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    { env: { NODE_ENV: "production" }, now: () => checkedAt },
  );

  assert.equal(result.status, "ERROR");
  assert.equal(result.provider, "unconfigured");
  assert.match(result.reason ?? "", /production/);
  assert.equal(result.checkedAt, checkedAt);

  const noop = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    { env: { NODE_ENV: "production", SANCTIONS_SCREENING_PROVIDER: "noop" } },
  );
  assert.equal(noop.status, "ERROR");
  assert.equal(noop.provider, "noop");
});

test("outside production a missing provider is an explicit no-op only", async () => {
  const result = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    { env: { NODE_ENV: "test" } },
  );

  assert.equal(result.status, "CLEAR");
  assert.equal(result.provider, "noop");
  assert.match(result.reason ?? "", /dev\/test/);
});

test("screening normalizes provider outcomes and fails closed on provider errors", async () => {
  const manual = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    { env: { NODE_ENV: "production", SANCTIONS_SCREENING_PROVIDER: "manual" } },
  );
  assert.equal(manual.status, "PENDING");
  assert.equal(manual.provider, "manual");

  const blocked = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    {
      env: { NODE_ENV: "test" },
      provider: {
        name: "fake-vendor",
        screen: () => ({ status: "BLOCKED", referenceId: "ref_1", reason: "List match" }),
      },
    },
  );
  assert.equal(blocked.status, "BLOCKED");
  assert.equal(blocked.referenceId, "ref_1");

  const failed = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    {
      env: { NODE_ENV: "test" },
      provider: {
        name: "fake-vendor",
        screen: async () => {
          throw new Error("Provider timeout");
        },
      },
    },
  );
  assert.equal(failed.status, "ERROR");
  assert.equal(failed.provider, "fake-vendor");
  assert.match(failed.reason ?? "", /Provider timeout/);
});

test("auto-release skips deposits when production screening is unavailable", async () => {
  const holdStore = createInMemoryHoldStore();
  const db = createCronDb(["dep_1"], holdStore);
  const releaseCalls: string[] = [];
  const deps: AutoReleaseCronDeps = {
    db,
    releaseDeposit: async (input) => {
      releaseCalls.push(input.depositRequestId);
      return { ok: true };
    },
    compliance: {
      screenDepositForRelease: (subject) =>
        screenDepositForRelease(subject, { env: { NODE_ENV: "production" } }),
    },
  };

  const result = await runAutoReleaseCron({ now: new Date("2026-12-04T10:00:00Z") }, deps);

  assert.deepEqual(result.skippedIds, ["dep_1"]);
  assert.deepEqual(result.releasedIds, []);
  assert.deepEqual(result.errors, []);
  assert.equal(releaseCalls.length, 0);
});

test("auto-release skips pending or blocked sanctions screening results", async () => {
  for (const status of ["PENDING", "BLOCKED"] as const) {
    const holdStore = createInMemoryHoldStore();
    const db = createCronDb(["dep_1"], holdStore);
    let releaseCount = 0;
    const result = await runAutoReleaseCron(
      { now: new Date("2026-12-04T10:00:00Z") },
      {
        db,
        releaseDeposit: async () => {
          releaseCount += 1;
          return { ok: true };
        },
        compliance: {
          screenDepositForRelease: async () => ({
            status,
            provider: "fake-sanctions",
            checkedAt: new Date("2026-12-04T10:00:00Z"),
            referenceId: "screen_ref_1",
            matches: [{ name: "Test Match" }],
            reason: status === "PENDING" ? "Manual review required" : "Sanctions match",
          }),
        },
      },
    );

    assert.deepEqual(result.skippedIds, ["dep_1"]);
    assert.deepEqual(result.releasedIds, []);
    assert.equal(releaseCount, 0);
  }
});

test("held deposits take precedence over a clear screening result", async () => {
  const seed: SeedDepositHold[] = [
    {
      id: "hold_manual_1",
      depositRequestId: "dep_1",
      type: "MANUAL",
      reason: "Operator review",
    },
  ];
  const holdStore = createInMemoryHoldStore(seed);
  const db = createCronDb(["dep_1"], holdStore);
  let releaseCount = 0;
  const result = await runAutoReleaseCron(
    { now: new Date("2026-12-04T10:00:00Z") },
    {
      db,
      releaseDeposit: async () => {
        releaseCount += 1;
        return { ok: true };
      },
      compliance: { screenDepositForRelease: async () => clearScreening() },
    },
  );

  assert.deepEqual(result.skippedIds, ["dep_1"]);
  assert.deepEqual(result.releasedIds, []);
  assert.equal(releaseCount, 0);
});
