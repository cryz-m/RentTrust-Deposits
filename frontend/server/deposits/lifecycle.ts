import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { trustlessWork, type TrustlessWorkClient } from "../../lib/trustless-work.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { ensureUserEmbeddedWallet, signUserTransactionXdr } from "../wallet/embedded-wallet.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import type { TransitionDepositInput } from "./transitions.ts";

type Party = { id: string; email: string; stellarPublicKey: string | null };
type EscrowData = {
  id: string; depositRequestId: string; contractId: string; approverAddress: string;
  serviceProviderAddress: string; releaseSignerAddress: string; releaseTxHash: string | null;
  releasedToGuestAmount: unknown; resolvedAt: Date | null; [key: string]: unknown;
};
type CancelDeposit = {
  id: string; hostId: string; guestId: string | null; guestEmail: string; amount: unknown;
  status: DepositStatus; host: Party; guest: Party | null; escrowRecord: EscrowData | null;
};
type ExtendDeposit = {
  id: string; hostId: string; status: DepositStatus; checkoutAt: Date;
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
export interface LifecycleDeps {
  db?: {
    depositRequest: {
      findUnique(args: { where: { id: string }; include: Record<string, boolean> }): Promise<unknown>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
    };
    escrowRecord?: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    auditEvent?: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
  trustlessWork?: Pick<TrustlessWorkClient, "approveMilestone" | "releaseFunds">;
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
}

async function signAndSponsor(
  tx: { unsignedTransaction?: string; txHash?: string }, signerUserId: string,
  signXdr: NonNullable<LifecycleDeps["signXdr"]>, wrapFeeBump: NonNullable<LifecycleDeps["wrapFeeBump"]>,
) {
  if (!tx.unsignedTransaction) return tx.txHash ?? null;
  const signed = await signXdr(signerUserId, tx.unsignedTransaction);
  const feeBump = await wrapFeeBump({ innerXdr: signed.signedXdr });
  return tx.txHash ?? feeBump.txHash;
}

export async function cancelDepositBeforeCheckIn(
  { depositRequestId, actorId, actorRole, reason, paymentMethod = "SINPE" }: CancelDepositInput, deps?: LifecycleDeps,
) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<LifecycleDeps["db"]>);
  const deposit = (await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true } })) as CancelDeposit | null;
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  const authorized = actorRole === "ADMIN_MEDIATOR" || (actorRole === "HOST" && deposit.hostId === actorId) || (actorRole === "GUEST" && deposit.guestId === actorId);
  if (!authorized) throw new EscrowServiceError("Forbidden.", 403);
  if (!CANCELLABLE.includes(deposit.status) || !canTransitionDepositStatus(deposit.status, "CANCELLED")) {
    throw new EscrowServiceError(`Cannot cancel deposit in status ${deposit.status}.`, 409);
  }

  let escrow = deposit.escrowRecord;
  let releaseTxHash: string | null = null;
  let approveTxHash: string | null = null;
  let payout: unknown = null;

  if (deposit.status === "FUNDED" && escrow) {
    const tw = deps?.trustlessWork ?? trustlessWork;
    const rail = deps?.paymentRail ?? getPaymentRailProvider();
    const ensureWallet = deps?.ensureWallet ?? ((uid: string, email: string) => ensureUserEmbeddedWallet(uid, email));
    const signXdr = deps?.signXdr ?? ((uid: string, xdr: string) => signUserTransactionXdr(uid, xdr));
    const wrapFeeBump = deps?.wrapFeeBump ?? wrapFeeBumpTransaction;

    const approverAddress = escrow.approverAddress || deposit.host.stellarPublicKey || (await ensureWallet(deposit.host.id, deposit.host.email));
    const releaseSignerAddress = escrow.releaseSignerAddress || approverAddress;
    const guestPublicKey = deposit.guest?.stellarPublicKey ?? escrow.serviceProviderAddress ?? (deposit.guest ? await ensureWallet(deposit.guest.id, deposit.guest.email) : "");

    const approved = await tw.approveMilestone({ depositId: deposit.id, contractId: escrow.contractId, signer: approverAddress, milestoneIndex: 0 });
    approveTxHash = await signAndSponsor(approved, deposit.host.id, signXdr, wrapFeeBump);
    const released = await tw.releaseFunds({ depositId: deposit.id, contractId: escrow.contractId, signer: releaseSignerAddress });
    releaseTxHash = await signAndSponsor(released, deposit.host.id, signXdr, wrapFeeBump);
    payout = await rail.initiatePayout({ depositRequestId: deposit.id, amountUsd: Number(deposit.amount), method: paymentMethod, destinationPublicKey: guestPublicKey, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail });
    escrow = await db.escrowRecord!.update({ where: { id: escrow.id }, data: { releaseTxHash, releasedToGuestAmount: deposit.amount, resolvedAt: new Date() } });
  }

  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;
  const updatedDeposit = await transitionStatus({
    depositRequestId: deposit.id, toStatus: "CANCELLED", actorId, actorRole, eventType: "DEPOSIT_CANCELLED",
    metadata: { reason: reason ?? null, ...(escrow ? { contractId: escrow.contractId, approveTxHash, releaseTxHash } : {}) },
  });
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
  if (actorRole !== "ADMIN_MEDIATOR" && !(actorRole === "HOST" && deposit.hostId === actorId)) throw new EscrowServiceError("Forbidden.", 403);
  if (!EXTENDABLE.includes(deposit.status)) throw new EscrowServiceError(`Cannot extend stay in status ${deposit.status}.`, 409);
  if (newCheckoutAt.getTime() <= deposit.checkoutAt.getTime()) throw new EscrowServiceError("newCheckoutAt must be strictly greater than current checkoutAt.", 400);

  const reviewDeadlineAt = new Date(newCheckoutAt.getTime() + deposit.property.reviewWindowHours * 3600_000);
  const updatedDeposit = await db.depositRequest.update({ where: { id: deposit.id }, data: { checkoutAt: newCheckoutAt, reviewDeadlineAt } });
  await db.auditEvent!.create({
    data: {
      depositRequestId: deposit.id, actorId, actorRole, eventType: "STAY_EXTENDED", fromStatus: deposit.status, toStatus: deposit.status,
      metadata: { previousCheckoutAt: deposit.checkoutAt.toISOString(), newCheckoutAt: newCheckoutAt.toISOString(), newReviewDeadlineAt: reviewDeadlineAt.toISOString(), reason: reason ?? null },
    },
  });
  return { deposit: updatedDeposit, reviewDeadlineAt };
}
