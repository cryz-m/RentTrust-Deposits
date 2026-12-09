import { createHash } from "node:crypto";
import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { buildFiscalReceiptBreakdown, resolveClaimCategory, type ClaimCategory, type FiscalReceiptBreakdown } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { DepositHoldRecord } from "../compliance/holds.ts";
import {
  assertReleaseAllowed,
  type ReleaseGuardStore,
} from "../compliance/release-guard.ts";
import { resolveNotificationLocale, sendTransactionalNotification } from "../notifications/service.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { escrowOperationStore, withEscrowOperation, type EscrowOperationDeps, type EscrowOperationStore } from "./escrow-operation.ts";
import { resolveEscrowSplit } from "./escrow-split.ts";
import { executeEscrowTx, resolveEscrowTxDeps, type EscrowTxDeps, type ResolvedEscrowTxDeps } from "./escrow-tx.ts";
import type { TransitionDepositInput } from "./transitions.ts";

export type ClaimResponseAction = "ACCEPT" | "DISPUTE";
type Party = { id: string; email: string; stellarPublicKey: string | null; /** Preferred language, when the user record carries one; defaults to Spanish. */ locale?: string | null };
type EscrowData = { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null; [key: string]: unknown };
type ClaimData = { id: string; depositRequestId: string; category?: ClaimCategory | string | null; claimedAmount: unknown; currency: string; reason: string; status: string; createdAt: Date | string };
type DepositData = { id: string; publicSlug: string; currency: string; hostId: string; guestId: string | null; assignedMediatorId?: string | null; guestEmail: string; amount: unknown; status: DepositStatus; escrowOperation?: string | null; escrowOperationStartedAt?: Date | null; escrowOperationTxHash?: string | null; escrowOperationSteps?: string | null; escrowOperationToken?: string | null; host: Party; guest: Party | null; escrowRecord: EscrowData | null; claimsDisputes: ClaimData[] };

export interface RespondToClaimInput {
  depositRequestId: string; actorId: string; actorEmail?: string | null; actorRole: EscrowActorRole;
  action: ClaimResponseAction; note?: string; evidenceFileIds?: string[]; paymentMethod?: PaymentMethod;
}

export interface ClaimResponseDeps extends EscrowTxDeps {
  db?: ReleaseGuardStore & {
    depositRequest: {
      findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } } }): Promise<DepositData | null>;
      updateMany?: EscrowOperationStore["depositRequest"]["updateMany"];
    };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    evidenceFile: { updateMany(args: { where: { id: { in: string[] }; depositRequestId: string; verifiedAt: { not: null } }; data: { claimDisputeId: string } }): Promise<{ count: number }> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  notify?: typeof sendTransactionalNotification;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
  escrowOperation?: EscrowOperationDeps;
}

/** The guest has this long to accept or dispute a claim before it escalates to mediation. */
export const GUEST_CLAIM_RESPONSE_HOURS = 48;
export const getGuestClaimDeadline = (createdAt: Date | string, hours = GUEST_CLAIM_RESPONSE_HOURS) => new Date(new Date(createdAt).getTime() + hours * 3_600_000);

export const CLAIM_RECEIPT_AUDIT_EVENTS = {
  /** Written right after the on-chain resolve, before any payout/DB/email side effect. */
  RECEIPT_PENDING: "CLAIM_RECEIPT_PENDING",
  /** Guest receipt email outcome, the durable record for manual retry. */
  NOTIFICATION: "CLAIM_RECEIPT_NOTIFICATION",
  /** Host acceptance email outcome. */
  HOST_NOTIFICATION: "CLAIM_ACCEPTED_HOST_NOTIFICATION",
} as const;

export type ClaimReceiptNotificationOutcome = "SENT" | "SIMULATED" | "FAILED";

type NotificationResultLike = {
  ok?: boolean;
  status?: string;
  mode?: string;
  providerMessageId?: string | null;
  error?: string;
};

function classifyReceiptNotification(result: NotificationResultLike | null | undefined): ClaimReceiptNotificationOutcome {
  if (!result || result.ok === false || result.status === "FAILED" || result.error) return "FAILED";
  return result.mode === "simulated" ? "SIMULATED" : "SENT";
}

