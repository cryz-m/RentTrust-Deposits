import assert from "node:assert/strict";
import test from "node:test";
import { reconcileEscrows } from "../server/deposits/escrow-reconciliation.ts";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";

interface Row {
  id: string;
  status: DepositStatus;
  amount: string;
  escrowRecord: { contractId: string; fundedAmount: number | null; expectedAmount: number };
}

const row = (id: string, status: DepositStatus, fundedAmount: number | null = 250): Row => ({
  id,
  status,
  amount: "250.000000",
  escrowRecord: { contractId: `C_${id}`, fundedAmount, expectedAmount: 250 },
});

/** Prisma-like store: keyset pagination on the row order produced by `orderBy updatedAt desc`. */
function createStore(stuckRows: Row[], escrowRows: Row[]) {
  const calls: string[] = [];
  return {
    calls,
    db: {
      depositRequest: {
        findMany: async ({
          where,
          take,
          cursor,
        }: {
          where: Record<string, unknown>;
          take: number;
          cursor?: { id: string };
        }) => {
          const source = "escrowOperation" in where ? stuckRows : escrowRows;
          const start = cursor ? source.findIndex((entry) => entry.id === cursor.id) + 1 : 0;
          const page = source.slice(start, start + take);
          calls.push(...page.map((entry) => entry.id));
          return page as never;
        },
      },
    },
  };
}

const chain = (contractId: string, balance: number | null, flags: { released?: boolean; resolved?: boolean } = {}) => ({
  mode: "live" as const,
  contractId,
  balance,
  flags: { disputed: false, released: Boolean(flags.released), resolved: Boolean(flags.resolved) },
});

test("pagination reads every row and keeps findings in row order despite concurrent lookups", async () => {
  const rows = [
    row("r1", "FUNDED", 250),
    row("r2", "FUNDED", 250),
    row("r3", "CHECKED_IN", 250),
    row("r4", "CHECKOUT_REVIEW", null),
    row("r5", "RELEASED", 3),
    row("r6", "RELEASED", 0),
  ];
  const store = createStore([], rows);
  const balances: Record<string, number | null> = { C_r1: 250, C_r2: 100, C_r3: 250, C_r4: null, C_r5: 3, C_r6: 0 };
  const delays: Record<string, number> = { C_r1: 25, C_r2: 20, C_r3: 15, C_r4: 10, C_r5: 5, C_r6: 0 };
  let inFlight = 0;
  let peak = 0;

  const report = await reconcileEscrows({
    db: store.db,
    limit: 2,
    concurrency: 5,
    trustlessWork: {
      getEscrow: async ({ contractId }) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, delays[contractId]));
        inFlight -= 1;
        return chain(contractId, balances[contractId]);
      },
    },
  });

  assert.equal(report.complete, true);
  assert.equal(report.truncated, false);
  assert.equal(report.nextCursor, null);
  assert.equal(report.examined, 6);
  assert.equal(report.checked, 6);
  assert.deepEqual(
    report.findings.map((finding) => [finding.type, finding.depositRequestId]),
    [
      ["BALANCE_SHORTFALL", "r2"],
      ["BALANCE_UNKNOWN", "r4"],
      ["FUNDS_LEFT_ON_CHAIN", "r5"],
    ],
  );
  assert.equal(peak, 2);
  // Two pages of two plus one page of two: the cursor advanced, never restarted.
  assert.deepEqual(store.calls, ["r1", "r2", "r3", "r4", "r5", "r6"]);
});

test("a row budget stops the run as partial and the continuation resumes without skipping or repeating", async () => {
  const rows = [row("r1", "FUNDED"), row("r2", "FUNDED"), row("r3", "FUNDED")];
  const store = createStore([], rows);
  const first = await reconcileEscrows({
    db: store.db,
    limit: 2,
    maxRows: 2,
    trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
  });
  assert.equal(first.ok, false);
  assert.equal(first.complete, false);
  assert.equal(first.truncated, true);
  assert.equal(first.rowBudgetExceeded, true);
  assert.equal(first.examined, 2);
  assert.deepEqual(first.findings, []);
  assert.equal(typeof first.nextCursor, "string");

  const second = await reconcileEscrows({
    db: store.db,
    limit: 2,
    maxRows: 2,
    cursor: first.nextCursor!,
    trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
  });
  assert.equal(second.ok, true);
  assert.equal(second.complete, true);
  assert.equal(second.truncated, false);
  assert.equal(second.nextCursor, null);
  assert.equal(second.examined, 1);
  assert.deepEqual(second.findings, []);
  assert.deepEqual(store.calls, ["r1", "r2", "r3"]);
});

test("a time budget stops the run as partial with a usable continuation", async () => {
  const rows = [row("r1", "FUNDED"), row("r2", "FUNDED")];
  const store = createStore([], rows);
  let tick = 0;
  const report = await reconcileEscrows({
    db: store.db,
    limit: 50,
    timeBudgetMs: 500,
    clock: () => (tick += 1_000),
    trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
  });
  assert.equal(report.complete, false);
  assert.equal(report.truncated, true);
  assert.equal(report.timeBudgetExceeded, true);
  assert.equal(report.examined, 0);
  assert.equal(typeof report.nextCursor, "string");

  const resumed = await reconcileEscrows({
    db: store.db,
    limit: 50,
    cursor: report.nextCursor!,
    trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
  });
  assert.equal(resumed.complete, true);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.examined, 2);
});

