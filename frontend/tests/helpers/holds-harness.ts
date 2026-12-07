import type {
  DepositHoldActorRole,
  DepositHoldCreateData,
  DepositHoldRecord,
  DepositHoldReleaseStatus,
  DepositHoldStatus,
  DepositHoldStore,
  DepositHoldType,
} from "../../server/compliance/holds.ts";
import type { ComplianceAuditEventData } from "../../server/compliance/audit.ts";

let sequence = 0;

export interface SeedDepositHold {
  id?: string;
  depositRequestId: string;
  type?: DepositHoldType;
  status?: DepositHoldStatus;
  reason?: string;
  actorId?: string | null;
  actorRole?: DepositHoldActorRole | null;
  metadata?: Record<string, unknown> | null;
  placedAt?: Date;
  releaseStatus?: DepositHoldReleaseStatus;
}

export function createInMemoryHoldStore(seed: SeedDepositHold[] = []) {
  const holds = new Map<string, DepositHoldRecord>();
  const audits: ComplianceAuditEventData[] = [];

  const add = (data: DepositHoldCreateData & { id?: string }): DepositHoldRecord => {
    const now = new Date();
    const record: DepositHoldRecord = {
      id: data.id ?? `hold_${++sequence}`,
      depositRequestId: data.depositRequestId,
      type: data.type,
      status: data.status,
      reason: data.reason,
      actorId: data.actorId,
      actorRole: data.actorRole,
      metadata: data.metadata,
      placedAt: data.placedAt,
      releasedAt: null,
      releasedById: null,
      releaseReason: null,
      releaseStatus: data.releaseStatus ?? "NONE",
      releaseRequestedById: null,
      releaseRequestedByRole: null,
      releaseRequestedAt: null,
      releaseRequestReason: null,
      releaseApprovedById: null,
      releaseApprovedByRole: null,
      releaseApprovedAt: null,
      releaseDecisionReason: null,
      createdAt: now,
      updatedAt: now,
    };
    holds.set(record.id, record);
    return { ...record };
  };

  const addSeed = (hold: SeedDepositHold) =>
    add({
      id: hold.id,
      depositRequestId: hold.depositRequestId,
      type: hold.type ?? "MANUAL",
      status: hold.status ?? "ACTIVE",
      reason: hold.reason ?? "Seeded hold",
      actorId: hold.actorId ?? null,
      actorRole: hold.actorRole ?? null,
      metadata: hold.metadata ?? null,
      placedAt: hold.placedAt ?? new Date(),
      releaseStatus: hold.releaseStatus ?? "NONE",
    });

  for (const hold of seed) addSeed(hold);

  const db: DepositHoldStore = {
    depositHold: {
      create: async ({ data }) => add(data),
      findUnique: async ({ where }) => {
        const hold = holds.get(where.id);
        return hold ? { ...hold } : null;
      },
      findMany: async ({ where }) =>
        [...holds.values()]
          .filter(
            (hold) =>
              hold.depositRequestId === where.depositRequestId && hold.status === where.status,
          )
          .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime())
          .map((hold) => ({ ...hold })),
      update: async ({ where, data }) => {
        const existing = holds.get(where.id);
        if (!existing) throw new Error(`Deposit hold not found: ${where.id}`);
        const updated: DepositHoldRecord = { ...existing, ...data, updatedAt: new Date() };
        holds.set(updated.id, updated);
        return { ...updated };
      },
    },
    auditEvent: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
  };

  return { db, holds, audits, addHold: addSeed };
}
