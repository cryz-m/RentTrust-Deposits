import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { buildFiscalReceiptBreakdown, resolveClaimCategory, type ClaimCategory } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { DepositHoldRecord } from "../compliance/holds.ts";
import {
  assertReleaseAllowed,
  type ReleaseGuardStore,
} from "../compliance/release-guard.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { escrowOperationStore, withEscrowOperation, type EscrowOperationDeps, type EscrowOperationStore } from "./escrow-operation.ts";
import { resolveEscrowSplit } from "./escrow-split.ts";
import { resolveEscrowTxDeps, type EscrowTxDeps } from "./escrow-tx.ts";
import type { TransitionDepositInput } from "./transitions.ts";

const MEDIATION_STATUSES: DepositStatus[] = ["DISPUTE_OPEN", "CLAIM_PROPOSED", "RESOLVED_SPLIT"];

type Party = { id: string; email: string; name?: string | null; stellarPublicKey: string | null };
type EscrowData = { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null; [key: string]: unknown };
type ClaimData = { id: string; category?: ClaimCategory | string | null; claimedAmount: unknown; reason: string; status: string; guestResponseNote: string | null; resolvedHostAmount?: unknown; resolvedGuestAmount?: unknown; mediatorResolutionNote?: string | null; createdAt: Date | string };
type DepositData = {
  id: string; publicSlug: string; hostId: string; guestId: string | null; assignedMediatorId?: string | null; guestEmail: string; amount: unknown; currency: string; status: DepositStatus;
  property?: { id: string; name: string } | null; host: Party; guest: Party | null; escrowRecord: EscrowData | null;
  escrowOperation?: string | null; escrowOperationStartedAt?: Date | null; escrowOperationTxHash?: string | null; escrowOperationSteps?: string | null; escrowOperationToken?: string | null;
  evidenceFiles?: Array<{ id: string; stage: string; originalFilename: string | null; notes: string | null }>; claimsDisputes: ClaimData[];
};

export interface ResolveDisputeSplitInput {
  depositRequestId: string; mediatorId: string; mediatorRole: EscrowActorRole;
  hostAmount: number; guestAmount: number; justification: string; paymentMethod?: PaymentMethod;
}

export interface MediationDeps extends EscrowTxDeps {
  db?: ReleaseGuardStore & {
    depositRequest: {
      findMany(args: Record<string, unknown>): Promise<DepositData[]>;
      findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } } }): Promise<DepositData | null>;
      updateMany?: EscrowOperationStore["depositRequest"]["updateMany"];
    };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
  escrowOperation?: EscrowOperationDeps;
}

const getDb = async (deps?: MediationDeps) => deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<MediationDeps["db"]>);

export async function listDisputesForMediator(mediatorId: string, deps?: MediationDeps) {
  const db = await getDb(deps);
  return db.depositRequest.findMany({
    where: { status: { in: MEDIATION_STATUSES }, assignedMediatorId: mediatorId },
    include: { property: true, host: true, guest: true, escrowRecord: true, evidenceFiles: { where: { verificationFailedAt: null }, orderBy: { createdAt: "asc" } }, claimsDisputes: { orderBy: { createdAt: "desc" } } },
    orderBy: { updatedAt: "desc" },
  });
}