/**
 * Names-only projection of the fiscal document for the audit trail. It keeps the
 * inputs needed to rebuild `summaryText` (amounts, settled basis, currency, notice
 * id/text) plus a hash of the exact text, without storing recipient PII.
 */
function buildReceiptAuditMetadata(receipt: FiscalReceiptBreakdown, platformFeePercent: number) {
  return {
    depositAmount: receipt.depositAmount,
    settledBalance: receipt.settledBalance,
    retainedAmount: receipt.retainedAmount,
    refundedAmount: receipt.refundedAmount,
    currency: receipt.currency,
    claimCategory: receipt.claimCategory,
    platformFeePercent,
    platformFee: receipt.platformFee,
    networkFee: receipt.networkFee,
    retainedNetAmount: receipt.retainedNetAmount,
    refundedNetAmount: receipt.refundedNetAmount,
    invoiceNotice: receipt.invoiceNotice,
    invoiceNoticeId: receipt.invoiceNoticeId,
    summaryHash: createHash("sha256").update(receipt.summaryText, "utf8").digest("hex"),
  };
}

export async function respondToPartialClaim(
  { depositRequestId, actorId, actorEmail, actorRole, action, note, evidenceFileIds = [], paymentMethod = "SINPE" }: RespondToClaimInput,
  deps?: ClaimResponseDeps,
) {
  if (actorRole !== "GUEST" && actorRole !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Forbidden.", 403);
  if (action !== "ACCEPT" && action !== "DISPUTE") throw new EscrowServiceError("Invalid claim response action.", 400);

  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<ClaimResponseDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true, claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (actorRole === "GUEST" && deposit.guestId !== actorId && (!actorEmail || deposit.guestEmail.toLowerCase() !== actorEmail.trim().toLowerCase())) throw new EscrowServiceError("Forbidden.", 403);
  if (actorRole === "ADMIN_MEDIATOR" && !isAdminAssignedToCase(actorId, deposit.assignedMediatorId)) throw new EscrowServiceError("Forbidden.", 403);
  if (deposit.status !== "CLAIM_PROPOSED") throw new EscrowServiceError(`Cannot respond to claim in status ${deposit.status}.`, 409);

  const claim = deposit.claimsDisputes[0];
  if (!claim || claim.status !== "PROPOSED") throw new EscrowServiceError("No proposed claim found for this deposit.", 409);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked to respond to a claim.", 400);

  const notify = deps?.notify ?? sendTransactionalNotification;
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const escrow = deposit.escrowRecord;
  const guest = deposit.guest;
  const now = new Date();
  const notifyHost = (template: "CLAIM_ACCEPTED_BY_GUEST" | "CLAIM_DISPUTED_BY_GUEST", data: Record<string, string | number | undefined>) =>
    void notify({ to: deposit.host.email, template, depositRequestId: deposit.id, data: { depositSlug: deposit.publicSlug, currency: deposit.currency, ...data } }).catch(() => {});

  if (action === "ACCEPT") {
    if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) throw new EscrowServiceError(`Cannot resolve deposit in status ${deposit.status}.`, 409);
    await assertReleaseAllowed(
      {
        depositRequestId: deposit.id,
        actorId,
        actorRole,
        operation: "claim-accept",
      },
      {
        db,
        listActiveHolds: deps?.listActiveHolds,
        isComplianceKillSwitchEnabled: deps?.isComplianceKillSwitchEnabled,
      },
    );
    const tx = resolveEscrowTxDeps(deps);
    const rail = deps?.paymentRail ?? getPaymentRailProvider();
    const depositGross = Number(deposit.amount);
    const resolvedHostAmount = Number(claim.claimedAmount);
    const resolvedGuestAmount = Number((depositGross - resolvedHostAmount).toFixed(6));
    // One fund-moving operation per deposit at a time; fiscal receipt prep, payout,
    // and DB writes happen inside the claim while email delivery happens after release.
    const {
      split,
      hostNotification,
      guestNotification,
      payout,
      updatedEscrow,
      updatedClaim,
      updatedDeposit,
      receipt: fiscalReceipt,
    } = await withEscrowOperation(
      escrowOperationStore(db.depositRequest),
      { deposit, operation: "claimAccept", allowedStatuses: ["CLAIM_PROPOSED"] },
      deps?.escrowOperation,
      async (onSigned, onSubmit, landedSteps) => {
        const split = await resolveEscrowSplit({
          depositId: deposit.id, contractId: escrow.contractId, depositGross, hostGross: resolvedHostAmount,
          host: deposit.host, guest, alreadyDisputed: false, opener: guest, onSigned, onSubmit, landedSteps,
        }, tx);
        // Build the fiscal document and every outbound payload from the settled figures before
        // any payout, DB write or email side effect. Fees and nets share the settled basis.
        const receipt = buildFiscalReceiptBreakdown({
          depositAmount: depositGross, retainedAmount: resolvedHostAmount, currency: deposit.currency,
          claimCategory: resolveClaimCategory(claim),
          platformFeePercent: tx.trustlessWork.platformFeePercent,
          settledBalance: split.settledBalance,
          settledNet: { retained: split.hostPayoutAmount, refunded: split.guestPayoutAmount },
        });
        const receiptMetadata = buildReceiptAuditMetadata(receipt, tx.trustlessWork.platformFeePercent);
        const settlementMetadata = {
          claimDisputeId: claim.id, contractId: escrow.contractId, disputeTxHash: split.disputeTxHash,
          releaseTxHash: split.resolveTxHash, resolvedHostAmount, resolvedGuestAmount, hostNet: split.hostNet,
          guestNet: split.guestNet, feesWithheld: split.feesWithheld, settledBalance: split.settledBalance,
          hostTopUp: split.hostTopUp, guestTopUp: split.guestTopUp,
          hostFeeReceivable: split.hostFeeReceivable, guestFeeReceivable: split.guestFeeReceivable,
        };
        const hostNotification = {
          to: deposit.host.email, template: "CLAIM_ACCEPTED_BY_GUEST" as const, depositRequestId: deposit.id, locale: resolveNotificationLocale(deposit.host.locale),
          data: { depositSlug: deposit.publicSlug, currency: deposit.currency, claimedAmount: resolvedHostAmount, hostAmount: split.hostPayoutAmount, guestAmount: split.guestPayoutAmount, receipt: receipt.summaryText },
        };
        const guestTo = guest.email || deposit.guestEmail;
        const guestNotification = guestTo
          ? {
              to: guestTo, template: "CLAIM_ACCEPTED_RECEIPT" as const, depositRequestId: deposit.id, locale: resolveNotificationLocale(guest.locale),
              data: { depositSlug: deposit.publicSlug, currency: deposit.currency, claimedAmount: resolvedHostAmount, amount: split.guestPayoutAmount, hostAmount: split.hostPayoutAmount, guestAmount: split.guestPayoutAmount, receipt: receipt.summaryText },
            }
          : null;
        const payoutInput = split.guestPayoutAmount > 0
          ? { depositRequestId: deposit.id, amountUsd: split.guestPayoutAmount, method: paymentMethod, destinationPublicKey: split.guestAddress, beneficiaryReference: guestTo || guest.id }
          : null;
        // Durable receipt-pending record: if a later write fails after the on-chain resolve,
        // the settled figures and fiscal inputs survive for manual recovery.
        try {
          await db.auditEvent.create({
            data: {
              depositRequestId: deposit.id, actorId, actorRole, eventType: CLAIM_RECEIPT_AUDIT_EVENTS.RECEIPT_PENDING,
              metadata: { ...settlementMetadata, receipt: receiptMetadata },
            },
          });
        } catch (error) {
          // The on-chain resolve already happened: payout and DB writes must still run. The
          // settled figures are also persisted by the transition audit below.
          console.error(JSON.stringify({ event: "CLAIM_RECEIPT_PENDING_AUDIT_FAILED", depositRequestId: deposit.id, contractId: escrow.contractId, releaseTxHash: split.resolveTxHash, error: error instanceof Error ? error.message : String(error) }));
        }
        const payout = payoutInput ? await rail.initiatePayout(payoutInput) : null;
        // Transition before the escrow/claim writes: its audit row is the durable receipt, so a
        // later failure cannot erase the fiscal record of an already-settled on-chain split.
        const updatedDeposit = await transitionStatus({
          depositRequestId: deposit.id, toStatus: "RESOLVED_SPLIT", actorId, actorRole, eventType: "CLAIM_ACCEPTED_SPLIT",
          metadata: { ...settlementMetadata, payoutId: payout?.payoutId ?? null, receipt: receiptMetadata },
        });
        const updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { releaseTxHash: split.resolveTxHash, releasedToHostAmount: split.hostNet, releasedToGuestAmount: split.guestNet, feesWithheldAmount: split.feesWithheld, resolvedAt: now } });
        const updatedClaim = await db.claimDispute.update({ where: { id: claim.id }, data: { status: "RESOLVED_SPLIT", guestRespondedAt: now, resolvedHostAmount, resolvedGuestAmount, resolvedAt: now } });
        return { split, hostNotification, guestNotification, payout, updatedEscrow, updatedClaim, updatedDeposit, receipt };
      },
    );
    const recordOutcome = async (eventType: string, template: string, result: NotificationResultLike | null) => {
      try {
        await db.auditEvent.create({
          data: {
            depositRequestId: deposit.id, actorId, actorRole, eventType,
            metadata: {
              claimDisputeId: claim.id,
              template,
              outcome: classifyReceiptNotification(result),
              mode: result?.mode ?? null,
              providerMessageId: result?.providerMessageId ?? null,
              releaseTxHash: split.resolveTxHash,
              ...(result?.error ? { error: result.error.slice(0, 500) } : {}),
            },
          },
        });
      } catch {
        // The claim is already settled; a failed outcome audit must not turn ACCEPT into an
        // error the guest would retry.
      }
    };
    const deliver = async (input: typeof hostNotification | NonNullable<typeof guestNotification>): Promise<NotificationResultLike> => {
      try {
        return await notify(input);
      } catch (error) {
        return { ok: false, status: "FAILED", error: error instanceof Error ? error.message : String(error) };
      }
    };
    // The host email stays fire-and-forget so it cannot delay the response, but its outcome
    // is audited the same way as the guest receipt.
    void deliver(hostNotification).then((result) => recordOutcome(CLAIM_RECEIPT_AUDIT_EVENTS.HOST_NOTIFICATION, "CLAIM_ACCEPTED_BY_GUEST", result));
    if (guestNotification) {
      await recordOutcome(CLAIM_RECEIPT_AUDIT_EVENTS.NOTIFICATION, "CLAIM_ACCEPTED_RECEIPT", await deliver(guestNotification));
    }
    return { deposit: updatedDeposit, claim: updatedClaim, escrow: updatedEscrow, payout, fiscalReceipt };
  }

  const trimmedNote = note?.trim() ?? "";
  if (!trimmedNote) throw new EscrowServiceError("A written explanation is required to dispute a claim.", 400);
  if (!canTransitionDepositStatus(deposit.status, "DISPUTE_OPEN")) throw new EscrowServiceError(`Cannot open dispute in status ${deposit.status}.`, 409);

  const ids = [...new Set(evidenceFileIds.map((id) => id.trim()).filter(Boolean))];
  const tx = resolveEscrowTxDeps(deps);
  // One claim for every dispute opener: a guest response and the escalation cron cannot both submit
  // `startDispute`, and a retry after a crash consults Horizon via the recorded hash instead.
  const { updatedClaim, updatedDeposit } = await withEscrowOperation(
    escrowOperationStore(db.depositRequest),
    { deposit, operation: "dispute", allowedStatuses: ["CLAIM_PROPOSED"] },
    deps?.escrowOperation,
    async (onSigned, onSubmit) => {
      if (ids.length > 0) await db.evidenceFile.updateMany({ where: { id: { in: ids }, depositRequestId: deposit.id, verifiedAt: { not: null } }, data: { claimDisputeId: claim.id } });
      const disputeTxHash = await openEscrowDispute({ depositId: deposit.id, contractId: escrow.contractId, opener: guest }, tx, onSigned, onSubmit);
      const updatedClaim = await db.claimDispute.update({ where: { id: claim.id }, data: { status: "DISPUTED", guestRespondedAt: now, guestResponseNote: trimmedNote } });
      const updatedDeposit = await transitionStatus({ depositRequestId: deposit.id, toStatus: "DISPUTE_OPEN", actorId, actorRole, eventType: "CLAIM_DISPUTED_BY_GUEST", metadata: { claimDisputeId: claim.id, contractId: escrow.contractId, evidenceFileIds: ids, txHash: disputeTxHash } });
      return { updatedClaim, updatedDeposit };
    },
  );
  notifyHost("CLAIM_DISPUTED_BY_GUEST", { claimedAmount: Number(claim.claimedAmount), reason: trimmedNote });
  return { deposit: updatedDeposit, claim: updatedClaim };
}

