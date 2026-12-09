import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { createDepositLink } from "../server/deposits/create.ts";
import {
  EscrowServiceError,
  deployDepositEscrow,
  fundDepositEscrow,
} from "../server/deposits/escrow.ts";
import {
  claimEscrowOperation,
  ESCROW_OPERATION_STALE_MS,
} from "../server/deposits/escrow-operation.ts";
import { cancelDepositBeforeCheckIn } from "../server/deposits/lifecycle.ts";
import { resolveDisputeSplit } from "../server/deposits/mediation.ts";
import { approveAndReleaseDeposit } from "../server/deposits/release.ts";
import { recordArrivalCheckIn } from "../server/deposits/arrival.ts";
import { proposePartialClaim } from "../server/deposits/claim.ts";
import { respondToPartialClaim } from "../server/deposits/claim-response.ts";
import type { HorizonTransactionStatus } from "../server/stellar/transactions.ts";
import { createE2EDeps } from "./helpers/e2e-harness.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

const GUEST = { actorId: "guest_1", actorRole: "GUEST" as const };

async function setupDeposit() {
  const e2e = createE2EDeps();
  const { store } = e2e;
  await store.user.create({ data: { id: "host_1", email: "host@renttrust.cr", role: "HOST" } });
  await store.user.create({ data: { id: "guest_1", email: "guest@renttrust.cr", role: "GUEST" } });
  await store.property.create({
    data: {
      id: "prop_1",
      hostId: "host_1",
      name: "Casa Tamarindo",
      reviewWindowHours: 48,
      currency: "USDC",
      isActive: true,
      ...completeOnboarding(),
    },
  });
  const deposit = await createDepositLink(
    "host_1",
    {
      propertyId: "prop_1",
      guestEmail: "guest@renttrust.cr",
      guestName: "Ana",
      amount: 250,
      checkInAt: new Date(Date.now() + 3 * 86_400_000),
      checkoutAt: new Date(Date.now() + 6 * 86_400_000),
    },
    { db: store },
  );
  await store.depositRequest.update({ where: { id: deposit.id }, data: { guestId: "guest_1" } });
  await store.auditEvent.create({
    data: {
      depositRequestId: deposit.id,
      actorId: "guest_1",
      actorRole: "GUEST",
      eventType: "TERMS_ACCEPTED",
    },
  });
  const row = () => store.deposits.get(deposit.id)!;
  const sentOps = (operation: string) =>
    e2e.tw.sent.filter((t) => t.operation === operation).length;
  return { ...e2e, depositId: deposit.id, row, sentOps };
}

const is409 = (error: unknown) => error instanceof EscrowServiceError && error.status === 409;

test("concurrent deploys create exactly one contract", async () => {
  const { deps, depositId, store, sentOps } = await setupDeposit();
  const results = await Promise.allSettled([
    deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.some((r) => r.status === "rejected" && is409(r.reason)));
  assert.equal(sentOps("deployEscrow"), 1);
  assert.equal(
    [...store.escrows.values()].filter((e) => e.depositRequestId === depositId).length,
    1,
  );

  // The claim is released: a later retry is a no-op returning the same escrow.
  const again = await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  assert.equal(sentOps("deployEscrow"), 1);
  assert.ok(again.escrow.contractId);
});

test("concurrent funding spends the guest's USDC once", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  const results = await Promise.allSettled([
    fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && is409(r.reason)).length, 2);
  assert.equal(sentOps("fundEscrow"), 1);
  assert.equal(row().status, "FUNDED");
  assert.equal(row().escrowOperation, null);

  // A sequential retry after success sees FUNDED and refuses before any transaction.
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 1);
});

test("a fund that landed on-chain but crashed before the DB write is finished on retry, never re-funded", async () => {
  const { deps, depositId, row, sentOps, store } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);

  const crashing = {
    ...deps,
    transitionStatus: async () => {
      throw new Error("database connection lost");
    },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, crashing),
    /database connection lost/,
  );
  assert.equal(sentOps("fundEscrow"), 1);
  // Outcome unknown to the DB: the claim stays, with the signed hash recorded.
  assert.equal(row().escrowOperation, "fundEscrow");
  const landedHash = row().escrowOperationTxHash as string;
  assert.match(landedHash, /^[a-f0-9]{64}$/);

  // Immediately retrying while Horizon has not indexed it yet: wait, do not resubmit.
  const notYet = {
    ...deps,
    escrowOperation: { txStatus: async (): Promise<HorizonTransactionStatus> => "NOT_FOUND" },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, notYet),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 1);

  const looked: string[] = [];
  const landed = {
    ...deps,
    escrowOperation: {
      txStatus: async (hash: string): Promise<HorizonTransactionStatus> => {
        looked.push(hash);
        return "SUCCESS";
      },
    },
  };
  const recovered = await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, landed);
  assert.deepEqual(looked, [landedHash]);
  assert.equal(sentOps("fundEscrow"), 1);
  assert.equal(recovered.escrow.fundTxHash, landedHash);
  assert.equal(row().status, "FUNDED");
  assert.equal(row().escrowOperation, null);
  const funded = store.audits.find(
    (a) => a.depositRequestId === depositId && a.eventType === "ESCROW_FUNDED",
  );
  assert.equal((funded?.metadata as Record<string, unknown>).recovered, true);
});

