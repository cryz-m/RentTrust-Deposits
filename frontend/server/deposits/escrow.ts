import { InvalidDepositTransitionError, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import {
  assertSupportedEscrowCurrency,
  UnsupportedEscrowCurrencyError,
} from "../../lib/escrow-currency.ts";
import {
  evaluatePropertyOnboarding,
  formatOnboardingBlockers,
  type OnboardingPropertySnapshot,
} from "../../lib/property-onboarding.ts";
import { TrustlessWorkApiError } from "../../lib/trustless-work.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import { DepositHoldError } from "../compliance/holds.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { PaymentRailConfigurationError } from "../payments/rail-provider.ts";
import { getPlatformAddress } from "../stellar/platform-keys.ts";
import { StellarConfigurationError } from "../stellar/sponsor.ts";
import { getUsdcAsset } from "../stellar/transactions.ts";
import { UserSigningAuthorizationError } from "../wallet/embedded-wallet.ts";
import { claimEscrowOperation, type EscrowOperationDeps } from "./escrow-operation.ts";
import { executeEscrowTx, resolveEscrowTxDeps, type EscrowTxDeps } from "./escrow-tx.ts";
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
  if (error instanceof UnsupportedEscrowCurrencyError) return { status: error.status, message: error.message };
  if (error instanceof DepositHoldError) return { status: error.status, message: error.message };
  if (error instanceof InvalidDepositTransitionError) return { status: 409, message: error.message };
  if (error instanceof UserSigningAuthorizationError) return { status: error.status, message: error.message };
  if (error instanceof StellarConfigurationError) return { status: 503, message: error.message };
  if (error instanceof PaymentRailConfigurationError) return { status: 503, message: error.message };
  if (error instanceof TrustlessWorkApiError) return { status: error.status >= 400 && error.status < 500 ? error.status : 500, message: error.message };
  return { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}

type DepositParty = { id: string; email: string; stellarPublicKey: string | null };
type EscrowProperty = OnboardingPropertySnapshot & { name: string; reviewWindowHours?: number };
type EscrowRecordData = { id: string; depositRequestId: string; contractId: string; engagementId: string; deployTxHash: string | null; fundTxHash: string | null; [key: string]: unknown };
type DepositWithRelations = {
  id: string; publicSlug: string; hostId: string; guestId: string | null; assignedMediatorId?: string | null;
  amount: unknown; currency: string; status: DepositStatus;
  stayLengthDays?: number | null; stayReviewStatus?: string | null;
  escrowOperation?: string | null; escrowOperationStartedAt?: Date | null; escrowOperationTxHash?: string | null; escrowOperationSteps?: string | null; escrowOperationToken?: string | null;
  host: DepositParty; guest: DepositParty | null; escrowRecord: EscrowRecordData | null; property: EscrowProperty | null;
};

export interface EscrowDeps extends EscrowTxDeps {
  db?: {
    depositRequest: {
      findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; property: { include: { documents: true } } } }): Promise<DepositWithRelations | null>;
      updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
    };
    escrowRecord: {
      upsert(args: { where: { depositRequestId: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<EscrowRecordData>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowRecordData>;
    };
    auditEvent: {
      findFirst(args: { where: { depositRequestId: string; eventType: string } }): Promise<{ id: string } | null>;
    };
  };
  platformAddress?: () => string;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  escrowOperation?: EscrowOperationDeps;
}

async function resolveCtx(depositRequestId: string, actorId: string, actorRole: EscrowActorRole, deps?: EscrowDeps) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<EscrowDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: { host: true, guest: true, escrowRecord: true, property: { include: { documents: true } } } });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  const allowed = actorRole === "ADMIN_MEDIATOR"
    ? isAdminAssignedToCase(actorId, deposit.assignedMediatorId)
    : (actorRole === "HOST" && deposit.hostId === actorId) || (actorRole === "GUEST" && deposit.guestId === actorId);
  if (!allowed) throw new EscrowServiceError("Forbidden.", 403);
  return {
    db, deposit,
    tx: resolveEscrowTxDeps(deps),
    platformAddress: deps?.platformAddress ?? getPlatformAddress,
    transitionStatus: deps?.transitionStatus ?? (await import("./transitions")).transitionDepositStatus,
  };
}

function assertDepositCurrencySupported(deposit: DepositWithRelations): void {
  try {
    assertSupportedEscrowCurrency(deposit.currency);
  } catch (error) {
    throw new EscrowServiceError(
      error instanceof Error ? error.message : "Unsupported deposit currency.",
      422,
    );
  }
}