async function openEscrowDispute(
  input: { depositId: string; contractId: string; opener: Party },
  tx: ResolvedEscrowTxDeps,
  onSigned?: (txHash: string) => Promise<void>,
  onSubmit?: () => Promise<void>,
): Promise<string> {
  const signer = await tx.ensureWallet(input.opener.id, input.opener.email);
  const unsigned = await tx.trustlessWork.startDispute({ depositId: input.depositId, contractId: input.contractId, signer });
  return (await executeEscrowTx({ depositId: input.depositId, operation: "startDispute", tx: unsigned, signer: { kind: "user", userId: input.opener.id }, onSigned, onSubmit }, tx)).txHash;
}

export interface EscalateClaimsDeps extends EscrowTxDeps {
  db?: {
    depositRequest: {
      findMany(args: { where: { status: "CLAIM_PROPOSED"; reviewDeadlineAt: { lte: Date } }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } }; take: number }): Promise<DepositData[]>;
      updateMany?: EscrowOperationStore["depositRequest"]["updateMany"];
    };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
  };
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  notify?: typeof sendTransactionalNotification;
  escrowOperation?: EscrowOperationDeps;
}

/**
 * Claims the guest did not answer within the deadline go to mediation: the host (claimant) opens the
 * on-chain dispute and the deposit moves to DISPUTE_OPEN, where the mediator panel lists it.
 */
