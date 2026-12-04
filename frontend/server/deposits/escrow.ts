import { InvalidDepositTransitionError, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { TrustlessWorkApiError, trustlessWork, type TrustlessWorkClient } from "../../lib/trustless-work.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { ensureUserEmbeddedWallet, signUserTransactionXdr } from "../wallet/embedded-wallet.ts";
import type { TransitionDepositInput } from "./transitions.ts";

export type EscrowActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";
export type EscrowActionActor = { depositRequestId: string; actorId: string; actorRole: EscrowActorRole };

export class EscrowServiceError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "EscrowServiceError";
    this.status = status;
  }
}

export function getEscrowErrorStatus(error: unknown): { status: number; message: string } {
  if (error instanceof EscrowServiceError) return { status: error.status, message: error.message };
  if (error instanceof InvalidDepositTransitionError) return { status: 409, message: error.message };
  if (error instanceof TrustlessWorkApiError) return { status: error.status >= 400 && error.status < 500 ? error.status : 500, message: error.message };
  return { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}

type DepositParty = { id: string; email: string; stellarPublicKey: string | null };
type EscrowRecordData = { id: string; depositRequestId: string; contractId: string; engagementId: string; deployTxHash: string | null; fundTxHash: string | null; [key: string]: unknown };
type DepositWithRelations = {
  id: string; publicSlug: string; hostId: string; guestId: string | null; amount: unknown; currency: string; status: DepositStatus;
  host: DepositParty; guest: DepositParty | null; escrowRecord: EscrowRecordData | null; property: { name: string } | null;
};

export interface EscrowDeps {
  db?: {
    depositRequest: { findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; property: true } }): Promise<DepositWithRelations | null> };
    escrowRecord: {
      upsert(args: { where: { depositRequestId: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<EscrowRecordData>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowRecordData>;
    };
    auditEvent?: {
      findFirst(args: { where: { depositRequestId: string; eventType: string } }): Promise<{ id: string } | null>;
    };
  };
  trustlessWork?: Pick<TrustlessWorkClient, "deployEscrow" | "fundEscrow" | "platformFeeBps" | "disputeResolverAddress" | "platformAddress">;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
}

const DEFAULT_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const cleanAddr = (v: string | undefined) => (v && v.trim() && !v.trim().startsWith("G_REPLACE_WITH_") ? v.trim() : null);

async function resolveCtx(depositRequestId: string, actorId: string, actorRole: EscrowActorRole, deps?: EscrowDeps) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<EscrowDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true, property: true } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  const allowed = actorRole === "ADMIN_MEDIATOR" || (actorRole === "HOST" && deposit.hostId === actorId) || (actorRole === "GUEST" && deposit.guestId === actorId);
  if (!allowed) throw new EscrowServiceError("Forbidden.", 403);
  return {
    db, deposit,
    tw: deps?.trustlessWork ?? trustlessWork,
    ensureWallet: deps?.ensureWallet ?? ((uid: string, email: string) => ensureUserEmbeddedWallet(uid, email)),
    signXdr: deps?.signXdr ?? ((uid: string, xdr: string) => signUserTransactionXdr(uid, xdr)),
    wrapFeeBump: deps?.wrapFeeBump ?? wrapFeeBumpTransaction,
    transitionStatus: deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus,
  };
}

async function signAndSponsor(
  tx: { unsignedTransaction?: string; txHash?: string },
  signerUserId: string,
  signXdr: NonNullable<EscrowDeps["signXdr"]>,
  wrapFeeBump: NonNullable<EscrowDeps["wrapFeeBump"]>,
) {
  if (!tx.unsignedTransaction) return tx.txHash ?? null;
  const signed = await signXdr(signerUserId, tx.unsignedTransaction);
  const feeBump = await wrapFeeBump({ innerXdr: signed.signedXdr });
  return tx.txHash ?? feeBump.txHash;
}

