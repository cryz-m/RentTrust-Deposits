/**
 * Holds are a separate model from DepositStatus on purpose:
 * - a deposit can have concurrent holds of different types;
 * - placing or releasing a hold must not rewrite the lifecycle state;
 * - the existing deposit state machine and UI do not need new statuses.
 *
 * This intentionally deviates from issue #83's proposed first-class
 * `LEGAL_HOLD`/`SANCTIONS_HOLD` statuses. A separate model avoids expanding the
 * lifecycle state machine and makes concurrent holds auditable.
 *
 * Dual control lives on the hold itself: a release request records the first
 * ADMIN_MEDIATOR, and a distinct ADMIN_MEDIATOR must approve it. For SANCTIONS
 * and LEGAL holds the approver must also differ from the admin who placed the
 * hold.
 */
import {
  COMPLIANCE_AUDIT_EVENTS,
  recordComplianceAudit,
  safeAuditReason,
  type ComplianceAuditActorRole,
  type ComplianceAuditStore,
} from "./audit.ts";

export const DEPOSIT_HOLD_TYPES = ["SANCTIONS", "LEGAL", "MANUAL"] as const;
export type DepositHoldType = (typeof DEPOSIT_HOLD_TYPES)[number];

export const DEPOSIT_HOLD_STATUSES = ["ACTIVE", "RELEASED"] as const;
export type DepositHoldStatus = (typeof DEPOSIT_HOLD_STATUSES)[number];

export const DEPOSIT_HOLD_RELEASE_STATUSES = ["NONE", "PENDING", "APPROVED"] as const;
export type DepositHoldReleaseStatus = (typeof DEPOSIT_HOLD_RELEASE_STATUSES)[number];

export type DepositHoldActorRole = ComplianceAuditActorRole;

export interface DepositHoldRecord {
  id: string;
  depositRequestId: string;
  type: DepositHoldType;
  status: DepositHoldStatus;
  reason: string;
  actorId: string | null;
  actorRole: DepositHoldActorRole | null;
  metadata: unknown;
  placedAt: Date;
  releasedAt: Date | null;
  releasedById: string | null;
  releaseReason: string | null;
  releaseStatus: DepositHoldReleaseStatus;
  releaseRequestedById: string | null;
  releaseRequestedByRole: DepositHoldActorRole | null;
  releaseRequestedAt: Date | null;
  releaseRequestReason: string | null;
  releaseApprovedById: string | null;
  releaseApprovedByRole: DepositHoldActorRole | null;
  releaseApprovedAt: Date | null;
  releaseDecisionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DepositHoldCreateData {
  depositRequestId: string;
  type: DepositHoldType;
  status: DepositHoldStatus;
  reason: string;
  actorId: string | null;
  actorRole: DepositHoldActorRole | null;
  metadata: Record<string, unknown> | null;
  placedAt: Date;
  releaseStatus?: DepositHoldReleaseStatus;
}

export interface DepositHoldUpdateData {
  status?: DepositHoldStatus;
  releasedAt?: Date | null;
  releasedById?: string | null;
  releaseReason?: string | null;
  releaseStatus?: DepositHoldReleaseStatus;
  releaseRequestedById?: string | null;
  releaseRequestedByRole?: DepositHoldActorRole | null;
  releaseRequestedAt?: Date | null;
  releaseRequestReason?: string | null;
  releaseApprovedById?: string | null;
  releaseApprovedByRole?: DepositHoldActorRole | null;
  releaseApprovedAt?: Date | null;
  releaseDecisionReason?: string | null;
}

/**
 * Structural subset of the Prisma client used by this service. Keeping the
 * dependency narrow lets tests use an in-memory fake without a database.
 */
export interface DepositHoldStore extends ComplianceAuditStore {
  depositHold: {
    create(args: { data: DepositHoldCreateData }): Promise<DepositHoldRecord>;
    findUnique(args: { where: { id: string } }): Promise<DepositHoldRecord | null>;
    findMany(args: {
      where: { depositRequestId: string; status: DepositHoldStatus };
      orderBy: { placedAt: "asc" | "desc" };
    }): Promise<DepositHoldRecord[]>;
    update(args: {
      where: { id: string };
      data: DepositHoldUpdateData;
    }): Promise<DepositHoldRecord>;
  };
  $transaction?: <T>(fn: (tx: DepositHoldStore) => Promise<T>) => Promise<T>;
}

export interface DepositHoldDeps {
  db?: DepositHoldStore;
  now?: () => Date;
}

export interface PlaceDepositHoldInput {
  depositRequestId: string;
  type: DepositHoldType;
  reason: string;
  actorId?: string | null;
  actorRole?: DepositHoldActorRole | null;
  metadata?: Record<string, unknown> | null;
}

export interface RequestDepositHoldReleaseInput {
  holdId: string;
  actorId: string;
  actorRole: DepositHoldActorRole;
  reason: string;
}

export interface ApproveDepositHoldReleaseInput {
  holdId: string;
  actorId: string;
  actorRole: DepositHoldActorRole;
  reason?: string | null;
}

/**
 * Direct two-actor release. `actorId` is the requester and `approverId` is the
 * second, distinct ADMIN_MEDIATOR who actually completes the release.
 */
export interface ReleaseDepositHoldInput {
  holdId: string;
  actorId: string;
  actorRole: DepositHoldActorRole;
  approverId: string;
  approverRole: DepositHoldActorRole;
  reason: string;
}

export type ReleaseApproverViolation = "SAME_AS_REQUESTER" | "SAME_AS_PLACER";

export class DepositHoldError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DepositHoldError";
    this.status = status;
  }
}

