import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { trustlessWork, type TrustlessWorkClient } from "../../lib/trustless-work.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { ensureUserEmbeddedWallet } from "../wallet/embedded-wallet.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import type { TransitionDepositInput } from "./transitions.ts";

const MEDIATION_STATUSES: DepositStatus[] = ["DISPUTE_OPEN", "CLAIM_PROPOSED", "RESOLVED_SPLIT"];

type Party = { id: string; email: string; name?: string | null; stellarPublicKey: string | null };
type EscrowData = { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null; [key: string]: unknown };
type ClaimData = { id: string; claimedAmount: unknown; reason: string; status: string; guestResponseNote: string | null; resolvedHostAmount?: unknown; resolvedGuestAmount?: unknown; mediatorResolutionNote?: string | null; createdAt: Date | string };
type DepositData = {
  id: string; publicSlug: string; hostId: string; guestId: string | null; guestEmail: string; amount: unknown; currency: string; status: DepositStatus;
  property?: { id: string; name: string } | null; host: Party; guest: Party | null; escrowRecord: EscrowData | null;
  evidenceFiles?: Array<{ id: string; stage: string; originalFilename: string | null; notes: string | null }>; claimsDisputes: ClaimData[];
};

export interface ResolveDisputeSplitInput {
  depositRequestId: string; mediatorId: string; mediatorRole: EscrowActorRole;
  hostAmount: number; guestAmount: number; justification: string; paymentMethod?: PaymentMethod;
}

export interface MediationDeps {
  db?: {
    depositRequest: {
      findMany(args: Record<string, unknown>): Promise<DepositData[]>;
      findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } } }): Promise<DepositData | null>;
    };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
  };
  trustlessWork?: Pick<TrustlessWorkClient, "resolveDispute" | "disputeResolverAddress">;
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
}

const getDb = async (deps?: MediationDeps) => deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<MediationDeps["db"]>);

export async function listDisputesForMediator(deps?: MediationDeps) {
  const db = await getDb(deps);
  return db.depositRequest.findMany({
    where: { status: { in: MEDIATION_STATUSES } },
    include: { property: true, host: true, guest: true, escrowRecord: true, evidenceFiles: { orderBy: { createdAt: "asc" } }, claimsDisputes: { orderBy: { createdAt: "desc" } } },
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
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) throw new EscrowServiceError(`Cannot resolve dispute in status ${deposit.status}.`, 409);
  if (Math.abs(hostAmount + guestAmount - Number(deposit.amount)) >= 0.0001) throw new EscrowServiceError("Split amounts must equal the total deposit amount.", 400);

  const tw = deps?.trustlessWork ?? trustlessWork;
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const ensureWallet = deps?.ensureWallet ?? ((uid: string, email: string) => ensureUserEmbeddedWallet(uid, email));
  const wrapFeeBump = deps?.wrapFeeBump ?? wrapFeeBumpTransaction;
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;

  const escrow = deposit.escrowRecord;
  const hostAddress = deposit.host.stellarPublicKey ?? escrow.approverAddress ?? (await ensureWallet(deposit.host.id, deposit.host.email));
  const guestAddress = deposit.guest?.stellarPublicKey ?? escrow.serviceProviderAddress ?? (deposit.guest ? await ensureWallet(deposit.guest.id, deposit.guest.email) : "");
  const resolved = await tw.resolveDispute({ depositId: deposit.id, contractId: escrow.contractId, disputeResolver: escrow.disputeResolverAddress || tw.disputeResolverAddress || escrow.approverAddress, distributions: { [hostAddress]: String(hostAmount), [guestAddress]: String(guestAmount) } });
  const xdr = resolved.signedTransaction ?? resolved.unsignedTransaction;
  const feeBump = xdr ? await wrapFeeBump({ innerXdr: xdr }) : null;
  const releaseTxHash = resolved.txHash ?? feeBump?.txHash ?? null;

  const hostPayout = hostAmount > 0 ? await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: hostAmount, method: paymentMethod, destinationPublicKey: hostAddress, beneficiaryReference: deposit.host.email }) : null;
  const guestPayout = guestAmount > 0 ? await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: guestAmount, method: paymentMethod, destinationPublicKey: guestAddress, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail }) : null;

  const now = new Date();
  const updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { releaseTxHash, releasedToHostAmount: hostAmount, releasedToGuestAmount: guestAmount, resolvedAt: now } });
  const claim = deposit.claimsDisputes[0] ?? null;
  const updatedClaim = claim ? await db.claimDispute.update({ where: { id: claim.id }, data: { status: "RESOLVED_SPLIT", mediatorId, mediatorResolutionNote: trimmedJustification, resolvedHostAmount: hostAmount, resolvedGuestAmount: guestAmount, resolvedAt: now } }) : null;
  const updatedDeposit = await transitionStatus({
    depositRequestId: deposit.id, toStatus: "RESOLVED_SPLIT", actorId: mediatorId, actorRole: mediatorRole, eventType: "DISPUTE_RESOLVED_SPLIT",
    metadata: { claimDisputeId: claim?.id ?? null, contractId: escrow.contractId, releaseTxHash, hostAmount, guestAmount, justification: trimmedJustification, hostPayoutId: hostPayout?.payoutId ?? null, guestPayoutId: guestPayout?.payoutId ?? null },
  });

  for (const to of [deposit.host.email, deposit.guest?.email ?? deposit.guestEmail].filter(Boolean)) {
    void sendTransactionalNotification({ to, template: "DISPUTE_RESOLVED", depositRequestId: deposit.id, data: { hostAmount, guestAmount, currency: deposit.currency, reason: trimmedJustification, depositSlug: deposit.publicSlug } }).catch(() => {});
  }
  return { deposit: updatedDeposit, escrow: updatedEscrow, claim: updatedClaim, releaseTxHash, hostPayout, guestPayout };
}