export async function deployDepositEscrow({ depositRequestId, actorId, actorRole }: EscrowActionActor, deps?: EscrowDeps) {
  const { db, deposit, tw, ensureWallet, signXdr, wrapFeeBump, transitionStatus } = await resolveCtx(depositRequestId, actorId, actorRole, deps);
  if (deposit.status !== "DRAFT" && deposit.status !== "PENDING_FUND") throw new EscrowServiceError(`Cannot deploy escrow for deposit in status ${deposit.status}.`, 409);
  if (deposit.escrowRecord) return { escrow: deposit.escrowRecord, deposit };
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before deploying escrow.", 400);

  const hostPublicKey = deposit.host.stellarPublicKey ?? (await ensureWallet(deposit.host.id, deposit.host.email));
  const guestPublicKey = deposit.guest.stellarPublicKey ?? (await ensureWallet(deposit.guest.id, deposit.guest.email));
  const disputeResolver = cleanAddr(tw.disputeResolverAddress) ?? cleanAddr(process.env.TRUSTLESS_WORK_DISPUTE_RESOLVER_ADDRESS) ?? hostPublicKey;
  const platformAddress = cleanAddr(tw.platformAddress) ?? cleanAddr(process.env.TRUSTLESS_WORK_PLATFORM_ADDRESS) ?? hostPublicKey;
  const assetCode = deposit.currency || process.env.STELLAR_USDC_ASSET_CODE?.trim() || "USDC";
  const assetIssuer = process.env.STELLAR_USDC_ASSET_ISSUER?.trim() || process.env.STELLAR_USDC_ISSUER?.trim() || DEFAULT_USDC_ISSUER;
  const engagementId = `rt_${deposit.id}`;

  const deployed = await tw.deployEscrow({
    depositId: deposit.id, engagementId,
    title: deposit.property?.name ? `Security Deposit - ${deposit.property.name}` : `Security Deposit ${deposit.publicSlug}`,
    description: `RentTrust security deposit ${deposit.publicSlug}`,
    amount: String(deposit.amount), trustlineAddress: assetIssuer,
    roles: { approver: hostPublicKey, serviceProvider: guestPublicKey, releaseSigner: hostPublicKey, disputeResolver, platformAddress, receiver: guestPublicKey },
  });
  const deployTxHash = await signAndSponsor(deployed, deposit.host.id, signXdr, wrapFeeBump);
  const recordData = {
    contractId: deployed.contractId, engagementId,
    network: process.env.NEXT_PUBLIC_STELLAR_NETWORK === "MAINNET" ? "MAINNET" : "TESTNET",
    assetCode, assetIssuer, approverAddress: hostPublicKey, serviceProviderAddress: guestPublicKey,
    releaseSignerAddress: hostPublicKey, disputeResolverAddress: disputeResolver, platformAddress,
    platformFeeBps: tw.platformFeeBps, expectedAmount: deposit.amount, deployTxHash,
  };
  const escrow = await db.escrowRecord.upsert({ where: { depositRequestId: deposit.id }, create: { depositRequestId: deposit.id, ...recordData }, update: recordData });
  const updatedDeposit = deposit.status === "DRAFT"
    ? await transitionStatus({ depositRequestId: deposit.id, toStatus: "PENDING_FUND", actorId, actorRole, eventType: "ESCROW_DEPLOYED", metadata: { contractId: escrow.contractId, deployTxHash } })
    : deposit;
  return { escrow, deposit: updatedDeposit };
}

export async function fundDepositEscrow({ depositRequestId, actorId, actorRole }: EscrowActionActor, deps?: EscrowDeps) {
  const { db, deposit, tw, ensureWallet, signXdr, wrapFeeBump, transitionStatus } = await resolveCtx(depositRequestId, actorId, actorRole, deps);
  if (deposit.status !== "PENDING_FUND") throw new EscrowServiceError(`Deposit must be PENDING_FUND to fund (current: ${deposit.status}).`, 409);
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before funding escrow.", 400);
  if (db.auditEvent?.findFirst) {
    const consent = await db.auditEvent.findFirst({ where: { depositRequestId: deposit.id, eventType: "TERMS_ACCEPTED" } });
    if (!consent) throw new EscrowServiceError("Guest must accept terms before funding", 400);
  }

  const escrow = deposit.escrowRecord ?? (await deployDepositEscrow({ depositRequestId, actorId, actorRole }, deps)).escrow;
  const guestPublicKey = deposit.guest.stellarPublicKey ?? (await ensureWallet(deposit.guest.id, deposit.guest.email));
  const funded = await tw.fundEscrow({ depositId: deposit.id, contractId: escrow.contractId, signer: guestPublicKey });
  const fundTxHash = await signAndSponsor(funded, deposit.guest.id, signXdr, wrapFeeBump);
  const updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { fundTxHash, fundedAmount: deposit.amount, fundedAt: new Date() } });
  const updatedDeposit = await transitionStatus({
    depositRequestId: deposit.id, toStatus: "FUNDED", actorId, actorRole, eventType: "ESCROW_FUNDED", metadata: { contractId: escrow.contractId, fundTxHash },
  });
  for (const to of [deposit.guest.email, deposit.host.email]) {
    void sendTransactionalNotification({ to, template: "DEPOSIT_FUNDED", depositRequestId: deposit.id, data: { amount: String(deposit.amount), currency: deposit.currency, propertyName: deposit.property?.name, depositSlug: deposit.publicSlug } }).catch(() => {});
  }
  return { escrow: updatedEscrow, deposit: updatedDeposit };
}