test("a failed or abandoned transaction lets the next attempt resubmit", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  const crashing = {
    ...deps,
    transitionStatus: async () => {
      throw new Error("crash");
    },
  };
  await assert.rejects(() =>
    fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, crashing),
  );

  // Horizon says the envelope failed: it can never land, so take over at once.
  const failed = {
    ...deps,
    escrowOperation: { txStatus: async (): Promise<HorizonTransactionStatus> => "FAILED" },
  };
  await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, failed);
  assert.equal(sentOps("fundEscrow"), 2);
  assert.equal(row().status, "FUNDED");
});

test("a stale claim whose transaction never reached Horizon is taken over", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  await assert.rejects(() =>
    fundDepositEscrow(
      { depositRequestId: depositId, ...GUEST },
      {
        ...deps,
        transitionStatus: async () => {
          throw new Error("crash");
        },
      },
    ),
  );

  const later = new Date(Date.now() + ESCROW_OPERATION_STALE_MS + 1_000);
  const stale = {
    ...deps,
    escrowOperation: {
      txStatus: async (): Promise<HorizonTransactionStatus> => "NOT_FOUND",
      now: () => later,
    },
  };
  await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, stale);
  assert.equal(sentOps("fundEscrow"), 2);
  assert.equal(row().status, "FUNDED");
});

test("a failure before signing releases the claim immediately", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  const twDown = {
    ...deps,
    trustlessWork: {
      ...deps.trustlessWork,
      fundEscrow: async () => {
        throw new Error("Trustless Work 503");
      },
    },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, twDown),
    /Trustless Work 503/,
  );
  assert.equal(row().escrowOperation, null);
  await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  assert.equal(sentOps("fundEscrow"), 1);
});

async function fundedDeposit() {
  const setup = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: setup.depositId, ...GUEST }, setup.deps);
  await fundDepositEscrow({ depositRequestId: setup.depositId, ...GUEST }, setup.deps);
  return setup;
}