export async function resolveDisputeSplit(
  { depositRequestId, mediatorId, mediatorRole, hostAmount, guestAmount, justification, paymentMethod = "SINPE" }: ResolveDisputeSplitInput,
  deps?: MediationDeps,
) {
  if (mediatorRole !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Only ADMIN_MEDIATOR can resolve disputes.", 403);
  if (!Number.isFinite(hostAmount) || !Number.isFinite(guestAmount) || hostAmount < 0 || guestAmount < 0) throw new EscrowServiceError("Split amounts must be non-negative numbers.", 400);
  const trimmedJustification = justification.trim();
  if (!trimmedJustification) throw new EscrowServiceError("Justification is required.", 400);

  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true, claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (!isAdminAssignedToCase(mediatorId, deposit.assignedMediatorId)) throw new EscrowServiceError("Forbidden.", 403);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) throw new EscrowServiceError(`Cannot resolve dispute in status ${deposit.status}.`, 409);
  if (Math.abs(hostAmount + guestAmount - Number(deposit.amount)) >= 0.0001) throw new EscrowServiceError("Split amounts must equal the total deposit amount.", 400);

  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before resolving a dispute.", 400);
  await assertReleaseAllowed(
    {
      depositRequestId: deposit.id,
      actorId: mediatorId,
      actorRole: mediatorRole,
      operation: "mediation",
    },
    {
      db,
      listActiveHolds: deps?.listActiveHolds,
      isComplianceKillSwitchEnabled: deps?.isComplianceKillSwitchEnabled,
    },
  );
  const tx = resolveEscrowTxDeps(deps);
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;

  const escrow = deposit.escrowRecord;
  const guest = deposit.guest;
  // One fund-moving operation per deposit at a time; DB writes happen inside the claim.
  const { split, releaseTxHash, hostPayout, guestPayout, updatedEscrow, updatedClaim, updatedDeposit } = await withEscrowOperation(
    escrowOperationStore(db.depositRequest),
    { deposit, operation: "mediation", allowedStatuses: ["CLAIM_PROPOSED", "DISPUTE_OPEN"] },
    deps?.escrowOperation,
    async (onSigned, onSubmit, landedSteps) => {
      // The host proposed the claim; if the guest never disputed it on-chain, the host opens the dispute.
      const split = await resolveEscrowSplit({
        depositId: deposit.id, contractId: escrow.contractId, depositGross: Number(deposit.amount), hostGross: hostAmount,
        host: deposit.host, guest, alreadyDisputed: deposit.status === "DISPUTE_OPEN", opener: deposit.host, onSigned, onSubmit, landedSteps,
      }, tx);
      const releaseTxHash = split.resolveTxHash;

      const hostPayout = split.hostPayoutAmount > 0 ? await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: split.hostPayoutAmount, method: paymentMethod, destinationPublicKey: split.hostAddress, beneficiaryReference: deposit.host.email }) : null;
      const guestPayout = split.guestPayoutAmount > 0 ? await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: split.guestPayoutAmount, method: paymentMethod, destinationPublicKey: split.guestAddress, beneficiaryReference: guest.email }) : null;

      const now = new Date();
      const updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { releaseTxHash, releasedToHostAmount: split.hostNet, releasedToGuestAmount: split.guestNet, feesWithheldAmount: split.feesWithheld, resolvedAt: now } });
      const claim = deposit.claimsDisputes[0] ?? null;
      const updatedClaim = claim ? await db.claimDispute.update({ where: { id: claim.id }, data: { status: "RESOLVED_SPLIT", mediatorId, mediatorResolutionNote: trimmedJustification, resolvedHostAmount: hostAmount, resolvedGuestAmount: guestAmount, resolvedAt: now } }) : null;
      const updatedDeposit = await transitionStatus({
        depositRequestId: deposit.id, toStatus: "RESOLVED_SPLIT", actorId: mediatorId, actorRole: mediatorRole, eventType: "DISPUTE_RESOLVED_SPLIT",
        metadata: {
          claimDisputeId: claim?.id ?? null, contractId: escrow.contractId, disputeTxHash: split.disputeTxHash, releaseTxHash,
          hostAmount, guestAmount, hostNet: split.hostNet, guestNet: split.guestNet, feesWithheld: split.feesWithheld,
          hostTopUp: split.hostTopUp, guestTopUp: split.guestTopUp, hostFeeReceivable: split.hostFeeReceivable, guestFeeReceivable: split.guestFeeReceivable,
          justificationProvided: true, justificationLength: trimmedJustification.length,
          hostPayoutId: hostPayout?.payoutId ?? null, guestPayoutId: guestPayout?.payoutId ?? null,
        },
      });
      return { split, releaseTxHash, hostPayout, guestPayout, updatedEscrow, updatedClaim, updatedDeposit };
    },
  );

  const fiscalReceipt = buildFiscalReceiptBreakdown({ depositAmount: Number(deposit.amount), retainedAmount: hostAmount, currency: deposit.currency, claimCategory: resolveClaimCategory(deposit.claimsDisputes[0] ?? null), platformFeePercent: tx.trustlessWork.platformFeePercent, settledBalance: split.settledBalance, settledNet: { retained: split.hostPayoutAmount, refunded: split.guestPayoutAmount } });
  const receipt = fiscalReceipt.summaryText;
  for (const to of [deposit.host.email, deposit.guest.email].filter(Boolean)) {
    void sendTransactionalNotification({ to, template: "DISPUTE_RESOLVED", depositRequestId: deposit.id, data: { hostAmount, guestAmount, currency: deposit.currency, reason: trimmedJustification, depositSlug: deposit.publicSlug, receipt } }).catch(() => {});
  }
  return { deposit: updatedDeposit, escrow: updatedEscrow, claim: updatedClaim, releaseTxHash, hostPayout, guestPayout, fiscalReceipt };
}
