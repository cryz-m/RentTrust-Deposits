export type CaseActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";

export interface CaseAccessActor {
  id: string;
  role: CaseActorRole;
  email?: string | null;
}

export interface CaseAccessDeposit {
  hostId: string;
  guestId?: string | null;
  guestEmail: string;
  assignedMediatorId?: string | null;
}

/**
 * Admin mediators only see and act on deposits explicitly assigned to them.
 * Unassigned cases are not globally readable by every mediator.
 */
export function isAdminAssignedToCase(actorId: string | null | undefined, assignedMediatorId: string | null | undefined): boolean {
  return Boolean(actorId) && assignedMediatorId === actorId;
}

export function canActorAccessCase(actor: CaseAccessActor, deposit: CaseAccessDeposit): boolean {
  if (actor.role === "ADMIN_MEDIATOR") return isAdminAssignedToCase(actor.id, deposit.assignedMediatorId);
  if (actor.role === "HOST") return deposit.hostId === actor.id;
  return deposit.guestId === actor.id || Boolean(actor.email && deposit.guestEmail.toLowerCase() === actor.email.toLowerCase());
}