test("concurrent manual release and cancellation move the funds once", async () => {
  const { deps, depositId, row, sentOps } = await fundedDeposit();
  const results = await Promise.allSettled([
    approveAndReleaseDeposit(
      { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
      deps,
    ),
    approveAndReleaseDeposit(
      { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
      deps,
    ),
    cancelDepositBeforeCheckIn(
      { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
      deps,
    ),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(sentOps("releaseFunds"), 1);
  assert.ok(["RELEASED", "CANCELLED"].includes(String(row().status)));
  assert.equal(row().escrowOperation, null);
});

test("cancel from PENDING_FUND takes the claim, blocks funding, and returns", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);

  let releaseTransition!: () => void;
  const transitionGate = new Promise<void>((resolve) => {
    releaseTransition = resolve;
  });
  let insideClaim!: () => void;
  const claimEntered = new Promise<void>((resolve) => {
    insideClaim = resolve;
  });
  const paused = {
    ...deps,
    transitionStatus: async (input: Parameters<NonNullable<typeof deps.transitionStatus>>[0]) => {
      if (input.toStatus === "CANCELLED") {
        insideClaim();
        await transitionGate;
      }
      return deps.transitionStatus(input);
    },
  };

  const cancelling = cancelDepositBeforeCheckIn(
    { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
    paused,
  );
  await claimEntered;
  assert.equal(row().escrowOperation, "cancel");

  // While cancel holds the claim no fund can start.
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 0);

  releaseTransition();
  const result = await cancelling;
  assert.equal(row().status, "CANCELLED");
  assert.equal(row().escrowOperation, null);
  assert.equal(result.releaseTxHash, null);
  assert.equal(sentOps("approveMilestone"), 0);
  assert.equal(sentOps("releaseFunds"), 0);

  // Once cancelled a fund cannot run either.
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 0);
});

test("a fund that commits FUNDED after the cancel read makes the cancel claim fail with 409", async () => {
  const { deps, depositId, row, sentOps, store } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);

  let firstRead = true;
  const racing = {
    ...deps,
    db: {
      ...store,
      depositRequest: {
        ...store.depositRequest,
        findUnique: async (args: { where: { id: string }; include?: Record<string, unknown> }) => {
          const snapshot = await store.depositRequest.findUnique(args);
          // A concurrent fund commits after this read but before the claim CAS.
          if (firstRead) {
            firstRead = false;
            await store.depositRequest.update({ where: { id: depositId }, data: { status: "FUNDED" } });
          }
          return snapshot;
        },
      },
    },
  };

  await assert.rejects(
    () =>
      cancelDepositBeforeCheckIn(
        { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
        racing,
      ),
    is409,
  );
  assert.equal(row().status, "FUNDED");
  assert.equal(row().escrowOperation, null);
  assert.equal(sentOps("approveMilestone"), 0);
  assert.equal(sentOps("releaseFunds"), 0);
  assert.equal(
    store.audits.filter(
      (a) => a.depositRequestId === depositId && a.eventType === "DEPOSIT_CANCELLED",
    ).length,
    0,
  );
});

test("concurrent funded cancels release the escrow exactly once", async () => {
  const { deps, depositId, row, sentOps, store } = await fundedDeposit();
  const results = await Promise.allSettled([
    cancelDepositBeforeCheckIn(
      { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
      deps,
    ),
    cancelDepositBeforeCheckIn(
      { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
      deps,
    ),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  assert.equal(fulfilled.length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && is409(r.reason)).length, 1);
  assert.equal(row().status, "CANCELLED");
  assert.equal(row().escrowOperation, null);
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 1);
  assert.match(String((fulfilled[0] as PromiseFulfilledResult<{ releaseTxHash: string | null }>).value.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(
    store.audits.filter(
      (a) => a.depositRequestId === depositId && a.eventType === "DEPOSIT_CANCELLED",
    ).length,
    1,
  );
});

test("cancel from DRAFT takes the claim and cancels without escrow calls", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  const result = await cancelDepositBeforeCheckIn(
    { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
    deps,
  );
  assert.equal(row().status, "CANCELLED");
  assert.equal(row().escrowOperation, null);
  assert.equal(result.releaseTxHash, null);
  assert.equal(sentOps("deployEscrow"), 0);
  assert.equal(sentOps("fundEscrow"), 0);
});

test("the fund path still funds once after the cancel claim change", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  const funded = await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  assert.equal(row().status, "FUNDED");
  assert.equal(row().escrowOperation, null);
  assert.match(String(funded.escrow.fundTxHash), /^[a-f0-9]{64}$/);
  assert.equal(sentOps("fundEscrow"), 1);
});

test("a different operation never takes over a landed release and needs reconciliation", async () => {
  const { deps, depositId, row, sentOps } = await fundedDeposit();
  const crashing = {
    ...deps,
    transitionStatus: async () => {
      throw new Error("crash after release");
    },
  };
  await assert.rejects(() =>
    approveAndReleaseDeposit(
      { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
      crashing,
    ),
  );
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(row().escrowOperation, "release");

  const landed = {
    ...deps,
    escrowOperation: {
      txStatus: async (): Promise<HorizonTransactionStatus> => "SUCCESS",
      now: () => new Date(Date.now() + ESCROW_OPERATION_STALE_MS * 2),
    },
  };
  await assert.rejects(
    () =>
      cancelDepositBeforeCheckIn(
        { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
        landed,
      ),
    (error: unknown) => is409(error) && /reconciliation required/.test((error as Error).message),
  );
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(row().status, "FUNDED");
});

test("the claim re-checks status atomically against a stale read", async () => {
  const rows = new Map<string, Record<string, unknown>>([
    ["dep_1", { id: "dep_1", status: "FUNDED", escrowOperation: null }],
  ]);
  const db = {
    depositRequest: {
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const row = rows.get(String(where.id))!;
        const statusOk = (where.status as { in: string[] }).in.includes(String(row.status));
        if (!statusOk || row.escrowOperation !== where.escrowOperation) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
  // The caller read PENDING_FUND earlier; the deposit is FUNDED now.
  await assert.rejects(
    () =>
      claimEscrowOperation(db, {
        deposit: { id: "dep_1", escrowOperation: null },
        operation: "fundEscrow",
        allowedStatuses: ["PENDING_FUND"],
      }),
    is409,
  );
  assert.equal(rows.get("dep_1")!.escrowOperation, null);
});

test("a failure before the network submit releases the claim immediately", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  // The signed hash is recorded, then the sponsor/fee-bump step fails: nothing can land.
  const sponsorDown = {
    ...deps,
    wrapFeeBump: async () => {
      throw new Error("STELLAR_SPONSOR_SECRET_KEY is not configured");
    },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, sponsorDown),
    /SPONSOR/,
  );
  assert.equal(sentOps("fundEscrow"), 0);
  assert.equal(row().escrowOperation, null);
  assert.equal(row().escrowOperationToken, null);
  assert.equal(row().escrowOperationTxHash, null);

  // The claim is free: the retry needs no stale window and submits exactly once.
  await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  assert.equal(row().status, "FUNDED");
  assert.equal(sentOps("fundEscrow"), 1);
});

test("an unknown submit outcome keeps the claim and blocks an immediate retry", async () => {
  const { deps, depositId, row, sentOps } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
  // The submit call throws and Horizon cannot confirm the hash: the outcome is unknown.
  const losingResponse = Object.create(deps.trustlessWork) as typeof deps.trustlessWork;
  losingResponse.sendTransaction = async () => {
    throw new Error("socket hang up");
  };
  const unknown = {
    ...deps,
    trustlessWork: losingResponse,
    verifyTx: async () => {
      throw new Error("Horizon: transaction not found");
    },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, unknown),
    /socket hang up/,
  );
  assert.equal(sentOps("fundEscrow"), 0);
  assert.equal(row().escrowOperation, "fundEscrow");
  assert.match(String(row().escrowOperationTxHash), /^[a-f0-9]{64}$/);

  // Without Horizon saying it failed, a retry must not resubmit during the stale window.
  const notYet = {
    ...deps,
    escrowOperation: { txStatus: async (): Promise<HorizonTransactionStatus> => "NOT_FOUND" },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, notYet),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 0);
});

test("a stale claim cannot clear or overwrite a newer claim", async () => {
  const row: Record<string, unknown> = {
    id: "dep_1",
    status: "FUNDED",
    escrowOperation: null,
    escrowOperationStartedAt: null,
    escrowOperationTxHash: null,
    escrowOperationToken: null,
  };
  const db = {
    depositRequest: {
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        for (const [key, expected] of Object.entries(where)) {
          if (key === "id") continue;
          if (key === "status") {
            if (!(expected as { in: string[] }).in.includes(String(row.status))) return { count: 0 };
            continue;
          }
          const actual = row[key] ?? null;
          const same = expected instanceof Date && actual instanceof Date ? expected.getTime() === actual.getTime() : actual === expected;
          if (!same) return { count: 0 };
        }
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
  const t0 = new Date("2026-12-07T12:00:00.000Z");
  const input = { deposit: { id: "dep_1" }, operation: "release" as const, allowedStatuses: ["FUNDED" as const] };
  const first = await claimEscrowOperation(db, input, { now: () => t0, txStatus: async () => "NOT_FOUND" });
  const firstToken = row.escrowOperationToken;
  assert.equal(typeof firstToken, "string");

  // A later attempt takes the claim over once the stale window has passed.
  const later = new Date(t0.getTime() + ESCROW_OPERATION_STALE_MS + 1);
  const second = await claimEscrowOperation(
    db,
    { ...input, deposit: { ...row } as { id: string } },
    { now: () => later, txStatus: async () => "NOT_FOUND" },
  );
  const secondToken = row.escrowOperationToken;
  assert.equal(typeof secondToken, "string");
  assert.notEqual(secondToken, firstToken);

  // The stale attempt cannot write its hash, clear the claim or release it.
  await assert.rejects(() => first.recordTx("aa".repeat(32)), /taken over/);
  assert.equal(row.escrowOperationTxHash, null);
  await first.complete();
  await first.abandon();
  assert.equal(row.escrowOperation, "release");
  assert.equal(row.escrowOperationToken, secondToken);
  assert.equal(second.recoveredTxHash, null);

  // The current claim still owns the row.
  await second.recordTx("bb".repeat(32));
  assert.equal(row.escrowOperationTxHash, "bb".repeat(32));
  await second.complete();
  assert.equal(row.escrowOperation, null);
  assert.equal(row.escrowOperationToken, null);
});

test("reconciliation reports every DB/chain disagreement and stays quiet when they agree", async () => {
  const { reconcileEscrows } = await import("../server/deposits/escrow-reconciliation.ts");
  const now = new Date("2026-12-07T12:00:00.000Z");
  const old = new Date(now.getTime() - ESCROW_OPERATION_STALE_MS - 60_000);
  const escrow = (contractId: string, fundedAmount: number | null = 250) => ({
    contractId,
    fundedAmount,
    expectedAmount: 250,
  });
  const stuckRows = [
    {
      id: "dep_stuck",
      status: "PENDING_FUND" as const,
      amount: "250",
      escrowOperation: "fundEscrow",
      escrowOperationStartedAt: old,
      escrowOperationTxHash: "aa".repeat(32),
      escrowRecord: escrow("C_STUCK", null),
    },
  ];
  const escrowRows = [
    { id: "dep_ok", status: "FUNDED" as const, amount: "250", escrowRecord: escrow("C_OK") },
    {
      id: "dep_pending",
      status: "PENDING_FUND" as const,
      amount: "250",
      escrowRecord: escrow("C_PENDING", null),
    },
    {
      id: "dep_short",
      status: "CHECKED_IN" as const,
      amount: "250",
      escrowRecord: escrow("C_SHORT"),
    },
    {
      id: "dep_unknown",
      status: "CHECKOUT_REVIEW" as const,
      amount: "250",
      escrowRecord: escrow("C_UNKNOWN"),
    },
    {
      id: "dep_settled",
      status: "DISPUTE_OPEN" as const,
      amount: "250",
      escrowRecord: escrow("C_SETTLED"),
    },
    { id: "dep_left", status: "RELEASED" as const, amount: "250", escrowRecord: escrow("C_LEFT") },
    { id: "dep_done", status: "RELEASED" as const, amount: "250", escrowRecord: escrow("C_DONE") },
    { id: "dep_err", status: "FUNDED" as const, amount: "250", escrowRecord: escrow("C_ERR") },
  ];
  const chain: Record<string, { balance: number | null; released?: boolean }> = {
    C_OK: { balance: 250 },
    C_PENDING: { balance: 250 },
    C_SHORT: { balance: 100 },
    C_UNKNOWN: { balance: null },
    C_SETTLED: { balance: 0, released: true },
    C_LEFT: { balance: 3.25 },
    C_DONE: { balance: 0 },
  };
  const report = await reconcileEscrows({
    now: () => now,
    db: {
      depositRequest: {
        findMany: async ({ where }) =>
          ("escrowOperation" in where ? stuckRows : escrowRows) as never,
      },
    },
    trustlessWork: {
      getEscrow: async ({ contractId }) => {
        if (contractId === "C_ERR") throw new Error("Trustless Work 503");
        const c = chain[contractId];
        return {
          mode: "live",
          contractId,
          balance: c.balance,
          flags: { disputed: false, released: Boolean(c.released), resolved: false },
        };
      },
    },
    txStatus: async () => "SUCCESS",
  });
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.findings.map((f) => [f.type, f.depositRequestId]),
    [
      ["STUCK_OPERATION", "dep_stuck"],
      ["FUNDED_ON_CHAIN_DB_PENDING", "dep_pending"],
      ["BALANCE_SHORTFALL", "dep_short"],
      ["BALANCE_UNKNOWN", "dep_unknown"],
      ["CHAIN_SETTLED_DB_OPEN", "dep_settled"],
      ["FUNDS_LEFT_ON_CHAIN", "dep_left"],
      ["LOOKUP_FAILED", "dep_err"],
    ],
  );
  assert.equal(report.findings[0].txStatus, "SUCCESS");

  const clean = await reconcileEscrows({
    now: () => now,
    db: {
      depositRequest: {
        findMany: async ({ where }) =>
          ("escrowOperation" in where ? [] : [escrowRows[0], escrowRows[6]]) as never,
      },
    },
    trustlessWork: {
      getEscrow: async ({ contractId }) => ({
        mode: "live",
        contractId,
        balance: chain[contractId].balance,
        flags: { disputed: false, released: false, resolved: false },
      }),
    },
  });
  assert.deepEqual(
    { ok: clean.ok, checked: clean.checked, findings: clean.findings },
    { ok: true, checked: 2, findings: [] },
  );

  const simulated = await reconcileEscrows({
    now: () => now,
    db: {
      depositRequest: {
        findMany: async ({ where }) => ("escrowOperation" in where ? [] : [escrowRows[2]]) as never,
      },
    },
    trustlessWork: {
      getEscrow: async ({ contractId }) => ({
        mode: "simulated",
        contractId,
        balance: null,
        flags: { disputed: false, released: false, resolved: false },
      }),
    },
  });
  assert.deepEqual(
    { ok: simulated.ok, simulated: simulated.simulated },
    { ok: true, simulated: 1 },
  );
});

// Two-transaction flows: each step's hash is recorded, so a retry knows which step landed.
const landedOnHorizon = (sent: Array<{ txHash: string }>) => async (hash: string): Promise<HorizonTransactionStatus> =>
  sent.some((t) => t.txHash === hash) ? "SUCCESS" : "NOT_FOUND";
const afterStaleWindow = () => new Date(Date.now() + ESCROW_OPERATION_STALE_MS * 2);

/** A Trustless Work stand-in whose submit of `operation` is lost: nothing lands and Horizon cannot confirm. */
function losingSubmit(deps: Awaited<ReturnType<typeof fundedDeposit>>["deps"], operation: string) {
  const tw = Object.create(deps.trustlessWork) as typeof deps.trustlessWork;
  const original = deps.trustlessWork.sendTransaction.bind(deps.trustlessWork);
  tw.sendTransaction = async (input) => {
    if (input.operation === operation) throw new Error("socket hang up");
    return original(input);
  };
  return {
    ...deps,
    trustlessWork: tw,
  };
}

test("approve landed and release failed: the retry submits only the release", async () => {
  const { deps, depositId, row, sentOps, tw } = await fundedDeposit();
  const failing = losingSubmit(deps, "releaseFunds");
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, failing),
    /socket hang up/,
  );
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 0);
  // The claim keeps the release hash as the latest and remembers the approve hash too.
  assert.equal(row().escrowOperation, "release");

  const retry = {
    ...deps,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow },
  };
  const result = await approveAndReleaseDeposit(
    { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
    retry,
  );
  assert.equal(sentOps("approveMilestone"), 1, "approve must not be submitted twice");
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(row().status, "RELEASED");
  assert.equal(row().escrowOperation, null);
  assert.ok(result.releaseTxHash);
});

test("a fresh claim whose approve already landed is never taken over inside the stale window", async () => {
  const { deps, depositId, row, sentOps, tw } = await fundedDeposit();
  const failing = losingSubmit(deps, "releaseFunds");
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, failing),
    /socket hang up/,
  );
  // Attempt A is between its two transactions: approve landed, release not signed yet.
  const live = row();
  const steps = JSON.parse(String(live.escrowOperationSteps ?? "{}")) as Record<string, string>;
  live.escrowOperationSteps = JSON.stringify({ approveMilestone: steps.approveMilestone });
  live.escrowOperationTxHash = steps.approveMilestone;
  live.escrowOperationStartedAt = new Date();
  const tokenBefore = live.escrowOperationToken;
  const concurrent = {
    ...deps,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent) },
  };
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, concurrent),
    (error: unknown) => is409(error),
  );
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 0, "a concurrent request submits nothing");
  assert.equal(row().escrowOperationToken, tokenBefore, "the live claim keeps its owner");
});