test("chain lookups are bounded by the concurrency limit", async () => {
  const rows = Array.from({ length: 10 }, (_, index) => row(`r${index + 1}`, "FUNDED"));
  const store = createStore([], rows);
  let inFlight = 0;
  let peak = 0;
  const report = await reconcileEscrows({
    db: store.db,
    limit: 50,
    concurrency: 3,
    trustlessWork: {
      getEscrow: async ({ contractId }) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return chain(contractId, 250);
      },
    },
  });
  assert.equal(report.complete, true);
  assert.equal(report.examined, 10);
  assert.equal(peak, 3);
});

test("an invalid continuation token is rejected instead of silently restarting", async () => {
  await assert.rejects(
    () =>
      reconcileEscrows({
        db: createStore([], []).db,
        cursor: "not-a-cursor",
        trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
      }),
    /Invalid escrow reconciliation cursor/,
  );
});

test("stuck operation inspection checks every recorded step hash and distinguishes resumable vs terminal steps", async () => {
  const now = new Date("2026-12-07T12:00:00.000Z");
  const old = new Date(now.getTime() - 60 * 60_000);
  const hApprove = "11".repeat(32);
  const hReleaseLost = "22".repeat(32);
  const hReleaseLanded = "33".repeat(32);

  const stuckRows = [
    {
      id: "dep_resumable",
      status: "FUNDED" as const,
      amount: "250",
      escrowOperation: "release",
      escrowOperationStartedAt: old,
      escrowOperationTxHash: hReleaseLost,
      escrowOperationSteps: JSON.stringify({
        approveMilestone: hApprove,
        releaseFunds: hReleaseLost,
      }),
      escrowRecord: { contractId: "C_1", fundedAmount: 250, expectedAmount: 250 },
    },
    {
      id: "dep_terminal",
      status: "FUNDED" as const,
      amount: "250",
      escrowOperation: "release",
      escrowOperationStartedAt: old,
      escrowOperationTxHash: hReleaseLanded,
      escrowOperationSteps: JSON.stringify({
        approveMilestone: hApprove,
        releaseFunds: hReleaseLanded,
      }),
      escrowRecord: { contractId: "C_2", fundedAmount: 250, expectedAmount: 250 },
    },
  ];

  const report = await reconcileEscrows({
    now: () => now,
    db: createStore(stuckRows as unknown as Row[], []).db,
    txStatus: async (hash) => (hash === hReleaseLost ? "NOT_FOUND" : "SUCCESS"),
    trustlessWork: { getEscrow: async ({ contractId }) => chain(contractId, 250) },
  });

  assert.equal(report.ok, false);
  assert.equal(report.findings.length, 2);
  assert.deepEqual(report.findings[0].stepStatuses, {
    approveMilestone: "SUCCESS",
    releaseFunds: "NOT_FOUND",
  });
  assert.equal(report.findings[0].txStatus, "NOT_FOUND");
  assert.match(String(report.findings[0].detail), /next attempt will resume/i);

  assert.deepEqual(report.findings[1].stepStatuses, {
    approveMilestone: "SUCCESS",
    releaseFunds: "SUCCESS",
  });
  assert.equal(report.findings[1].txStatus, "SUCCESS");
  assert.match(String(report.findings[1].detail), /manual reconciliation required/i);
});

test("reconciliation falls back to expectedAmount when Postgres fundedAmount defaults to 0 and reports lookup failures", async () => {
  const now = new Date("2026-12-07T12:00:00.000Z");
  const old = new Date(now.getTime() - 60 * 60_000);
  const hApprove = "11".repeat(32);
  const hRelease = "22".repeat(32);

  const stuckRows = [
    {
      id: "dep_lookup_fail",
      status: "FUNDED" as const,
      amount: "250",
      escrowOperation: "release",
      escrowOperationStartedAt: old,
      escrowOperationTxHash: hRelease,
      escrowOperationSteps: JSON.stringify({
        approveMilestone: hApprove,
        releaseFunds: hRelease,
      }),
      escrowRecord: { contractId: "C_STUCK", fundedAmount: 0, expectedAmount: 250 },
    },
  ];
  const escrowRows = [
    row("pending_zero", "PENDING_FUND", 0),
    row("open_zero", "FUNDED", 0),
  ];

  const report = await reconcileEscrows({
    now: () => now,
    db: createStore(stuckRows as unknown as Row[], escrowRows).db,
    txStatus: async (hash) => {
      if (hash === hRelease) throw new Error("horizon 503");
      return "SUCCESS";
    },
    trustlessWork: {
      getEscrow: async ({ contractId }) =>
        chain(contractId, contractId === "C_pending_zero" ? 250 : 100),
    },
  });

  assert.equal(report.ok, false);
  assert.equal(report.findings.length, 3);
  assert.equal(report.findings[0].type, "STUCK_OPERATION");
  assert.match(String(report.findings[0].detail), /lookup failed/i);
  assert.equal(report.findings[1].type, "FUNDED_ON_CHAIN_DB_PENDING");
  assert.equal(report.findings[1].expected, 250);
  assert.equal(report.findings[2].type, "BALANCE_SHORTFALL");
  assert.equal(report.findings[2].expected, 250);
});
