import { assertDepositTransition, type DepositStatus } from "@/lib/deposit-state-machine";
import type { Prisma, UserRole } from "@/prisma/generated/client/client";
import { prisma } from "@/server/db";

export interface TransitionDepositInput {
  depositRequestId: string;
  toStatus: DepositStatus;
  actorId?: string;
  actorRole?: UserRole;
  eventType?: string;
  metadata?: Prisma.InputJsonValue;
}

export async function transitionDepositStatus({
  depositRequestId,
  toStatus,
  actorId,
  actorRole,
  eventType = "DEPOSIT_STATUS_CHANGED",
  metadata,
}: TransitionDepositInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.depositRequest.findUnique({
      where: { id: depositRequestId },
      select: { id: true, status: true },
    });

    if (!existing) {
      throw new Error(`DepositRequest not found: ${depositRequestId}`);
    }

    assertDepositTransition(existing.status, toStatus);

    const now = new Date();
    const updated = await tx.depositRequest.update({
      where: { id: depositRequestId },
      data: {
        status: toStatus,
        ...(toStatus === "CHECKED_IN" ? { checkedInAt: now } : {}),
        ...(toStatus === "RELEASED" ? { releasedAt: now } : {}),
        ...(toStatus === "CANCELLED" ? { cancelledAt: now } : {}),
      },
    });

    await tx.auditEvent.create({
      data: {
        depositRequestId: existing.id,
        actorId: actorId ?? null,
        actorRole: actorRole ?? null,
        eventType,
        fromStatus: existing.status,
        toStatus,
        metadata,
      },
    });

    return updated;
  });
}
