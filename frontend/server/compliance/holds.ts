/**
 * Holds are a separate model from DepositStatus on purpose:
 * - a deposit can have concurrent holds of different types;
 * - placing or releasing a hold must not rewrite the lifecycle state;
 * - the existing deposit state machine and UI do not need new statuses.
 */
export const DEPOSIT_HOLD_TYPES = ["SANCTIONS", "LEGAL", "MANUAL"] as const;
export type DepositHoldType = (typeof DEPOSIT_HOLD_TYPES)[number];

export const DEPOSIT_HOLD_STATUSES = ["ACTIVE", "RELEASED"] as const;
export type DepositHoldStatus = (typeof DEPOSIT_HOLD_STATUSES)[number];

export type DepositHoldActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";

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
}

export interface DepositHoldUpdateData {
  status: DepositHoldStatus;
  releasedAt: Date;
  releasedById: string | null;
  releaseReason: string | null;
}

/**
 * Structural subset of the Prisma client used by this service. Keeping the
 * dependency narrow lets tests use an in-memory fake without a database.
 */
export interface DepositHoldStore {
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
}

export interface DepositHoldDeps {
  db?: DepositHoldStore;
}

export interface PlaceDepositHoldInput {
  depositRequestId: string;
  type: DepositHoldType;
  reason: string;
  actorId?: string | null;
  actorRole?: DepositHoldActorRole | null;
  metadata?: Record<string, unknown> | null;
}

export interface ReleaseDepositHoldInput {
  holdId: string;
  actorId?: string | null;
  reason?: string | null;
}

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

async function resolveDb(deps?: DepositHoldDeps): Promise<DepositHoldStore> {
  if (deps?.db) return deps.db;
  const { prisma } = await import("@/server/db");
  return prisma as unknown as DepositHoldStore;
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
  const now = new Date();

  return db.depositHold.create({
    data: {
      depositRequestId,
      type: input.type,
      status: "ACTIVE",
      reason,
      actorId: optionalText(input.actorId),
      actorRole: input.actorRole ?? null,
      metadata: input.metadata ?? null,
      placedAt: now,
    },
  });
}

/**
 * Releases an active hold. Releasing an already released hold is idempotent.
 */
export async function releaseHold(
  input: ReleaseDepositHoldInput,
  deps?: DepositHoldDeps,
): Promise<DepositHoldRecord> {
  const holdId = requiredText(input.holdId, "holdId");
  const db = await resolveDb(deps);

  const existing = await db.depositHold.findUnique({ where: { id: holdId } });
  if (!existing) throw new DepositHoldError("Deposit hold not found.", 404);
  if (existing.status === "RELEASED") return existing;

  return db.depositHold.update({
    where: { id: holdId },
    data: {
      status: "RELEASED",
      releasedAt: new Date(),
      releasedById: optionalText(input.actorId),
      releaseReason: optionalText(input.reason),
    },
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
