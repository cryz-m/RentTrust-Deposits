import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { runAutoReleaseCron, type AutoReleaseCronDeps } from "../server/cron/auto-release.ts";
import type { ReleaseDepositInput } from "../server/deposits/release.ts";

interface MockDeposit {
  id: string;
  status: DepositStatus;
  reviewDeadlineAt: Date;
  openClaims: Array<"PROPOSED" | "DISPUTED" | "RESOLVED_SPLIT" | "WITHDRAWN">;
}

function createMockDb(rows: MockDeposit[]): NonNullable<AutoReleaseCronDeps["db"]> {
  return {
    depositRequest: {
      findMany: async ({ where, take }) =>
        rows
          .filter(
            (row) =>
              where.status.in.includes(row.status) &&
              row.reviewDeadlineAt <= where.reviewDeadlineAt.lte &&
              !row.openClaims.some((c) => where.claimsDisputes.none.status.in.includes(c as "PROPOSED" | "DISPUTED")),
          )
          .slice(0, take)
          .map((row) => ({ id: row.id })),
    },
    depositHold: {
      findMany: async () => [],
    },
    auditEvent: {
      create: async ({ data }) => data,
    },
  };
}

test("runAutoReleaseCron releases eligible deposits and skips open claims or future deadlines", async () => {
  const now = new Date("2026-12-04T10:00:00Z");
  const releaseCalls: ReleaseDepositInput[] = [];
  const db = createMockDb([
    { id: "dep_eligible", status: "CHECKOUT_REVIEW", reviewDeadlineAt: new Date("2026-12-04T09:50:00Z"), openClaims: [] },
    { id: "dep_open_claim", status: "CHECKOUT_REVIEW", reviewDeadlineAt: new Date("2026-12-04T09:00:00Z"), openClaims: ["PROPOSED"] },
    { id: "dep_future", status: "CHECKED_IN", reviewDeadlineAt: new Date("2026-12-04T11:00:00Z"), openClaims: [] },
  ]);

  const result = await runAutoReleaseCron(
    { now },
    {
      db,
      releaseDeposit: async (input) => {
        releaseCalls.push(input);
        return { ok: true };
      },
    },
  );

  assert.equal(result.processed, 1);
  assert.deepEqual(result.releasedIds, ["dep_eligible"]);
  assert.deepEqual(result.skippedIds, []);
  assert.deepEqual(result.errors, []);
  assert.equal(releaseCalls.length, 1);
  assert.equal(releaseCalls[0].actorId, "SYSTEM_CRON");
  assert.equal(releaseCalls[0].actorRole, "ADMIN_MEDIATOR");
  assert.equal(releaseCalls[0].isAutoRelease, true);
});

test("runAutoReleaseCron prevents duplicate execution under concurrent invocations and isolates errors", async () => {
  const now = new Date("2026-12-04T10:00:00Z");
  let releaseCount = 0;
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => { unblock = resolve; });

  const db = createMockDb([
    { id: "dep_1", status: "FUNDED", reviewDeadlineAt: new Date("2026-12-04T09:00:00Z"), openClaims: [] },
    { id: "dep_2", status: "CHECKED_IN", reviewDeadlineAt: new Date("2026-12-04T09:30:00Z"), openClaims: [] },
  ]);

  const firstRun = runAutoReleaseCron(
    { now },
    {
      db,
      releaseDeposit: async (input) => {
        releaseCount += 1;
        if (input.depositRequestId === "dep_1") {
          await gate;
          throw new Error("Simulated release failure");
        }
        return { ok: true };
      },
    },
  );
  const secondRun = await runAutoReleaseCron({ now }, { db, releaseDeposit: async () => ({ ok: true }) });
  unblock();
  const firstResult = await firstRun;

  assert.equal(secondRun.processed, 0);
  assert.deepEqual(secondRun.releasedIds, []);
  assert.equal(releaseCount, 2);
  assert.deepEqual(firstResult.releasedIds, ["dep_2"]);
  assert.equal(firstResult.errors.length, 1);
  assert.equal(firstResult.errors[0].depositId, "dep_1");
});