test("approve and release both landed but the DB write failed: the retry requires reconciliation and pays nothing", async () => {
  const { deps, depositId, row, sentOps, tw, store } = await fundedDeposit();
  let payouts = 0;
  const countedRail = {
    initiatePayout: async (input: Parameters<typeof deps.paymentRail.initiatePayout>[0]) => {
      payouts += 1;
      return deps.paymentRail.initiatePayout(input);
    },
  };
  const crashing = {
    ...deps,
    paymentRail: countedRail,
    transitionStatus: async () => {
      throw new Error("database connection lost");
    },
  };
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, crashing),
    /database connection lost/,
  );
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(payouts, 1);

  const retry = {
    ...deps,
    paymentRail: countedRail,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow },
  };
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, retry),
    (error: unknown) => is409(error) && /reconciliation required/.test((error as Error).message),
  );
  assert.equal(payouts, 1, "no second payout");
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(row().status, "FUNDED");
  assert.equal(
    store.audits.filter((a) => a.depositRequestId === depositId && a.eventType === "DEPOSIT_RELEASED").length,
    0,
  );
});

test("a dispute opened on-chain but not resolved is resumed with the resolve only", async () => {
  const { deps, depositId, row, sentOps, tw, store } = await fundedDeposit();
  await store.depositRequest.update({
    where: { id: depositId },
    data: { assignedMediatorId: "med_1", status: "CLAIM_PROPOSED" },
  });
  const input = {
    depositRequestId: depositId,
    mediatorId: "med_1",
    mediatorRole: "ADMIN_MEDIATOR" as const,
    hostAmount: 75,
    guestAmount: 175,
    justification: "Shared responsibility",
  };
  const failing = losingSubmit(deps, "resolveDispute");
  await assert.rejects(() => resolveDisputeSplit(input, failing), /socket hang up/);
  assert.equal(sentOps("startDispute"), 1);
  assert.equal(sentOps("resolveDispute"), 0);

  const retry = {
    ...deps,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow },
  };
  const resolved = await resolveDisputeSplit(input, retry);
  assert.equal(sentOps("startDispute"), 1, "the dispute must not be opened twice");
  assert.equal(sentOps("resolveDispute"), 1);
  assert.equal(row().status, "RESOLVED_SPLIT");
  assert.equal(row().escrowOperation, null);
  assert.ok(resolved.releaseTxHash);
});

