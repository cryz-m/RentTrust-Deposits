import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { EscrowFeeBreakdown } from "../../lib/escrow-fees.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { DepositHoldRecord } from "../compliance/holds.ts";
import {
  assertReleaseAllowed,
  type ReleaseGuardStore,
} from "../compliance/release-guard.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { resolveEscrowTxDeps, type EscrowTxDeps } from "./escrow-tx.ts";
import { escrowOperationStore, withEscrowOperation, type EscrowOperationDeps, type EscrowOperationStore } from "./escrow-operation.ts";
import { releaseEscrowToGuest, type DepositData as ReleasableDeposit } from "./release.ts";
import { classifyStayLength } from "./stay-policy.ts";
import type { TransitionDepositInput } from "./transitions.ts";

type EscrowData = {
  id: string; depositRequestId: string; contractId: string; approverAddress: string;
  serviceProviderAddress: string; releaseSignerAddress: string; releaseTxHash: string | null;
  releasedToGuestAmount: unknown; resolvedAt: Date | null; [key: string]: unknown;
};
type CancelDeposit = ReleasableDeposit;
type ExtendDeposit = {
  id: string; hostId: string; assignedMediatorId?: string | null; status: DepositStatus;
  checkInAt?: Date; checkoutAt: Date; stayReviewStatus?: string | null;
  property: { reviewWindowHours: number };
};

const CANCELLABLE: readonly DepositStatus[] = ["DRAFT", "PENDING_FUND", "FUNDED"];
const EXTENDABLE: readonly DepositStatus[] = ["PENDING_FUND", "FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"];

export interface CancelDepositInput {
  depositRequestId: string; actorId: string; actorRole: EscrowActorRole; reason?: string; paymentMethod?: PaymentMethod;
}
export interface ExtendDepositInput {
  depositRequestId: string; actorId: string; actorRole: EscrowActorRole; newCheckoutAt: Date; reason?: string;
}
export interface LifecycleDeps extends EscrowTxDeps {
  db?: ReleaseGuardStore & {
    depositRequest: {
      findUnique(args: { where: { id: string }; include: Record<string, boolean> }): Promise<unknown>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
      updateMany?: EscrowOperationStore["depositRequest"]["updateMany"];
    };
    escrowRecord?: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
  escrowOperation?: EscrowOperationDeps;
}

export async function cancelDepositBeforeCheckIn(
  { depositRequestId, actorId, actorRole, reason, paymentMethod = "SINPE" }: CancelDepositInput, deps?: LifecycleDeps,
) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<LifecycleDeps["db"]>);
  const deposit = (await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true } })) as CancelDeposit | null;
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  const authorized = actorRole === "ADMIN_MEDIATOR"
    ? isAdminAssignedToCase(actorId, deposit.assignedMediatorId)
    : (actorRole === "HOST" && deposit.hostId === actorId) || (actorRole === "GUEST" && deposit.guestId === actorId);
  if (!authorized) throw new EscrowServiceError("Forbidden.", 403);
  if (!CANCELLABLE.includes(deposit.status) || !canTransitionDepositStatus(deposit.status, "CANCELLED")) {
    throw new EscrowServiceError(`Cannot cancel deposit in status ${deposit.status}.`, 409);
  }

  let escrow = deposit.escrowRecord;
  let releaseTxHash: string | null = null;
  let approveTxHash: string | null = null;
  let payout: unknown = null;
  let fees: EscrowFeeBreakdown | null = null;
  let updatedDeposit: unknown;
  const transitionToCancelled = async () => {
    const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
    return transitionStatus({
      depositRequestId: deposit.id, toStatus: "CANCELLED", actorId, actorRole, eventType: "DEPOSIT_CANCELLED",
      metadata: { reason: reason ?? null, ...(escrow ? { contractId: escrow.contractId, approveTxHash, releaseTxHash } : {}) },
    });
  };

  // The status observed at read time is also the claim guard. If a concurrent fund commits FUNDED
  // after this read, the claim fails with 409 instead of cancelling a deposit whose USDC is already
  // in escrow; when the read was FUNDED, the release happens under the same claim.
  const observedStatus = deposit.status;
  const fundedEscrow = observedStatus === "FUNDED" ? escrow : null;
  // One fund-moving operation per deposit at a time; every cancellable status takes the claim, so a
  // concurrent fund can never interleave between this read and the transition to CANCELLED.
  await withEscrowOperation(
    escrowOperationStore(db.depositRequest),
    { deposit, operation: "cancel", allowedStatuses: [observedStatus] },
    deps?.escrowOperation,
    async (onSigned, onSubmit, landedSteps) => {
      if (fundedEscrow) {
        await assertReleaseAllowed(
          {
            depositRequestId: deposit.id,
            actorId,
            actorRole,
            operation: "cancel",
            reason,
          },
          {
            db,
            listActiveHolds: deps?.listActiveHolds,
            isComplianceKillSwitchEnabled: deps?.isComplianceKillSwitchEnabled,
          },
        );
        const tx = resolveEscrowTxDeps(deps);
        const rail = deps?.paymentRail ?? getPaymentRailProvider();
        const released = await releaseEscrowToGuest({ ...deposit, escrowRecord: fundedEscrow }, { paymentMethod, tx, rail, onSigned, onSubmit, landedSteps });
        approveTxHash = released.approveTxHash;
        releaseTxHash = released.releaseTxHash;
        payout = released.payout;
        fees = released.fees;
        escrow = await db.escrowRecord!.update({ where: { id: fundedEscrow.id }, data: { releaseTxHash, releasedToGuestAmount: fees!.net, feesWithheldAmount: fees!.platformFee + fees!.trustlessWorkFee, resolvedAt: new Date() } });
      }
      // Inside the claim: a second request must see CANCELLED, not FUNDED/PENDING_FUND.
      updatedDeposit = await transitionToCancelled();
    },
  );

  return { deposit: updatedDeposit, escrow, releaseTxHash, payout };
}

