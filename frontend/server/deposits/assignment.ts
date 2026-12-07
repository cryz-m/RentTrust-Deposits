import { EscrowServiceError } from "./escrow.ts";

export interface AssignDepositMediatorInput {
  depositRequestId: string;
  mediatorId: string;
  actorId: string;
  actorRole: "GUEST" | "HOST" | "ADMIN_MEDIATOR";
}

export interface AssignmentDeps {
  db?: {
    depositRequest: {
      findUnique(args: { where: { id: string }; select?: Record<string, boolean> }): Promise<{ id: string; assignedMediatorId?: string | null } | null>;
      update(args: { where: { id: string }; data: Record<string, unknown>; select?: Record<string, boolean> }): Promise<{ id: string; assignedMediatorId?: string | null; status?: string }>;
    };
    user: {
      findUnique(args: { where: { id: string }; select?: Record<string, boolean> }): Promise<{ id: string; role: string } | null>;
    };
    auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
}

async function getDb(deps?: AssignmentDeps): Promise<NonNullable<AssignmentDeps["db"]>> {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<AssignmentDeps["db"]>);
}

/**
 * Explicit admin case assignment. A second admin can route a case to a
 * mediator, but an admin can never gain access just by knowing the deposit id.
 */
export async function assignDepositMediator(
  { depositRequestId, mediatorId, actorId, actorRole }: AssignDepositMediatorInput,
  deps?: AssignmentDeps,
) {
  if (actorRole !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Forbidden.", 403);
  const cleanDepositId = depositRequestId.trim();
  const cleanMediatorId = mediatorId.trim();
  if (!cleanDepositId || !cleanMediatorId) throw new EscrowServiceError("Deposit ID and mediator ID are required.", 400);

  const db = await getDb(deps);
  const mediator = await db.user.findUnique({ where: { id: cleanMediatorId }, select: { id: true, role: true } });
  if (!mediator) throw new EscrowServiceError("Mediator not found.", 404);
  if (mediator.role !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Assigned user must be an ADMIN_MEDIATOR.", 400);

  const deposit = await db.depositRequest.findUnique({ where: { id: cleanDepositId }, select: { id: true, assignedMediatorId: true } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (mediator.id === actorId && deposit.assignedMediatorId !== actorId) {
    throw new EscrowServiceError("Admins cannot assign a case to themselves.", 403);
  }

  const updated = await db.depositRequest.update({
    where: { id: deposit.id },
    data: { assignedMediatorId: mediator.id },
    select: { id: true, assignedMediatorId: true, status: true },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: deposit.id,
      actorId,
      actorRole,
      eventType: "ADMIN_CASE_ASSIGNED",
      metadata: { assignedMediatorUserId: mediator.id, selfAssigned: mediator.id === actorId },
    },
  });
  return updated;
}
