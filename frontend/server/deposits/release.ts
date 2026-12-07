import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { computeEscrowFees } from "../../lib/escrow-fees.ts";
import { buildFiscalReceiptBreakdown } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import {
  COMPLIANCE_AUDIT_EVENTS,
  recordComplianceAudit,
  safeAuditReason,
  type ComplianceAuditEventData,
} from "../compliance/audit.ts";
import {
  COMPLIANCE_KILL_SWITCH_MESSAGE,
  isComplianceKillSwitchEnabled,
} from "../compliance/controls.ts";
import {
  listActiveHolds,
  type DepositHoldRecord,
  type DepositHoldStore,
} from "../compliance/holds.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { logStructured } from "../observability/logger.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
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
};

export interface ReleaseDepositInput {
  depositRequestId: string; actorId?: string; actorRole?: EscrowActorRole;
  reason?: string; isAutoRelease?: boolean; paymentMethod?: PaymentMethod;
}

export interface ReleaseDepositDeps extends EscrowTxDeps {
  db?: {
    depositRequest: { findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true } }): Promise<DepositData | null> };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    depositHold: Pick<DepositHoldStore["depositHold"], "findMany">;
    auditEvent: { create(args: { data: ComplianceAuditEventData }): Promise<unknown> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
}

/**
 * Host approves the milestone, the platform release signer releases the escrow to the guest.
 * The guest receives the escrow amount net of on-chain fees; DB and payout use that net amount.
 */
export async function releaseEscrowToGuest(
  deposit: DepositData & { escrowRecord: EscrowData },
  opts: { paymentMethod: PaymentMethod; tx: ResolvedEscrowTxDeps; rail: Pick<PaymentRailProvider, "initiatePayout"> },
) {
  const { tx, rail } = opts;
  const escrow = deposit.escrowRecord;
  const tw = tx.trustlessWork;
  const approverAddress = await tx.ensureWallet(deposit.host.id, deposit.host.email);
  const approved = await tw.approveMilestone({ depositId: deposit.id, contractId: escrow.contractId, approver: approverAddress, milestoneIndex: 0 });
  const { txHash: approveTxHash } = await executeEscrowTx({ depositId: deposit.id, operation: "approveMilestone", tx: approved, signer: { kind: "user", userId: deposit.host.id } }, tx);

  const released = await tw.releaseFunds({ depositId: deposit.id, contractId: escrow.contractId, releaseSigner: tx.platformPublicKey("releaseSigner") });
  const { txHash: releaseTxHash } = await executeEscrowTx({ depositId: deposit.id, operation: "releaseFunds", tx: released, signer: { kind: "platform", role: "releaseSigner" } }, tx);

  const fees = computeEscrowFees(Number(deposit.amount), tw.platformFeePercent);
  const guestPublicKey = escrow.serviceProviderAddress;
  const payout = await rail.initiatePayout({
    depositRequestId: deposit.id, amountUsd: fees.net, method: opts.paymentMethod,
    destinationPublicKey: guestPublicKey, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail,
  });
  return { approveTxHash, releaseTxHash, payout, fees };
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

  const compliancePaused = deps?.isComplianceKillSwitchEnabled ?? (() => isComplianceKillSwitchEnabled());
  if (compliancePaused()) {
    await recordComplianceAudit(db, {
      depositRequestId: deposit.id,
      actorId: isAutoRelease ? null : (actorId ?? null),
      actorRole: isAutoRelease ? null : (actorRole ?? null),
      eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH,
      metadata: {
        reason: COMPLIANCE_KILL_SWITCH_MESSAGE,
        isAutoRelease,
        actorLabel: isAutoRelease ? "SYSTEM_CRON" : null,
      },
    });
    logStructured("warn", "deposit_release_blocked_kill_switch", {
      depositId: deposit.id,
      isAutoRelease,
    });
    throw new EscrowServiceError(COMPLIANCE_KILL_SWITCH_MESSAGE, 423);
  }

  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RELEASED")) {
    throw new EscrowServiceError(`Cannot release deposit in status ${deposit.status}.`, 409);
  }

  const listHolds =
    deps?.listActiveHolds ??
    ((depositRequestId: string) =>
      listActiveHolds(
        depositRequestId,
        deps?.db ? { db: deps.db as unknown as DepositHoldStore } : undefined,
      ));
  const activeHolds = await listHolds(deposit.id);
  if (activeHolds.length > 0) {
    const holdTypes = [...new Set(activeHolds.map((hold) => hold.type))];
    await recordComplianceAudit(db, {
      depositRequestId: deposit.id,
      actorId: isAutoRelease ? null : (actorId ?? null),
      actorRole: isAutoRelease ? null : (actorRole ?? null),
      eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD,
      metadata: {
        reason: safeAuditReason(reason) ?? "Active compliance hold blocks release.",
        holdIds: activeHolds.map((hold) => hold.id),
        holdTypes,
        isAutoRelease,
        actorLabel: isAutoRelease ? "SYSTEM_CRON" : null,
      },
    });
    logStructured("warn", "deposit_release_blocked_by_hold", {
      depositId: deposit.id,
      holdIds: activeHolds.map((hold) => hold.id),
      holdTypes,
    });
    throw new EscrowServiceError(`Release blocked by active ${holdTypes.join(", ")} hold.`, 409);
  }

  const tx = resolveEscrowTxDeps(deps);
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const escrow = deposit.escrowRecord;
  const { approveTxHash, releaseTxHash, payout, fees } = await releaseEscrowToGuest({ ...deposit, escrowRecord: escrow }, { paymentMethod, tx, rail });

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
    metadata: { contractId: escrow.contractId, approveTxHash, releaseTxHash, payoutId: payout.payoutId, reason: reason ?? null, fees },
  });

  const guestTo = deposit.guest?.email ?? deposit.guestEmail;
  if (guestTo) {
    void sendTransactionalNotification({ to: guestTo, template: "DEPOSIT_RELEASED", depositRequestId: deposit.id, data: { amount: String(fees.net), depositSlug: deposit.publicSlug, receipt: buildFiscalReceiptBreakdown({ depositAmount: Number(deposit.amount), retainedAmount: 0, currency: deposit.currency, platformFeePercent: fees.platformFeePercent }).summaryText } }).catch(() => {});
  }
  return { deposit: updatedDeposit, escrow: updatedEscrow, releaseTxHash, payout, fees };
}