test("a resolved dispute that was not recorded still requires reconciliation", async () => {
  const { deps, depositId, row, sentOps, tw, store } = await fundedDeposit();
  await store.depositRequest.update({
    where: { id: depositId },
    data: { assignedMediatorId: "med_1", status: "CLAIM_PROPOSED" },
  });
  const input = {
    depositRequestId: depositId,
    mediatorId: "med_1",
    mediatorRole: "ADMIN_MEDIATOR" as const,
    hostAmount: 75,
    guestAmount: 175,
    justification: "Shared responsibility",
  };
  const crashing = {
    ...deps,
    transitionStatus: async () => {
      throw new Error("database connection lost");
    },
  };
  await assert.rejects(() => resolveDisputeSplit(input, crashing), /database connection lost/);
  assert.equal(sentOps("resolveDispute"), 1);
  const retry = {
    ...deps,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow },
  };
  await assert.rejects(
    () => resolveDisputeSplit(input, retry),
    (error: unknown) => is409(error) && /reconciliation required/.test((error as Error).message),
  );
  assert.equal(sentOps("resolveDispute"), 1);
  assert.equal(row().status, "CLAIM_PROPOSED");
});

test("the transition committed but clearing the claim failed: the retry is refused and pays nothing twice", async () => {
  const { deps, depositId, row, sentOps, tw, store } = await fundedDeposit();
  let payouts = 0;
  const countedRail = {
    initiatePayout: async (input: Parameters<typeof deps.paymentRail.initiatePayout>[0]) => {
      payouts += 1;
      return deps.paymentRail.initiatePayout(input);
    },
  };
  // The status write commits; the very next write (clearing the claim) is lost.
  const realUpdateMany = store.depositRequest.updateMany;
  let failClear = true;
  store.depositRequest.updateMany = async (args) => {
    if (failClear && args.data.escrowOperation === null) {
      failClear = false;
      throw new Error("connection reset while clearing the claim");
    }
    return realUpdateMany(args);
  };
  await assert.rejects(
    () =>
      approveAndReleaseDeposit(
        { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
        { ...deps, paymentRail: countedRail },
      ),
    /clearing the claim/,
  );
  assert.equal(row().status, "RELEASED");
  assert.equal(row().escrowOperation, "release");
  assert.equal(payouts, 1);

  const retry = {
    ...deps,
    paymentRail: countedRail,
    escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow },
  };
  await assert.rejects(
    () => approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, retry),
    is409,
  );
  assert.equal(payouts, 1, "no second payout");
  assert.equal(sentOps("approveMilestone"), 1);
  assert.equal(sentOps("releaseFunds"), 1);
  assert.equal(
    store.audits.filter((a) => a.depositRequestId === depositId && a.eventType === "DEPOSIT_RELEASED").length,
    1,
  );
});