function requiredText(value: string | null | undefined, field: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new DepositHoldError(`${field} is required.`, 400);
  return normalized;
}

function optionalText(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function requireAdmin(actorId: string | null | undefined, actorRole: DepositHoldActorRole | null | undefined): {
  actorId: string;
  actorRole: DepositHoldActorRole;
} {
  const normalizedActorId = requiredText(actorId, "actorId");
  if (actorRole !== "ADMIN_MEDIATOR") {
    throw new DepositHoldError("Only an ADMIN_MEDIATOR can manage compliance holds.", 403);
  }
  return { actorId: normalizedActorId, actorRole };
}

async function resolveDb(deps?: DepositHoldDeps): Promise<DepositHoldStore> {
  if (deps?.db) return deps.db;
  const { prisma } = await import("@/server/db");
  return prisma as unknown as DepositHoldStore;
}

async function runInTransaction<T>(
  db: DepositHoldStore,
  fn: (tx: DepositHoldStore) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === "function") {
    return db.$transaction((tx) => fn(tx));
  }
  return fn(db);
}

async function loadHold(db: DepositHoldStore, holdId: string): Promise<DepositHoldRecord> {
  const hold = await db.depositHold.findUnique({ where: { id: holdId } });
  if (!hold) throw new DepositHoldError("Deposit hold not found.", 404);
  return hold;
}

/**
 * Returns the violated separation-of-duties rule, if any. SANCTIONS and LEGAL
 * holds require an approver who is neither the requester nor the admin who
 * placed the hold.
 */
export function getReleaseApproverViolation(
  hold: Pick<DepositHoldRecord, "type" | "actorId">,
  requestedById: string,
  approverId: string,
): ReleaseApproverViolation | null {
  if (approverId === requestedById) return "SAME_AS_REQUESTER";
  if (hold.type !== "MANUAL" && hold.actorId && approverId === hold.actorId) {
    return "SAME_AS_PLACER";
  }
  return null;
}

async function recordReleaseBlocked(
  tx: DepositHoldStore,
  hold: DepositHoldRecord,
  actorId: string,
  actorRole: DepositHoldActorRole,
  requestedById: string,
  violation: ReleaseApproverViolation,
): Promise<void> {
  await recordComplianceAudit(tx, {
    depositRequestId: hold.depositRequestId,
    actorId,
    actorRole,
    eventType: COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASE_BLOCKED,
    metadata: {
      holdId: hold.id,
      holdType: hold.type,
      reason: "A second distinct ADMIN_MEDIATOR must approve this hold release.",
      violation,
      requestedById,
      holdPlacedById: hold.actorId,
    },
  });
}

