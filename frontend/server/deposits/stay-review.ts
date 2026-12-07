import { EscrowServiceError } from "./escrow.ts";

export type LongStayReviewDecision = "APPROVE" | "REJECT";

export interface ReviewLongStayInput {
  depositRequestId: string;
  reviewerId: string;
  reviewerRole: "GUEST" | "HOST" | "ADMIN_MEDIATOR";
  decision: LongStayReviewDecision;
  note?: string | null;
}

interface StayReviewDeposit {
  id: string;
  hostId: string;
  status: string;
  checkInAt: Date | string;
  checkoutAt: Date | string;
  stayLengthDays: number;
  stayReviewStatus: string;
  [key: string]: unknown;
}

export interface StayReviewDeps {
  db?: {
    depositRequest: {
      findUnique(args: { where: { id: string } }): Promise<StayReviewDeposit | null>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
    };
    auditEvent?: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
}

export async function reviewLongStayDeposit(input: ReviewLongStayInput, deps?: StayReviewDeps) {
  if (input.reviewerRole !== "ADMIN_MEDIATOR") {
    throw new EscrowServiceError("Mediator role required.", 403);
  }
  if (input.decision !== "APPROVE" && input.decision !== "REJECT") {
    throw new EscrowServiceError("decision must be APPROVE or REJECT.", 400);
  }

  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<StayReviewDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: input.depositRequestId } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (deposit.stayReviewStatus !== "PENDING_REVIEW") {
    throw new EscrowServiceError(
      `Long stay review is not pending (current: ${deposit.stayReviewStatus}).`,
      409,
    );
  }

  const stayReviewStatus = input.decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim() : null;
  const updated = await db.depositRequest.update({
    where: { id: deposit.id },
    data: {
      stayReviewStatus,
      stayReviewedAt: new Date(),
      stayReviewedById: input.reviewerId,
      stayReviewNote: note,
    },
  });
  if (db.auditEvent) {
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id,
        actorId: input.reviewerId,
        actorRole: input.reviewerRole,
        eventType: input.decision === "APPROVE" ? "LONG_STAY_REVIEW_APPROVED" : "LONG_STAY_REVIEW_REJECTED",
        fromStatus: deposit.status,
        toStatus: deposit.status,
        metadata: { stayLengthDays: deposit.stayLengthDays, note },
      },
    });
  }
  return { deposit: updated, stayReviewStatus };
}