function assertHostOnboardingReady(deposit: DepositWithRelations): void {
  const readiness = evaluatePropertyOnboarding(deposit.property ?? {});
  if (!readiness.ready) {
    throw new EscrowServiceError(
      `Host onboarding is incomplete. ${formatOnboardingBlockers(readiness)}`,
      422,
    );
  }
}

function assertStayReviewAllowsFunding(deposit: DepositWithRelations): void {
  if (deposit.stayReviewStatus === "PENDING_REVIEW") {
    throw new EscrowServiceError(
      "Long stay requires manual review before funding the deposit.",
      409,
    );
  }
  if (deposit.stayReviewStatus === "REJECTED") {
    throw new EscrowServiceError("Long stay review was rejected. The deposit cannot be funded.", 409);
  }
}

export async function deployDepositEscrow({ depositRequestId, actorId, actorRole }: EscrowActionActor, deps?: EscrowDeps) {
  const { db, deposit, tx, platformAddress, transitionStatus } = await resolveCtx(depositRequestId, actorId, actorRole, deps);
  if (deposit.status !== "DRAFT" && deposit.status !== "PENDING_FUND") throw new EscrowServiceError(`Cannot deploy escrow for deposit in status ${deposit.status}.`, 409);
  assertDepositCurrencySupported(deposit);
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before deploying escrow.", 400);
  assertHostOnboardingReady(deposit);
  assertStayReviewAllowsFunding(deposit);
  if (deposit.escrowRecord) return { escrow: deposit.escrowRecord, deposit };

  // A second deploy (double click, retry) must never create a second contract.
  const claim = await claimEscrowOperation(
    db,
    { deposit, operation: "deployEscrow", allowedStatuses: ["DRAFT", "PENDING_FUND"], requireNoEscrowRecord: true },
    deps?.escrowOperation,
  );
  if (claim.recoveredTxHash) throw new EscrowServiceError("Escrow deploy landed without a recorded contract; reconciliation required.", 409);
  try {
    const result = await deployWithClaim({ ...deposit, guest: deposit.guest }, { db, tx, platformAddress, transitionStatus, actorId, actorRole, recordTx: claim.recordTx, markSubmitting: claim.markSubmitting });
    await claim.complete();
    return result;
  } catch (error) {
    await claim.abandon();
    throw error;
  }
}

async function deployWithClaim(
  deposit: DepositWithRelations & { guest: DepositParty },
  ctx: Pick<Awaited<ReturnType<typeof resolveCtx>>, "db" | "tx" | "platformAddress" | "transitionStatus"> & {
    actorId: string; actorRole: EscrowActorRole;
    recordTx: (txHash: string, step?: string) => Promise<void>;
    markSubmitting: () => Promise<void>;
  },
) {
  const { db, tx, platformAddress, transitionStatus, actorId, actorRole } = ctx;
  const tw = tx.trustlessWork;
  const hostPublicKey = await tx.ensureWallet(deposit.host.id, deposit.host.email);
  const guestPublicKey = await tx.ensureWallet(deposit.guest.id, deposit.guest.email);
  // Release and dispute resolution are platform roles; the host must never hold them.
  const roles = {
    approver: hostPublicKey,
    serviceProvider: guestPublicKey,
    receiver: guestPublicKey,
    releaseSigner: tx.platformPublicKey("releaseSigner"),
    disputeResolver: tx.platformPublicKey("disputeResolver"),
    platformAddress: platformAddress(),
  };
  const engagementId = `rt_${deposit.id}`;
  const unsigned = await tw.deployEscrow({
    depositId: deposit.id, signer: hostPublicKey, engagementId,
    title: deposit.property?.name ? `Security Deposit - ${deposit.property.name}` : `Security Deposit ${deposit.publicSlug}`,
    description: `RentTrust security deposit ${deposit.publicSlug}`,
    amount: Number(deposit.amount), roles,
  });
  const sent = await executeEscrowTx({ depositId: deposit.id, operation: "deployEscrow", tx: unsigned, signer: { kind: "user", userId: deposit.host.id }, onSigned: ctx.recordTx, onSubmit: ctx.markSubmitting }, tx);
  if (!sent.contractId) throw new EscrowServiceError("Trustless Work did not return the deployed contract id.", 502);

  const usdc = getUsdcAsset();
  const recordData = {
    contractId: sent.contractId, engagementId,
    network: process.env.NEXT_PUBLIC_STELLAR_NETWORK === "MAINNET" ? "MAINNET" : "TESTNET",
    assetCode: usdc.getCode(), assetIssuer: usdc.getIssuer(),
    approverAddress: roles.approver, serviceProviderAddress: roles.serviceProvider,
    releaseSignerAddress: roles.releaseSigner, disputeResolverAddress: roles.disputeResolver, platformAddress: roles.platformAddress,
    platformFeeBps: Math.round(tw.platformFeePercent * 100), expectedAmount: deposit.amount, deployTxHash: sent.txHash,
  };
  const escrow = await db.escrowRecord.upsert({ where: { depositRequestId: deposit.id }, create: { depositRequestId: deposit.id, ...recordData }, update: recordData });
  const updatedDeposit = deposit.status === "DRAFT"
    ? await transitionStatus({ depositRequestId: deposit.id, toStatus: "PENDING_FUND", actorId, actorRole, eventType: "ESCROW_DEPLOYED", metadata: { contractId: escrow.contractId, deployTxHash: sent.txHash } })
    : deposit;
  return { escrow, deposit: updatedDeposit };
}

