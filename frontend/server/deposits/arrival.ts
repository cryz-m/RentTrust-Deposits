import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";

export const MAX_ARRIVAL_PHOTOS = 3;
export const DEFAULT_ARRIVAL_WINDOW_HOURS = 2;

export interface ArrivalWindowInput {
  checkInAt: Date | string;
  checkedInAt?: Date | string | null;
  arrivalEvidenceEndsAt?: Date | string | null;
  windowHours?: number | null;
  existingCount: number;
}

export interface ArrivalWindowState {
  endsAt: Date;
  remainingMs: number;
  isOpen: boolean;
  maxPhotos: number;
  remainingSlots: number;
  existingCount: number;
}

type ArrivalDepositRow = {
  id: string; hostId: string; guestId: string | null; status: DepositStatus;
  checkInAt: Date; checkedInAt: Date | null; arrivalEvidenceEndsAt: Date | null;
  property?: { arrivalEvidenceWindowHours: number } | null;
};

export interface ArrivalDb {
  depositRequest: {
    findUnique(args: { where: { id: string }; include?: { property: { select: { arrivalEvidenceWindowHours: boolean } } } }): Promise<ArrivalDepositRow | null>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ArrivalDepositRow>;
  };
  auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
}

export function getArrivalWindowState(input: ArrivalWindowInput, now = new Date()): ArrivalWindowState {
  const hours = input.windowHours && input.windowHours > 0 ? input.windowHours : DEFAULT_ARRIVAL_WINDOW_HOURS;
  const base = input.checkedInAt ? new Date(input.checkedInAt) : new Date(input.checkInAt);
  const endsAt = input.arrivalEvidenceEndsAt ? new Date(input.arrivalEvidenceEndsAt) : new Date(base.getTime() + hours * 3_600_000);
  const remainingMs = Math.max(0, endsAt.getTime() - now.getTime());
  const existingCount = Math.max(0, input.existingCount);
  return { endsAt, remainingMs, isOpen: remainingMs > 0, maxPhotos: MAX_ARRIVAL_PHOTOS, remainingSlots: Math.max(0, MAX_ARRIVAL_PHOTOS - existingCount), existingCount };
}

export function validateArrivalEvidenceUpload(state: ArrivalWindowState): void {
  if (!state.isOpen) throw new EscrowServiceError("Arrival evidence window has expired.", 409);
  if (state.existingCount >= state.maxPhotos) throw new EscrowServiceError(`Maximum of ${state.maxPhotos} arrival evidence photos reached.`, 409);
}

export async function recordArrivalCheckIn(
  { depositRequestId, actorId, actorRole }: { depositRequestId: string; actorId: string; actorRole: EscrowActorRole },
  deps?: { db?: ArrivalDb; now?: () => Date },
) {
  const run = async (db: ArrivalDb) => {
    const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { property: { select: { arrivalEvidenceWindowHours: true } } } });
    if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
    if (actorRole === "HOST" && deposit.hostId !== actorId) throw new EscrowServiceError("Forbidden.", 403);
    if (actorRole === "GUEST" && deposit.guestId && deposit.guestId !== actorId) throw new EscrowServiceError("Forbidden.", 403);
    if (deposit.status === "CHECKED_IN") return { deposit, alreadyCheckedIn: true };
    if (deposit.status !== "FUNDED") throw new EscrowServiceError(`Cannot check in deposit in status ${deposit.status}.`, 409);

    const now = deps?.now ? deps.now() : new Date();
    const hours = deposit.property?.arrivalEvidenceWindowHours ?? DEFAULT_ARRIVAL_WINDOW_HOURS;
    const arrivalEvidenceEndsAt = new Date(now.getTime() + (hours > 0 ? hours : DEFAULT_ARRIVAL_WINDOW_HOURS) * 3_600_000);
    const updated = await db.depositRequest.update({ where: { id: deposit.id }, data: { status: "CHECKED_IN", checkedInAt: now, arrivalEvidenceEndsAt } });
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id, actorId, actorRole, eventType: "ARRIVAL_CHECKED_IN",
        fromStatus: "FUNDED", toStatus: "CHECKED_IN",
        metadata: { checkedInAt: now.toISOString(), arrivalEvidenceEndsAt: arrivalEvidenceEndsAt.toISOString() },
      },
    });
    return { deposit: updated, alreadyCheckedIn: false };
  };

  if (deps?.db) return run(deps.db);
  const { prisma } = await import("@/server/db");
  return prisma.$transaction((tx) => run(tx as unknown as ArrivalDb));
}