export async function extendDepositDates(
  { depositRequestId, actorId, actorRole, newCheckoutAt, reason }: ExtendDepositInput, deps?: LifecycleDeps,
) {
  if (!(newCheckoutAt instanceof Date) || Number.isNaN(newCheckoutAt.getTime()) || newCheckoutAt.getTime() <= Date.now()) {
    throw new EscrowServiceError("newCheckoutAt must be a valid future date.", 400);
  }
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<LifecycleDeps["db"]>);
  const deposit = (await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { property: true } })) as ExtendDeposit | null;
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  const authorized = actorRole === "ADMIN_MEDIATOR"
    ? isAdminAssignedToCase(actorId, deposit.assignedMediatorId)
    : actorRole === "HOST" && deposit.hostId === actorId;
  if (!authorized) throw new EscrowServiceError("Forbidden.", 403);
  if (!EXTENDABLE.includes(deposit.status)) throw new EscrowServiceError(`Cannot extend stay in status ${deposit.status}.`, 409);
  if (newCheckoutAt.getTime() <= deposit.checkoutAt.getTime()) throw new EscrowServiceError("newCheckoutAt must be strictly greater than current checkoutAt.", 400);
  const checkInAt = deposit.checkInAt instanceof Date && !Number.isNaN(deposit.checkInAt.getTime())
    ? deposit.checkInAt
    : new Date(deposit.checkoutAt.getTime() - 86_400_000);
  const stay = classifyStayLength(checkInAt, newCheckoutAt);
  if (stay.blocked) throw new EscrowServiceError(stay.message ?? "Stay length is not allowed.", 422);

  const reviewDeadlineAt = new Date(newCheckoutAt.getTime() + deposit.property.reviewWindowHours * 3600_000);
  const stayReviewStatus = stay.reviewRequired ? "PENDING_REVIEW" : "NOT_REQUIRED";
  const updatedDeposit = await db.depositRequest.update({
    where: { id: deposit.id },
    data: { checkoutAt: newCheckoutAt, reviewDeadlineAt, stayLengthDays: stay.days, stayReviewStatus },
  });
  await db.auditEvent!.create({
    data: {
      depositRequestId: deposit.id, actorId, actorRole, eventType: "STAY_EXTENDED", fromStatus: deposit.status, toStatus: deposit.status,
      metadata: {
        previousCheckoutAt: deposit.checkoutAt.toISOString(), newCheckoutAt: newCheckoutAt.toISOString(),
        newReviewDeadlineAt: reviewDeadlineAt.toISOString(), reason: reason ?? null,
        stayLengthDays: stay.days, stayReviewStatus,
      },
    },
  });
  return { deposit: updatedDeposit, reviewDeadlineAt, stayLengthDays: stay.days, stayReviewStatus };
}
