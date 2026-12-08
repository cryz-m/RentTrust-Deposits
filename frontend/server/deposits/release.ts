import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { computeEscrowFees } from "../../lib/escrow-fees.ts";
import { computePolicySettlement } from "../../lib/fee-policy.ts";
import { buildFiscalReceiptBreakdown } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { DepositHoldRecord } from "../compliance/holds.ts";
import {
  assertReleaseAllowed,
  type ReleaseGuardStore,
} from "../compliance/release-guard.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { withEscrowOperation, type EscrowOperationDeps, type EscrowOperationStore } from "./escrow-operation.ts";
import { executeEscrowTx, resolveEscrowTxDeps, type EscrowTxDeps, type ResolvedEscrowTxDeps } from "./escrow-tx.ts";
import type { TransitionDepositInput } from "./transitions.ts";

type Party = { id: string; email: string; stellarPublicKey: string | null };
export type EscrowData = {
  id: string; depositRequestId: string; contractId: string; approverAddress: string;
  serviceProviderAddress: string; releaseSignerAddress: string; releaseTxHash: string | null;
  releasedToGuestAmount: unknown; resolvedAt: Date | null; [key: string]: unknown;
};
export type DepositData = {
  id: string; publicSlug: string; currency: string; hostId: string; guestId: string | null; assignedMediatorId?: string | null; guestEmail: string; amount: unknown;
  status: DepositStatus; host: Party; guest: Party | null; escrowRecord: EscrowData | null;
  escrowOperation?: string | null; escrowOperationStartedAt?: Date | null; escrowOperationTxHash?: string | null; escrowOperationSteps?: string | null; escrowOperationToken?: string | null;
};

export interface ReleaseDepositInput {
  depositRequestId: string; actorId?: string; actorRole?: EscrowActorRole;
  reason?: string; isAutoRelease?: boolean; paymentMethod?: PaymentMethod;
}

export interface ReleaseDepositDeps extends EscrowTxDeps {
  db?: ReleaseGuardStore & EscrowOperationStore & {
    depositRequest: { findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true } }): Promise<DepositData | null> };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
  escrowOperation?: EscrowOperationDeps;
}

/** Every status with a RELEASED transition (lib/deposit-state-machine.ts). */
const RELEASABLE_STATUSES: DepositStatus[] = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW", "CLAIM_PROPOSED", "DISPUTE_OPEN"];

/**
 * Host approves the milestone, the platform release signer releases the escrow to the guest.
 * The escrow pays the guest net of all on-chain fees. Under the 50/50 policy the host owes half of those
 * fees, so RentTrust advances that half to the guest off-chain (`guestTopUp`) and records it as a
 * receivable from the host. The payout equals the policy net shown on the fiscal receipt.
 */
export async function releaseEscrowToGuest(
  deposit: DepositData & { escrowRecord: EscrowData },
  opts: {
    paymentMethod: PaymentMethod;
    tx: ResolvedEscrowTxDeps;
    rail: Pick<PaymentRailProvider, "initiatePayout">;
    /** Records each signed hash before submission (escrow-operation.ts). */
    onSigned?: (txHash: string, step: string) => Promise<void>;
    /** Marks the point where the envelope may reach the network (escrow-operation.ts). */
    onSubmit?: () => Promise<void>;
    /** Steps a previous attempt already landed (escrow-operation.ts): never submitted again. */
    landedSteps?: ReadonlyMap<string, string>;
  },
) {
  const { tx, rail } = opts;
  const escrow = deposit.escrowRecord;
  const tw = tx.trustlessWork;
  const approverAddress = await tx.ensureWallet(deposit.host.id, deposit.host.email);
  let approveTxHash = opts.landedSteps?.get("approveMilestone");
  if (!approveTxHash) {
    const approved = await tw.approveMilestone({ depositId: deposit.id, contractId: escrow.contractId, approver: approverAddress, milestoneIndex: 0 });
    approveTxHash = (await executeEscrowTx({ depositId: deposit.id, operation: "approveMilestone", tx: approved, signer: { kind: "user", userId: deposit.host.id }, onSigned: opts.onSigned, onSubmit: opts.onSubmit }, tx)).txHash;
  }

  let releaseTxHash = opts.landedSteps?.get("releaseFunds");
  if (!releaseTxHash) {
    const released = await tw.releaseFunds({ depositId: deposit.id, contractId: escrow.contractId, releaseSigner: tx.platformPublicKey("releaseSigner") });
    releaseTxHash = (await executeEscrowTx({ depositId: deposit.id, operation: "releaseFunds", tx: released, signer: { kind: "platform", role: "releaseSigner" }, onSigned: opts.onSigned, onSubmit: opts.onSubmit }, tx)).txHash;
  }

  const fees = computeEscrowFees(Number(deposit.amount), tw.platformFeePercent);
  const settlement = computePolicySettlement({ depositGross: Number(deposit.amount), retainedGross: 0, platformFeePercent: tw.platformFeePercent, method: opts.paymentMethod });
  const guestTopUp = settlement.hostFeeReceivable;
  const guestPayoutAmount = Math.round((fees.net + guestTopUp) * 1e6) / 1e6;
  const guestPublicKey = escrow.serviceProviderAddress;
  const payout = await rail.initiatePayout({
    depositRequestId: deposit.id, amountUsd: guestPayoutAmount, method: opts.paymentMethod,
    destinationPublicKey: guestPublicKey, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail,
  });
  return { approveTxHash, releaseTxHash, payout, fees, guestTopUp, guestPayoutAmount, hostFeeReceivable: settlement.hostFeeReceivable };
}