interface CompleteReleaseInput {
  requestedById: string;
  requestedByRole: DepositHoldActorRole;
  requestedAt: Date;
  requestReason: string;
  approvedById: string;
  approvedByRole: DepositHoldActorRole;
  decisionReason: string;
}

async function completeRelease(
  tx: DepositHoldStore,
  hold: DepositHoldRecord,
  input: CompleteReleaseInput,
): Promise<DepositHoldRecord> {
  const now = new Date();
  const updated = await tx.depositHold.update({
    where: { id: hold.id },
    data: {
      status: "RELEASED",
      releasedAt: now,
      releasedById: input.approvedById,
      releaseReason: input.decisionReason,
      releaseStatus: "APPROVED",
      releaseRequestedById: input.requestedById,
      releaseRequestedByRole: input.requestedByRole,
      releaseRequestedAt: input.requestedAt,
      releaseRequestReason: input.requestReason,
      releaseApprovedById: input.approvedById,
      releaseApprovedByRole: input.approvedByRole,
      releaseApprovedAt: now,
      releaseDecisionReason: input.decisionReason,
    },
  });

  await recordComplianceAudit(tx, {
    depositRequestId: hold.depositRequestId,
    actorId: input.approvedById,
    actorRole: input.approvedByRole,
    eventType: COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASED,
    metadata: {
      holdId: hold.id,
      holdType: hold.type,
      reason: safeAuditReason(input.decisionReason),
      requestedById: input.requestedById,
      approvedById: input.approvedById,
      holdPlacedById: hold.actorId,
      releaseStatus: "APPROVED",
    },
  });

  return updated;
}

/**
 * Places an explicit hold. A deposit can have more than one active hold; any
 * active hold blocks release until it is released.
 */
