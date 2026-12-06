import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import {
  isReleaseBlocked,
  listActiveHolds,
  placeHold,
  releaseHold,
} from "../server/compliance/holds.ts";
import { screenDepositForRelease } from "../server/compliance/screening.ts";
import { runAutoReleaseCron, type AutoReleaseCronDeps } from "../server/cron/auto-release.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { approveAndReleaseDeposit, type ReleaseDepositDeps } from "../server/deposits/release.ts";
import { createInMemoryHoldStore, type SeedDepositHold } from "./helpers/holds-harness.ts";

function createReleaseHarness(
  status: DepositStatus,
  holdStore: ReturnType<typeof createInMemoryHoldStore>,
) {
  const twCalls: string[] = [];
  const escrowRecord = {
    id: "esc_1",
    depositRequestId: "dep_1",
    contractId: "C_ESCROW_1",
    approverAddress: "GHOST_KEY",
    serviceProviderAddress: "GGUEST_KEY",
    releaseSignerAddress: "GHOST_KEY",
    releaseTxHash: null as string | null,
    releasedToGuestAmount: "0" as unknown,
    resolvedAt: null as Date | null,
  };
  const deposit = {
    id: "dep_1",
    hostId: "host_1",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    amount: "250.000000",
    status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST_KEY" },
    escrowRecord,
  };
  const deps: ReleaseDepositDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
      depositHold: holdStore.db.depositHold,
    },
    trustlessWork: {
      approveMilestone: async () => {
        twCalls.push("approveMilestone");
        return {
          mode: "simulated",
          contractId: "C_ESCROW_1",
          unsignedTransaction: "YXBwcm92ZQ==",
          txHash: "tx_approve",
        };
      },
      releaseFunds: async () => {
        twCalls.push("releaseFunds");
        return {
          mode: "simulated",
          contractId: "C_ESCROW_1",
          unsignedTransaction: "cmVsZWFzZQ==",
          txHash: "tx_release",
        };
      },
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
    signXdr: async (_userId, xdr) => ({
      signedXdr: `${xdr}_signed`,
      publicKey: "GHOST_KEY",
    }),
    wrapFeeBump: async ({ innerXdr }) => ({
      feeBumpXdr: innerXdr,
      txHash: "tx_feebump",
      sponsorPublicKey: "GSPONSOR",
      maxFeeStroops: 100_000,
      mode: "simulated",
    }),
    transitionStatus: async (input) => {
      deposit.status = input.toStatus;
      return { ...deposit };
    },
  };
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
    { holdId: hold.id, actorId: "admin_2", reason: "False positive" },
    { db: store.db },
  );
  assert.equal(released.status, "RELEASED");
  assert.ok(released.releasedAt instanceof Date);
  assert.equal(released.releasedById, "admin_2");
  assert.equal(released.releaseReason, "False positive");
  assert.equal(await isReleaseBlocked("dep_1", { db: store.db }), false);
  assert.deepEqual(await listActiveHolds("dep_1", { db: store.db }), []);
});

test("manual release rejects an active hold and succeeds after the hold is released", async () => {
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
  assert.deepEqual(twCalls, []);

  await releaseHold(
    { holdId: hold.id, actorId: "admin_2", reason: "Screening cleared" },
    { db: holdStore.db },
  );

  const released = await approveAndReleaseDeposit(
    { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" },
    deps,
  );
  assert.equal((released.deposit as { status: string }).status, "RELEASED");
  assert.deepEqual(twCalls, ["approveMilestone", "releaseFunds"]);
});

test("auto-release skips a held deposit and resumes after the hold is released", async () => {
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

  await releaseHold(
    { holdId: hold.id, actorId: "admin_2", reason: "Legal review completed" },
    { db: holdStore.db },
  );

  const allowed = await runAutoReleaseCron({ now: new Date("2026-12-04T10:00:00Z") }, deps);
  assert.deepEqual(allowed.releasedIds, ["dep_held"]);
  assert.deepEqual(allowed.skippedIds, []);
  assert.deepEqual(allowed.errors, []);
  assert.equal(releaseCalls.length, 1);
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