test("fundTxHash is the signed inner hash on the normal path, the same one a recovery stores", async () => {
  const previous = process.env.STELLAR_SPONSOR_SECRET_KEY;
  // Sponsored: the submit returns the fee-bump's own hash, which must not be what is stored.
  process.env.STELLAR_SPONSOR_SECRET_KEY = Keypair.random().secret();
  try {
    const { deps, depositId, tw } = await setupDeposit();
    await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
    const funded = await fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);
    const inner = tw.sent.find((t) => t.operation === "fundEscrow")!;
    assert.equal(inner.sponsored, true);
    assert.equal(funded.escrow.fundTxHash, inner.txHash);
  } finally {
    if (previous === undefined) delete process.env.STELLAR_SPONSOR_SECRET_KEY;
    else process.env.STELLAR_SPONSOR_SECRET_KEY = previous;
  }
});

test("fund commits FUNDED then claim.complete() fails: release succeeds while re-fund stays 409", async () => {
  const { deps, depositId, row, sentOps, store, tw } = await setupDeposit();
  await deployDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps);

  const realUpdateMany = store.depositRequest.updateMany;
  let failClear = true;
  store.depositRequest.updateMany = async (args) => {
    if (failClear && args.data.escrowOperation === null) {
      failClear = false;
      throw new Error("connection lost clearing fund claim");
    }
    return realUpdateMany(args);
  };

  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: depositId, ...GUEST }, deps),
    /clearing fund claim/,
  );
  assert.equal(row().status, "FUNDED");
  assert.equal(row().escrowOperation, "fundEscrow");
  assert.equal(sentOps("fundEscrow"), 1);

  // Re-funding is still rejected (FUNDED != PENDING_FUND).
  await assert.rejects(
    () =>
      fundDepositEscrow(
        { depositRequestId: depositId, ...GUEST },
        { ...deps, escrowOperation: { txStatus: landedOnHorizon(tw.sent) } },
      ),
    is409,
  );
  assert.equal(sentOps("fundEscrow"), 1);

  // A subsequent release takes over the already-committed fund claim and succeeds.
  const released = await approveAndReleaseDeposit(
    { depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" },
    { ...deps, escrowOperation: { txStatus: landedOnHorizon(tw.sent) } },
  );
  assert.equal(row().status, "RELEASED");
  assert.equal(row().escrowOperation, null);
  assert.ok(released.releaseTxHash);
  assert.equal(sentOps("fundEscrow"), 1);
});