export async function placeHold(
  input: PlaceDepositHoldInput,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord> {
  const depositRequestId = requiredText(input.depositRequestId, "depositRequestId");
  if (!DEPOSIT_HOLD_TYPES.includes(input.type)) {
    throw new DepositHoldError(`Unsupported deposit hold type: ${String(input.type)}.`, 400);
  }
  const reason = requiredText(input.reason, "reason");
  const db = await resolveDb(deps);
  const now = deps?.now?.() ?? new Date();
  const actorId = optionalText(input.actorId);

  return runInTransaction(db, async (tx) => {
    const hold = await tx.depositHold.create({
      data: {
        depositRequestId,
        type: input.type,
        status: "ACTIVE",
        reason,
        actorId,
        actorRole: input.actorRole ?? null,
        metadata: input.metadata ?? null,
        placedAt: now,
      },
    });

    await recordComplianceAudit(tx, {
      depositRequestId,
      actorId,
      actorRole: input.actorRole ?? null,
      eventType: COMPLIANCE_AUDIT_EVENTS.HOLD_PLACED,
      metadata: {
        holdId: hold.id,
        holdType: hold.type,
        reason: safeAuditReason(reason),
        holdPlacedById: actorId,
      },
    });

    return hold;
  });
}

/**
 * Records the first half of dual control. The requester cannot approve their
 * own request; SANCTIONS/LEGAL holds additionally cannot be approved by the
 * admin who placed them.
 */
export async function requestHoldRelease(
  input: RequestDepositHoldReleaseInput,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord> {
  const { actorId, actorRole } = requireAdmin(input.actorId, input.actorRole);
  const holdId = requiredText(input.holdId, "holdId");
  const reason = requiredText(input.reason, "reason");
  const db = await resolveDb(deps);
  const now = deps?.now?.() ?? new Date();

  return runInTransaction(db, async (tx) => {
    const hold = await loadHold(tx, holdId);
    if (hold.status === "RELEASED") {
      throw new DepositHoldError("Deposit hold already released.", 409);
    }
    if (hold.releaseStatus === "PENDING") {
      throw new DepositHoldError("A release request is already pending for this hold.", 409);
    }

    const updated = await tx.depositHold.update({
      where: { id: hold.id },
      data: {
        releaseStatus: "PENDING",
        releaseRequestedById: actorId,
        releaseRequestedByRole: actorRole,
        releaseRequestedAt: now,
        releaseRequestReason: reason,
      },
    });

    await recordComplianceAudit(tx, {
      depositRequestId: hold.depositRequestId,
      actorId,
      actorRole,
      eventType: COMPLIANCE_AUDIT_EVENTS.HOLD_RELEASE_REQUESTED,
      metadata: {
        holdId: hold.id,
        holdType: hold.type,
        reason: safeAuditReason(reason),
        requestedById: actorId,
        holdPlacedById: hold.actorId,
      },
    });

    return updated;
  });
}

/**
 * Completes a pending release request. The approver must be a distinct
 * ADMIN_MEDIATOR; SANCTIONS/LEGAL holds also require a distinct placer.
 */
export async function approveHoldRelease(
  input: ApproveDepositHoldReleaseInput,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord> {
  const { actorId, actorRole } = requireAdmin(input.actorId, input.actorRole);
  const holdId = requiredText(input.holdId, "holdId");
  const db = await resolveDb(deps);

  return runInTransaction(db, async (tx) => {
    const hold = await loadHold(tx, holdId);
    if (hold.status === "RELEASED") return hold;
    if (hold.releaseStatus !== "PENDING") {
      throw new DepositHoldError("No pending release request exists for this hold.", 409);
    }

    const requestedById = requiredText(hold.releaseRequestedById, "releaseRequestedById");
    const requestedByRole = hold.releaseRequestedByRole ?? "ADMIN_MEDIATOR";
    const requestedAt = hold.releaseRequestedAt ?? new Date();
    const requestReason = hold.releaseRequestReason ?? "Compliance hold release requested.";

    const violation = getReleaseApproverViolation(hold, requestedById, actorId);
    if (violation) {
      await recordReleaseBlocked(tx, hold, actorId, actorRole, requestedById, violation);
      throw new DepositHoldError(
        "A second distinct ADMIN_MEDIATOR must approve this hold release.",
        409,
      );
    }

    const decisionReason = safeAuditReason(input.reason) ?? requestReason;
    return completeRelease(tx, hold, {
      requestedById,
      requestedByRole,
      requestedAt,
      requestReason,
      approvedById: actorId,
      approvedByRole: actorRole,
      decisionReason,
    });
  });
}

/**
 * Direct two-actor release used by service-level callers and tests. HTTP callers
 * should use `requestHoldRelease` plus `approveHoldRelease` so the two sessions
 * are captured separately.
 */
export async function releaseHold(
  input: ReleaseDepositHoldInput,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord> {
  const requester = requireAdmin(input.actorId, input.actorRole);
  const approver = requireAdmin(input.approverId, input.approverRole);
  const holdId = requiredText(input.holdId, "holdId");
  const reason = requiredText(input.reason, "reason");
  const db = await resolveDb(deps);
  const now = deps?.now?.() ?? new Date();

  return runInTransaction(db, async (tx) => {
    const hold = await loadHold(tx, holdId);
    if (hold.status === "RELEASED") return hold;

    const violation = getReleaseApproverViolation(hold, requester.actorId, approver.actorId);
    if (violation) {
      await recordReleaseBlocked(
        tx,
        hold,
        approver.actorId,
        approver.actorRole,
        requester.actorId,
        violation,
      );
      throw new DepositHoldError(
        "A second distinct ADMIN_MEDIATOR must approve this hold release.",
        409,
      );
    }

    return completeRelease(tx, hold, {
      requestedById: requester.actorId,
      requestedByRole: requester.actorRole,
      requestedAt: now,
      requestReason: reason,
      approvedById: approver.actorId,
      approvedByRole: approver.actorRole,
      decisionReason: reason,
    });
  });
}

export async function listActiveHolds(
  depositRequestId: string,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord[]> {
  const normalizedDepositId = requiredText(depositRequestId, "depositRequestId");
  const db = await resolveDb(deps);

  return db.depositHold.findMany({
    where: { depositRequestId: normalizedDepositId, status: "ACTIVE" },
    orderBy: { placedAt: "desc" },
  });
}

export async function isReleaseBlocked(
  depositRequestId: string,
  deps?: DepositHoldDeps,
): Promise<boolean> {
  const activeHolds = await listActiveHolds(depositRequestId, deps);
  return activeHolds.length > 0;
}
