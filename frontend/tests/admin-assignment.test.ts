import assert from "node:assert/strict";
import test from "node:test";
import { assignDepositMediator, type AssignmentDeps } from "../server/deposits/assignment.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";

function createHarness(options: { depositExists?: boolean; targetRole?: string | null } = {}) {
  const audits: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
  const deps: AssignmentDeps = {
    db: {
      user: {
        findUnique: async ({ where }) => (options.targetRole === null ? null : { id: where.id, role: options.targetRole ?? "ADMIN_MEDIATOR" }),
      },
      depositRequest: {
        findUnique: async ({ where }) => (options.depositExists === false ? null : { id: where.id, assignedMediatorId: null }),
        update: async ({ where, data }) => {
          updates.push(data);
          return { id: where.id, assignedMediatorId: String(data.assignedMediatorId), status: "DISPUTE_OPEN" };
        },
      },
      auditEvent: { create: async ({ data }) => audits.push(data) },
    },
  };
  return { audits, updates, deps };
}

test("assignment requires an admin mediator actor and an admin mediator target", async () => {
  const { deps } = createHarness();
  await assert.rejects(
    () => assignDepositMediator({ depositRequestId: "dep_1", mediatorId: "med_1", actorId: "host_1", actorRole: "HOST" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 403,
  );
  await assert.rejects(
    () => assignDepositMediator({ depositRequestId: "dep_1", mediatorId: "med_2", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, createHarness({ targetRole: "HOST" }).deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 400,
  );
  await assert.rejects(
    () => assignDepositMediator({ depositRequestId: "dep_1", mediatorId: "med_2", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, createHarness({ targetRole: null }).deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 404,
  );
  await assert.rejects(
    () => assignDepositMediator({ depositRequestId: "missing", mediatorId: "med_2", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, createHarness({ depositExists: false }).deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 404,
  );
  await assert.rejects(
    () => assignDepositMediator({ depositRequestId: "dep_1", mediatorId: "med_1", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, createHarness().deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 403,
  );
});

test("assignment persists the mediator and writes a PII-free audit event", async () => {
  const { audits, updates, deps } = createHarness();
  const result = await assignDepositMediator({ depositRequestId: "dep_1", mediatorId: "med_2", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, deps);
  assert.deepEqual(result, { id: "dep_1", assignedMediatorId: "med_2", status: "DISPUTE_OPEN" });
  assert.deepEqual(updates, [{ assignedMediatorId: "med_2" }]);

  const audit = audits[0];
  assert.equal(audit.eventType, "ADMIN_CASE_ASSIGNED");
  assert.equal(audit.actorId, "med_1");
  assert.equal((audit.metadata as Record<string, unknown>).assignedMediatorUserId, "med_2");
  const metadata = JSON.stringify(audit.metadata);
  for (const forbidden of ["guest@", "Ana", "document", "reservation"]) assert.equal(metadata.includes(forbidden), false);
});