test("guest dispute lands startDispute then crashes: mediation resumes without reopening dispute", async () => {
  const { deps, depositId, row, sentOps, tw, store } = await fundedDeposit();
  await store.depositRequest.update({
    where: { id: depositId },
    data: { assignedMediatorId: "med_1", status: "CLAIM_PROPOSED" },
  });
  await store.claimDispute.create({
    data: {
      id: "claim_1",
      depositRequestId: depositId,
      proposedById: "host_1",
      claimedAmount: 75,
      currency: "USDC",
      reason: "[DAMAGE] Scratched table",
      status: "PROPOSED",
    },
  });

  const crashing = {
    ...deps,
    transitionStatus: async () => {
      throw new Error("db lost after startDispute");
    },
  };
  await assert.rejects(
    () =>
      respondToPartialClaim(
        {
          depositRequestId: depositId,
          actorId: "guest_1",
          actorEmail: "guest@renttrust.cr",
          actorRole: "GUEST",
          action: "DISPUTE",
          note: "Already scratched",
        },
        crashing,
      ),
    /db lost after startDispute/,
  );
  assert.equal(row().status, "CLAIM_PROPOSED");
  assert.equal(row().escrowOperation, "dispute");
  assert.equal(sentOps("startDispute"), 1);

  const resolved = await resolveDisputeSplit(
    {
      depositRequestId: depositId,
      mediatorId: "med_1",
      mediatorRole: "ADMIN_MEDIATOR",
      hostAmount: 75,
      guestAmount: 175,
      justification: "Shared responsibility",
    },
    { ...deps, escrowOperation: { txStatus: landedOnHorizon(tw.sent), now: afterStaleWindow } },
  );
  assert.equal(sentOps("startDispute"), 1, "must not re-submit startDispute");
  assert.equal(sentOps("resolveDispute"), 1);
  assert.equal(row().status, "RESOLVED_SPLIT");
  assert.equal(row().escrowOperation, null);
  assert.ok(resolved.releaseTxHash);
});

