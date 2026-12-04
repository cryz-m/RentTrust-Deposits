import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { trustlessWork, type TrustlessWorkClient } from "../../lib/trustless-work.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { ensureUserEmbeddedWallet, signUserTransactionXdr } from "../wallet/embedded-wallet.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import type { TransitionDepositInput } from "./transitions.ts";

export type ClaimResponseAction = "ACCEPT" | "DISPUTE";
type Party = { id: string; email: string; stellarPublicKey: string | null };
type EscrowData = { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null; [key: string]: unknown };
type ClaimData = { id: string; depositRequestId: string; claimedAmount: unknown; currency: string; reason: string; status: string; createdAt: Date | string };
type DepositData = { id: string; hostId: string; guestId: string | null; guestEmail: string; amount: unknown; status: DepositStatus; host: Party; guest: Party | null; escrowRecord: EscrowData | null; claimsDisputes: ClaimData[] };

export interface RespondToClaimInput {
  depositRequestId: string; actorId: string; actorEmail?: string | null; actorRole: EscrowActorRole;
  action: ClaimResponseAction; note?: string; evidenceFileIds?: string[]; paymentMethod?: PaymentMethod;
}

export interface ClaimResponseDeps {
  db?: {
    depositRequest: { findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } } }): Promise<DepositData | null> };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    evidenceFile: { updateMany(args: { where: { id: { in: string[] }; depositRequestId: string; verifiedAt: { not: null } }; data: { claimDisputeId: string } }): Promise<{ count: number }> };
  };
  trustlessWork?: Pick<TrustlessWorkClient, "resolveDispute" | "startDispute" | "disputeResolverAddress">;
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
}

export const getGuestClaimDeadline = (createdAt: Date | string, hours = 48) => new Date(new Date(createdAt).getTime() + hours * 3_600_000);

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
  if (deposit.status !== "CLAIM_PROPOSED") throw new EscrowServiceError(`Cannot respond to claim in status ${deposit.status}.`, 409);

  const claim = deposit.claimsDisputes[0];
  if (!claim || claim.status !== "PROPOSED") throw new EscrowServiceError("No proposed claim found for this deposit.", 409);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);

  const tw = deps?.trustlessWork ?? trustlessWork;
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const ensureWallet = deps?.ensureWallet ?? ((uid: string, email: string) => ensureUserEmbeddedWallet(uid, email));
  const signXdr = deps?.signXdr ?? ((uid: string, xdr: string) => signUserTransactionXdr(uid, xdr));
  const wrapFeeBump = deps?.wrapFeeBump ?? wrapFeeBumpTransaction;
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const escrow = deposit.escrowRecord;
  const now = new Date();

  if (action === "ACCEPT") {
    if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) throw new EscrowServiceError(`Cannot resolve deposit in status ${deposit.status}.`, 409);
    const resolvedHostAmount = Number(claim.claimedAmount);
    const resolvedGuestAmount = Number((Number(deposit.amount) - resolvedHostAmount).toFixed(6));
    const guestAddress = deposit.guest?.stellarPublicKey ?? escrow.serviceProviderAddress ?? (deposit.guest ? await ensureWallet(deposit.guest.id, deposit.guest.email) : "");
    const hostAddress = deposit.host.stellarPublicKey ?? escrow.approverAddress ?? (await ensureWallet(deposit.host.id, deposit.host.email));
    const resolved = await tw.resolveDispute({ depositId: deposit.id, contractId: escrow.contractId, disputeResolver: escrow.disputeResolverAddress || tw.disputeResolverAddress || escrow.approverAddress, distributions: { [hostAddress]: String(resolvedHostAmount), [guestAddress]: String(resolvedGuestAmount) } });
    const xdr = resolved.signedTransaction ?? resolved.unsignedTransaction;
    const feeBump = xdr ? await wrapFeeBump({ innerXdr: xdr }) : null;
    const releaseTxHash = resolved.txHash ?? feeBump?.txHash ?? null;
    const payout = resolvedGuestAmount > 0 ? await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: resolvedGuestAmount, method: paymentMethod, destinationPublicKey: guestAddress, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail }) : null;
    const updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { releaseTxHash, releasedToHostAmount: resolvedHostAmount, releasedToGuestAmount: resolvedGuestAmount, resolvedAt: now } });
    const updatedClaim = await db.claimDispute.update({ where: { id: claim.id }, data: { status: "RESOLVED_SPLIT", guestRespondedAt: now, resolvedHostAmount, resolvedGuestAmount, resolvedAt: now } });
    const updatedDeposit = await transitionStatus({ depositRequestId: deposit.id, toStatus: "RESOLVED_SPLIT", actorId, actorRole, eventType: "CLAIM_ACCEPTED_SPLIT", metadata: { claimDisputeId: claim.id, contractId: escrow.contractId, releaseTxHash, resolvedHostAmount, resolvedGuestAmount, payoutId: payout?.payoutId ?? null } });
    return { deposit: updatedDeposit, claim: updatedClaim, escrow: updatedEscrow, payout };
  }

  const trimmedNote = note?.trim() ?? "";
  if (!trimmedNote) throw new EscrowServiceError("A written explanation is required to dispute a claim.", 400);
  if (!canTransitionDepositStatus(deposit.status, "DISPUTE_OPEN")) throw new EscrowServiceError(`Cannot open dispute in status ${deposit.status}.`, 409);

  const ids = [...new Set(evidenceFileIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length > 0) await db.evidenceFile.updateMany({ where: { id: { in: ids }, depositRequestId: deposit.id, verifiedAt: { not: null } }, data: { claimDisputeId: claim.id } });
  const guestSigner = deposit.guest?.stellarPublicKey ?? escrow.serviceProviderAddress ?? (deposit.guest ? await ensureWallet(deposit.guest.id, deposit.guest.email) : escrow.approverAddress);
  const disputed = await tw.startDispute({ depositId: deposit.id, contractId: escrow.contractId, signer: guestSigner, evidence: trimmedNote });
  if (disputed.unsignedTransaction) {
    const signed = await signXdr(deposit.guest?.id ?? actorId, disputed.unsignedTransaction);
    await wrapFeeBump({ innerXdr: signed.signedXdr });
  }
  const updatedClaim = await db.claimDispute.update({ where: { id: claim.id }, data: { status: "DISPUTED", guestRespondedAt: now, guestResponseNote: trimmedNote } });
  const updatedDeposit = await transitionStatus({ depositRequestId: deposit.id, toStatus: "DISPUTE_OPEN", actorId, actorRole, eventType: "CLAIM_DISPUTED_BY_GUEST", metadata: { claimDisputeId: claim.id, contractId: escrow.contractId, evidenceFileIds: ids, txHash: disputed.txHash ?? null } });
  return { deposit: updatedDeposit, claim: updatedClaim };
}