export async function escalateExpiredClaims({ now = new Date(), limit = 50 }: { now?: Date; limit?: number } = {}, deps?: EscalateClaimsDeps) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<EscalateClaimsDeps["db"]>);
  const tx = resolveEscrowTxDeps(deps);
  const notify = deps?.notify ?? sendTransactionalNotification;
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const expired = await db.depositRequest.findMany({
    where: { status: "CLAIM_PROPOSED", reviewDeadlineAt: { lte: now } },
    include: { host: true, guest: true, escrowRecord: true, claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1 } },
    take: limit,
  });
  const escalatedIds: string[] = [];
  const errors: Array<{ depositId: string; message: string }> = [];
  for (const deposit of expired) {
    const claim = deposit.claimsDisputes[0];
    if (!claim || claim.status !== "PROPOSED" || !deposit.escrowRecord) continue;
    try {
      // The escalation cron races with a guest response; both take the same `dispute` claim, so a
      // lost race becomes a recorded error (409) instead of a second `startDispute`.
      await withEscrowOperation(
        escrowOperationStore(db.depositRequest),
        { deposit, operation: "dispute", allowedStatuses: ["CLAIM_PROPOSED"] },
        deps?.escrowOperation,
        async (onSigned, onSubmit) => {
          const txHash = await openEscrowDispute({ depositId: deposit.id, contractId: deposit.escrowRecord!.contractId, opener: deposit.host }, tx, onSigned, onSubmit);
          await db.claimDispute.update({ where: { id: claim.id }, data: { status: "DISPUTED" } });
          await transitionStatus({ depositRequestId: deposit.id, toStatus: "DISPUTE_OPEN", eventType: "CLAIM_ESCALATED_NO_RESPONSE", metadata: { claimDisputeId: claim.id, contractId: deposit.escrowRecord!.contractId, txHash } });
        },
      );
      for (const to of [deposit.host.email, deposit.guest?.email ?? deposit.guestEmail]) {
        void notify({ to, template: "CLAIM_ESCALATED", depositRequestId: deposit.id, data: { depositSlug: deposit.publicSlug, claimedAmount: Number(claim.claimedAmount), currency: deposit.currency } }).catch(() => {});
      }
      escalatedIds.push(deposit.id);
    } catch (error) {
      errors.push({ depositId: deposit.id, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { escalatedIds, errors };
}
