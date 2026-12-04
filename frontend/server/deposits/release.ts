import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { trustlessWork, type TrustlessWorkClient } from "../../lib/trustless-work.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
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
type DepositData = {
  id: string; hostId: string; guestId: string | null; guestEmail: string; amount: unknown;
  status: DepositStatus; host: Party; guest: Party | null; escrowRecord: EscrowData | null;
};

export interface ReleaseDepositInput {
  depositRequestId: string; actorId?: string; actorRole?: EscrowActorRole;
  reason?: string; isAutoRelease?: boolean; paymentMethod?: PaymentMethod;
}

export interface ReleaseDepositDeps {
  db?: {
    depositRequest: { findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true } }): Promise<DepositData | null> };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
  };
  trustlessWork?: Pick<TrustlessWorkClient, "approveMilestone" | "releaseFunds">;
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
}

async function signAndSponsor(
  tx: { unsignedTransaction?: string; txHash?: string },
  signerUserId: string,
  signXdr: NonNullable<ReleaseDepositDeps["signXdr"]>,
  wrapFeeBump: NonNullable<ReleaseDepositDeps["wrapFeeBump"]>,
) {
  if (!tx.unsignedTransaction) return tx.txHash ?? null;
  const signed = await signXdr(signerUserId, tx.unsignedTransaction);
  const feeBump = await wrapFeeBump({ innerXdr: signed.signedXdr });
  return tx.txHash ?? feeBump.txHash;
}

export async function approveAndReleaseDeposit(
  { depositRequestId, actorId, actorRole, reason, isAutoRelease = false, paymentMethod = "SINPE" }: ReleaseDepositInput,
  deps?: ReleaseDepositDeps,
) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<ReleaseDepositDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);

  const authorized = isAutoRelease === true || actorRole === "ADMIN_MEDIATOR" || (actorRole === "HOST" && actorId === deposit.hostId);
  if (!authorized) throw new EscrowServiceError("Forbidden.", 403);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RELEASED")) {
    throw new EscrowServiceError(`Cannot release deposit in status ${deposit.status}.`, 409);
  }

  const tw = deps?.trustlessWork ?? trustlessWork;
  const rail = deps?.paymentRail ?? getPaymentRailProvider();
  const ensureWallet = deps?.ensureWallet ?? ((uid: string, email: string) => ensureUserEmbeddedWallet(uid, email));
  const signXdr = deps?.signXdr ?? ((uid: string, xdr: string) => signUserTransactionXdr(uid, xdr));
  const wrapFeeBump = deps?.wrapFeeBump ?? wrapFeeBumpTransaction;
  const transitionStatus = deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus;

  const escrow = deposit.escrowRecord;
  const approverAddress = escrow.approverAddress || deposit.host.stellarPublicKey || (await ensureWallet(deposit.host.id, deposit.host.email));
  const releaseSignerAddress = escrow.releaseSignerAddress || approverAddress;
  const guestPublicKey = deposit.guest?.stellarPublicKey ?? escrow.serviceProviderAddress ?? (deposit.guest ? await ensureWallet(deposit.guest.id, deposit.guest.email) : "");

  const approved = await tw.approveMilestone({ depositId: deposit.id, contractId: escrow.contractId, signer: approverAddress, milestoneIndex: 0 });
  const approveTxHash = await signAndSponsor(approved, deposit.host.id, signXdr, wrapFeeBump);

  const released = await tw.releaseFunds({ depositId: deposit.id, contractId: escrow.contractId, signer: releaseSignerAddress });
  const releaseTxHash = await signAndSponsor(released, deposit.host.id, signXdr, wrapFeeBump);

  const payout = await rail.initiatePayout({
    depositRequestId: deposit.id, amountUsd: Number(deposit.amount), method: paymentMethod,
    destinationPublicKey: guestPublicKey, beneficiaryReference: deposit.guest?.email ?? deposit.guestEmail,
  });

  const updatedEscrow = await db.escrowRecord.update({
    where: { id: escrow.id },
    data: { releaseTxHash, releasedToGuestAmount: deposit.amount, resolvedAt: new Date() },
  });

  const updatedDeposit = await transitionStatus({
    depositRequestId: deposit.id,
    toStatus: "RELEASED",
    actorId: isAutoRelease ? undefined : actorId,
    actorRole: isAutoRelease ? undefined : actorRole,
    eventType: isAutoRelease ? "AUTO_RELEASED_TIMEOUT" : "DEPOSIT_RELEASED",
    metadata: { contractId: escrow.contractId, approveTxHash, releaseTxHash, payoutId: payout.payoutId, reason: reason ?? null },
  });

  const guestTo = deposit.guest?.email ?? deposit.guestEmail;
  if (guestTo) {
    void sendTransactionalNotification({ to: guestTo, template: "DEPOSIT_RELEASED", depositRequestId: deposit.id, data: { amount: String(deposit.amount) } }).catch(() => {});
  }
  return { deposit: updatedDeposit, escrow: updatedEscrow, releaseTxHash, payout };
}