export async function approveAndReleaseDeposit(
  { depositRequestId, actorId, actorRole, reason, isAutoRelease = false, paymentMethod = "SINPE" }: ReleaseDepositInput,
  deps?: ReleaseDepositDeps,
) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<ReleaseDepositDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);

  const authorized = isAutoRelease === true
    || (actorRole === "ADMIN_MEDIATOR" && isAdminAssignedToCase(actorId, deposit.assignedMediatorId))
    || (actorRole === "HOST" && actorId === deposit.hostId);
  if (!authorized) throw new EscrowServiceError("Forbidden.", 403);

  await assertReleaseAllowed(
    {
      depositRequestId: deposit.id,
      actorId,
      actorRole,
      operation: isAutoRelease ? "auto-release" : "manual-release",
      reason,
      isAutoRelease,
    },
    {
      db,
      listActiveHolds: deps?.listActiveHolds,
      isComplianceKillSwitchEnabled: deps?.isComplianceKillSwitchEnabled,
    },
  );

  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RELEASED")) {
    throw new EscrowServiceError(`Cannot release deposit in status ${deposit.status}.`, 409);
  }

  const tx = resolveEscrowTxDeps(deps);
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const escrow = deposit.escrowRecord;
  // One release per deposit at a time, across requests and cron instances.
  const { releaseTxHash, payout, fees, guestPayoutAmount, updatedEscrow, updatedDeposit } = await withEscrowOperation(
    db,
    { deposit, operation: "release", allowedStatuses: RELEASABLE_STATUSES },
    deps?.escrowOperation,
    async (onSigned, onSubmit, landedSteps) => {
      const released = await releaseEscrowToGuest({ ...deposit, escrowRecord: escrow }, { paymentMethod, tx, rail, onSigned, onSubmit, landedSteps });
      const { approveTxHash, releaseTxHash, payout, fees, guestTopUp, guestPayoutAmount, hostFeeReceivable } = released;

      const updatedEscrow = await db.escrowRecord.update({
        where: { id: escrow.id },
        data: { releaseTxHash, releasedToGuestAmount: fees.net, feesWithheldAmount: fees.platformFee + fees.trustlessWorkFee, resolvedAt: new Date() },
      });

      const updatedDeposit = await transitionStatus({
        depositRequestId: deposit.id,
        toStatus: "RELEASED",
        actorId: isAutoRelease ? undefined : actorId,
        actorRole: isAutoRelease ? undefined : actorRole,
        eventType: isAutoRelease ? "AUTO_RELEASED_TIMEOUT" : "DEPOSIT_RELEASED",
        metadata: { contractId: escrow.contractId, approveTxHash, releaseTxHash, payoutId: payout.payoutId, reason: reason ?? null, fees, guestTopUp, guestPayoutAmount, hostFeeReceivable },
      });
      return { ...released, updatedEscrow, updatedDeposit };
    },
  );

  const guestTo = deposit.guest?.email ?? deposit.guestEmail;
  if (guestTo) {
    void sendTransactionalNotification({ to: guestTo, template: "DEPOSIT_RELEASED", depositRequestId: deposit.id, data: { amount: String(guestPayoutAmount), depositSlug: deposit.publicSlug, receipt: buildFiscalReceiptBreakdown({ depositAmount: Number(deposit.amount), retainedAmount: 0, currency: deposit.currency, platformFeePercent: fees.platformFeePercent }).summaryText } }).catch(() => {});
  }
  return { deposit: updatedDeposit, escrow: updatedEscrow, releaseTxHash, payout, fees };
}