export async function fundDepositEscrow({ depositRequestId, actorId, actorRole }: EscrowActionActor, deps?: EscrowDeps) {
  const { db, deposit, tx, transitionStatus } = await resolveCtx(depositRequestId, actorId, actorRole, deps);
  // Funding spends the linked guest's own wallet. No host, mediator or unrelated guest may trigger it.
  if (actorRole !== "GUEST") throw new EscrowServiceError("Only the linked guest can fund the escrow.", 403);
  if (!deposit.guestId || !deposit.guest) throw new EscrowServiceError("Guest account must be linked before funding escrow.", 400);
  if (deposit.guestId !== actorId) throw new EscrowServiceError("Only the linked guest can fund the escrow.", 403);
  if (deposit.status !== "PENDING_FUND") throw new EscrowServiceError(`Deposit must be PENDING_FUND to fund (current: ${deposit.status}).`, 409);
  assertDepositCurrencySupported(deposit);
  const consent = await db.auditEvent.findFirst({ where: { depositRequestId: deposit.id, eventType: "TERMS_ACCEPTED" } });
  if (!consent) throw new EscrowServiceError("Guest must accept terms before funding", 400);
  assertHostOnboardingReady(deposit);
  assertStayReviewAllowsFunding(deposit);

  // Deploy claims and releases its own operation before funding claims one.
  const escrow = deposit.escrowRecord ?? (await deployDepositEscrow({ depositRequestId, actorId, actorRole }, deps)).escrow;
  // The claim re-checks PENDING_FUND atomically: a concurrent or repeated request cannot fund twice.
  const claim = await claimEscrowOperation(db, { deposit, operation: "fundEscrow", allowedStatuses: ["PENDING_FUND"] }, deps?.escrowOperation);
  let updatedEscrow: EscrowRecordData;
  let updatedDeposit: unknown;
  let fundTxHash: string;
  // Always the signed inner hash (what the claim records and Horizon indexes), never the fee-bump's.
  let signedHash: string | null = null;
  try {
    if (claim.recoveredTxHash) {
      // A previous attempt funded on-chain but crashed before the DB write: finish it, never re-fund.
      fundTxHash = claim.recoveredTxHash;
    } else {
      const guestPublicKey = await tx.ensureWallet(deposit.guest.id, deposit.guest.email);
      const amount = Number(deposit.amount);
      const unsigned = await tx.trustlessWork.fundEscrow({ depositId: deposit.id, contractId: escrow.contractId, signer: guestPublicKey, amount });
      const onSigned = async (txHash: string, step: string) => {
        signedHash = txHash;
        await claim.recordTx(txHash, step);
      };
      await executeEscrowTx({ depositId: deposit.id, operation: "fundEscrow", tx: unsigned, signer: { kind: "user", userId: deposit.guest.id }, onSigned, onSubmit: claim.markSubmitting }, tx);
      fundTxHash = signedHash!;
    }
    updatedEscrow = await db.escrowRecord.update({ where: { id: escrow.id }, data: { fundTxHash, fundedAmount: deposit.amount, fundedAt: new Date() } });
    updatedDeposit = await transitionStatus({
      depositRequestId: deposit.id, toStatus: "FUNDED", actorId, actorRole, eventType: "ESCROW_FUNDED",
      metadata: { contractId: escrow.contractId, fundTxHash, ...(claim.recoveredTxHash ? { recovered: true } : {}) },
    });
    await claim.complete();
  } catch (error) {
    await claim.abandon();
    throw error;
  }
  for (const to of [deposit.guest.email, deposit.host.email]) {
    void sendTransactionalNotification({ to, template: "DEPOSIT_FUNDED", depositRequestId: deposit.id, data: { amount: String(deposit.amount), currency: deposit.currency, propertyName: deposit.property?.name, depositSlug: deposit.publicSlug } }).catch(() => {});
  }
  return { escrow: updatedEscrow, deposit: updatedDeposit };
}