test("check-in and claim proposal reject with 409 when an escrow operation is in progress", async () => {
  const { depositId, row, store } = await fundedDeposit();
  await store.depositRequest.update({
    where: { id: depositId },
    data: { escrowOperation: "cancel", escrowOperationStartedAt: new Date() },
  });

  await assert.rejects(
    () =>
      recordArrivalCheckIn(
        { depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" },
        { db: store as never },
      ),
    is409,
  );
  assert.equal(row().status, "FUNDED");

  const ev = await store.evidenceFile.create({
    data: {
      depositRequestId: depositId,
      uploaderId: "host_1",
      uploaderRole: "HOST",
      stage: "CHECKOUT_CLAIM",
      storageKey: "deposits/dep/ev.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 100,
      sha256Hash: "a".repeat(64),
      verifiedAt: new Date(),
    },
  });
  await assert.rejects(
    () =>
      proposePartialClaim(
        {
          depositRequestId: depositId,
          actorId: "host_1",
          actorRole: "HOST",
          category: "DAMAGE",
          claimedAmount: 50,
          reason: "Broken chair",
          evidenceFileIds: [ev.id],
        },
        { db: store as never },
      ),
    is409,
  );
  assert.equal(row().status, "FUNDED");
  assert.equal([...store.claims.values()].filter((c) => c.depositRequestId === depositId).length, 0);
});
