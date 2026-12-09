import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import { CLAIM_CATEGORIES, isClaimCategory, type ClaimCategory } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { getGuestClaimDeadline } from "./claim-response.ts";

export { CLAIM_CATEGORIES, type ClaimCategory };
const CLAIMABLE: readonly DepositStatus[] = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"];

type DepositRow = { id: string; hostId: string; assignedMediatorId?: string | null; guestEmail?: string; publicSlug?: string; amount: unknown; currency: string; status: DepositStatus; escrowOperation?: string | null };
type ClaimRow = { id: string; depositRequestId: string; proposedById: string; category?: ClaimCategory; claimedAmount: unknown; currency: string; reason: string; status: string };

export interface ProposeClaimInput {
  depositRequestId: string; actorId: string; actorRole: EscrowActorRole;
  category?: ClaimCategory; claimedAmount: number; reason: string; evidenceFileIds: string[];
}

export interface ClaimDb {
  depositRequest: {
    findUnique(args: { where: { id: string } }): Promise<DepositRow | null>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<DepositRow>;
    updateMany?(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
  evidenceFile: {
    findMany(args: { where: { id: { in: string[] }; depositRequestId: string; verifiedAt: { not: null } }; select: { id: boolean } }): Promise<Array<{ id: string }>>;
    updateMany(args: { where: { id: { in: string[] }; depositRequestId: string }; data: { claimDisputeId: string } }): Promise<{ count: number }>;
  };
  claimDispute: { create(args: { data: Record<string, unknown> }): Promise<ClaimRow> };
  auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
}

export async function proposePartialClaim(
  { depositRequestId, actorId, actorRole, category, claimedAmount, reason, evidenceFileIds }: ProposeClaimInput,
  deps?: { db?: ClaimDb },
) {
  if (actorRole !== "HOST" && actorRole !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Forbidden.", 403);
  const resolvedCategory: ClaimCategory = category === undefined ? "DAMAGE" : category;
  if (!isClaimCategory(resolvedCategory)) throw new EscrowServiceError("Invalid claim category.", 400);
  const trimmedReason = reason.trim();
  if (!trimmedReason) throw new EscrowServiceError("Claim reason is required.", 400);
  const ids = [...new Set(evidenceFileIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) throw new EscrowServiceError("At least one photo or receipt evidence file is required.", 400);
  if (!Number.isFinite(claimedAmount) || claimedAmount <= 0) throw new EscrowServiceError("Claimed amount must be greater than zero.", 400);

  const run = async (db: ClaimDb) => {
    const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId } });
    if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
    if (actorRole === "HOST" && deposit.hostId !== actorId) throw new EscrowServiceError("Forbidden.", 403);
    if (actorRole === "ADMIN_MEDIATOR" && !isAdminAssignedToCase(actorId, deposit.assignedMediatorId)) {
      throw new EscrowServiceError("Forbidden.", 403);
    }
    if (!CLAIMABLE.includes(deposit.status)) throw new EscrowServiceError(`Cannot propose claim in status ${deposit.status}.`, 409);
    if (deposit.escrowOperation) throw new EscrowServiceError(`Another escrow operation (${deposit.escrowOperation}) is in progress for this deposit.`, 409);

    const depositAmount = Number(deposit.amount);
    if (claimedAmount > depositAmount) throw new EscrowServiceError("Claimed amount cannot exceed deposit amount.", 400);
    const matched = await db.evidenceFile.findMany({ where: { id: { in: ids }, depositRequestId: deposit.id, verifiedAt: { not: null } }, select: { id: true } });
    if (matched.length !== ids.length) throw new EscrowServiceError("One or more evidence files were not found or not verified for this deposit.", 400);

    const guestRefundAmount = Number((depositAmount - claimedAmount).toFixed(6));
    const claim = await db.claimDispute.create({
      data: {
        depositRequestId: deposit.id, proposedById: actorId, category: resolvedCategory, claimedAmount,
        currency: deposit.currency || "USDC", reason: `[${resolvedCategory}] ${trimmedReason}`, status: "PROPOSED",
      },
    });
    await db.evidenceFile.updateMany({ where: { id: { in: ids }, depositRequestId: deposit.id }, data: { claimDisputeId: claim.id } });
    const nextData = { status: "CLAIM_PROPOSED" as DepositStatus, reviewDeadlineAt: getGuestClaimDeadline(new Date()) };
    let updatedDeposit: DepositRow;
    if (db.depositRequest.updateMany) {
      const claimed = await db.depositRequest.updateMany({
        where: { id: deposit.id, status: { in: [deposit.status] }, escrowOperation: null },
        data: nextData,
      });
      if (claimed.count !== 1) {
        throw new EscrowServiceError("Cannot propose claim while an escrow operation is in progress or status changed.", 409);
      }
      updatedDeposit = { ...deposit, ...nextData };
    } else {
      updatedDeposit = await db.depositRequest.update({ where: { id: deposit.id }, data: nextData });
    }
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id, actorId, actorRole, eventType: "CLAIM_PROPOSED",
        fromStatus: deposit.status, toStatus: "CLAIM_PROPOSED",
        metadata: { claimDisputeId: claim.id, category: resolvedCategory, claimedAmount, guestRefundAmount, evidenceFileIds: ids },
      },
    });
    if (deposit.guestEmail) {
      void sendTransactionalNotification({ to: deposit.guestEmail, template: "CLAIM_PROPOSED", depositRequestId: deposit.id, data: { claimedAmount, guestRefundAmount, currency: deposit.currency, reason: trimmedReason, depositSlug: deposit.publicSlug } }).catch(() => {});
    }
    return { claim, deposit: updatedDeposit, breakdown: { depositAmount, claimedAmount, guestRefundAmount } };
  };

  if (deps?.db) return run(deps.db);
  const { prisma } = await import("@/server/db");
  return prisma.$transaction((tx) => run(tx as unknown as ClaimDb));
}
