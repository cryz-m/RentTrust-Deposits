import { canTransitionDepositStatus, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import { buildFiscalReceiptBreakdown, POST_CONFLICT_RAC_NOTICE, type PostConflictRacNotice } from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { DepositHoldRecord } from "../compliance/holds.ts";
import {
  assertReleaseAllowed,
  type ReleaseGuardStore,
} from "../compliance/release-guard.ts";
import { getPaymentRailProvider, type PaymentMethod, type PaymentRailProvider } from "../payments/rail-provider.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { EscrowServiceError, type EscrowActorRole } from "./escrow.ts";
import { resolveEscrowSplit } from "./escrow-split.ts";
import { resolveEscrowTxDeps, type EscrowTxDeps } from "./escrow-tx.ts";
import type { TransitionDepositInput } from "./transitions.ts";

const MEDIATION_STATUSES: DepositStatus[] = ["DISPUTE_OPEN", "CLAIM_PROPOSED", "RESOLVED_SPLIT"];
export const INTERNAL_REVIEW_APPEAL_WINDOW_HOURS = 72;

type Party = { id: string; email: string; name?: string | null; stellarPublicKey: string | null };
type EscrowData = { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null; [key: string]: unknown };
type ClaimData = {
  id: string;
  claimedAmount: unknown;
  reason: string;
  status: string;
  guestResponseNote: string | null;
  mediatorId?: string | null;
  mediatorResolutionNote?: string | null;
  proposedHostAmount?: unknown;
  proposedGuestAmount?: unknown;
  proposedResolutionAt?: Date | string | null;
  hostResolutionConsentAt?: Date | string | null;
  guestResolutionConsentAt?: Date | string | null;
  appealDeadlineAt?: Date | string | null;
  appealedAt?: Date | string | null;
  appealedById?: string | null;
  appealReason?: string | null;
  resolvedHostAmount?: unknown;
  resolvedGuestAmount?: unknown;
  resolvedAt?: Date | string | null;
  createdAt: Date | string;
};
type DepositData = {
  id: string;
  publicSlug: string;
  hostId: string;
  guestId: string | null;
  assignedMediatorId?: string | null;
  guestEmail: string;
  amount: unknown;
  currency: string;
  status: DepositStatus;
  property?: { id: string; name: string } | null;
  host: Party;
  guest: Party | null;
  escrowRecord: EscrowData | null;
  evidenceFiles?: Array<{ id: string; stage: string; originalFilename: string | null; notes: string | null }>;
  claimsDisputes: ClaimData[];
};

export interface ProposeInternalReviewInput {
  depositRequestId: string;
  reviewerId: string;
  reviewerRole: EscrowActorRole;
  hostAmount: number;
  guestAmount: number;
  justification: string;
  appealWindowHours?: number;
}

export interface RecordResolutionConsentInput {
  depositRequestId: string;
  actorId: string;
  actorEmail?: string | null;
  actorRole: EscrowActorRole;
  paymentMethod?: PaymentMethod;
}

export interface SubmitResolutionAppealInput {
  depositRequestId: string;
  actorId: string;
  actorEmail?: string | null;
  actorRole: EscrowActorRole;
  reason: string;
}

export interface ResolveDisputeSplitInput {
  depositRequestId: string;
  mediatorId: string;
  mediatorRole: EscrowActorRole;
  hostAmount: number;
  guestAmount: number;
  justification: string;
  paymentMethod?: PaymentMethod;
}

export interface MediationDeps extends EscrowTxDeps {
  db?: ReleaseGuardStore & {
    depositRequest: {
      findMany(args: Record<string, unknown>): Promise<DepositData[]>;
      findUnique(args: { where: { id: string }; include: { host: true; guest: true; escrowRecord: true; claimsDisputes: { orderBy: { createdAt: "desc" }; take: 1 } } }): Promise<DepositData | null>;
    };
    escrowRecord: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<EscrowData> };
    claimDispute: { update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<ClaimData> };
  };
  paymentRail?: Pick<PaymentRailProvider, "initiatePayout">;
  transitionStatus?: (input: TransitionDepositInput) => Promise<unknown>;
  notify?: typeof sendTransactionalNotification;
  now?: () => Date;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
}

const getDb = async (deps?: MediationDeps) =>
  deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<MediationDeps["db"]>);

const getNow = (deps?: MediationDeps) => (deps?.now ? deps.now() : new Date());

const DEPOSIT_DETAIL_INCLUDE = {
  host: true,
  guest: true,
  escrowRecord: true,
  claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1 },
} as const;

function assertValidSplitAmounts(hostAmount: number, guestAmount: number, depositAmount: number): void {
  if (!Number.isFinite(hostAmount) || !Number.isFinite(guestAmount) || hostAmount < 0 || guestAmount < 0) {
    throw new EscrowServiceError("Split amounts must be non-negative numbers.", 400);
  }
  if (Math.abs(hostAmount + guestAmount - depositAmount) >= 0.0001) {
    throw new EscrowServiceError("Split amounts must equal the total deposit amount.", 400);
  }
}

function assertPartyAuthorization(
  deposit: DepositData,
  actorId: string,
  actorEmail: string | null | undefined,
  actorRole: EscrowActorRole,
): "HOST" | "GUEST" {
  if (actorRole === "HOST") {
    if (deposit.hostId !== actorId) throw new EscrowServiceError("Forbidden.", 403);
    return "HOST";
  }
  if (actorRole === "GUEST") {
    const matchesGuest =
      deposit.guestId === actorId ||
      Boolean(actorEmail && deposit.guestEmail.toLowerCase() === actorEmail.trim().toLowerCase());
    if (!matchesGuest) throw new EscrowServiceError("Forbidden.", 403);
    return "GUEST";
  }
  throw new EscrowServiceError("Only host or guest of the deposit can perform this action.", 403);
}

function assertBilateralConsent(claim: ClaimData | null | undefined): asserts claim is ClaimData {
  if (!claim) {
    throw new EscrowServiceError("No dispute claim found for this deposit.", 409);
  }
  if (claim.status === "APPEALED" || claim.appealedAt) {
    throw new EscrowServiceError("Cannot execute split: the internal review resolution has been appealed.", 409);
  }
  if (!claim.hostResolutionConsentAt || !claim.guestResolutionConsentAt) {
    throw new EscrowServiceError(
      "Bilateral consent from both host and guest is required before executing an on-chain split.",
      409,
    );
  }
}

export async function listDisputesForMediator(mediatorId: string, deps?: MediationDeps) {
  const db = await getDb(deps);
  return db.depositRequest.findMany({
    where: { status: { in: MEDIATION_STATUSES }, assignedMediatorId: mediatorId },
    include: {
      property: true,
      host: true,
      guest: true,
      escrowRecord: true,
      evidenceFiles: { orderBy: { createdAt: "asc" } },
      claimsDisputes: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Records a non-binding internal review split proposal with mandatory justification
 * and a 72-hour appeal window. Never moves escrowed funds until both parties consent.
 */
export async function proposeInternalReviewResolution(
  {
    depositRequestId,
    reviewerId,
    reviewerRole,
    hostAmount,
    guestAmount,
    justification,
    appealWindowHours = INTERNAL_REVIEW_APPEAL_WINDOW_HOURS,
  }: ProposeInternalReviewInput,
  deps?: MediationDeps,
) {
  if (reviewerRole !== "ADMIN_MEDIATOR") {
    throw new EscrowServiceError("Only internal reviewers (ADMIN_MEDIATOR) can propose a resolution.", 403);
  }
  if (!Number.isFinite(hostAmount) || !Number.isFinite(guestAmount) || hostAmount < 0 || guestAmount < 0) {
    throw new EscrowServiceError("Split amounts must be non-negative numbers.", 400);
  }
  const trimmedJustification = justification.trim();
  if (!trimmedJustification) {
    throw new EscrowServiceError("Justification is required.", 400);
  }
  if (!Number.isFinite(appealWindowHours) || appealWindowHours <= 0) {
    throw new EscrowServiceError("Appeal window hours must be greater than zero.", 400);
  }

  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: DEPOSIT_DETAIL_INCLUDE });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (!isAdminAssignedToCase(reviewerId, deposit.assignedMediatorId)) throw new EscrowServiceError("Forbidden.", 403);
  if (deposit.status !== "DISPUTE_OPEN") {
    throw new EscrowServiceError(`Cannot propose internal review resolution in status ${deposit.status}.`, 409);
  }
  assertValidSplitAmounts(hostAmount, guestAmount, Number(deposit.amount));
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before proposing a resolution.", 400);

  const claim = deposit.claimsDisputes[0];
  if (!claim) throw new EscrowServiceError("No dispute claim found for this deposit.", 409);
  if (claim.status === "APPEALED" || claim.appealedAt) {
    throw new EscrowServiceError("Cannot propose a new resolution after an appeal has been filed.", 409);
  }
  if (claim.status !== "DISPUTED" && claim.status !== "PROPOSED_RESOLUTION") {
    throw new EscrowServiceError(`Cannot propose resolution for claim in status ${claim.status}.`, 409);
  }

  const now = getNow(deps);
  const appealDeadlineAt = new Date(now.getTime() + appealWindowHours * 3_600_000);
  const updatedClaim = await db.claimDispute.update({
    where: { id: claim.id },
    data: {
      status: "PROPOSED_RESOLUTION",
      mediatorId: reviewerId,
      mediatorResolutionNote: trimmedJustification,
      proposedHostAmount: hostAmount,
      proposedGuestAmount: guestAmount,
      proposedResolutionAt: now,
      hostResolutionConsentAt: null,
      guestResolutionConsentAt: null,
      appealDeadlineAt,
    },
  });

  await db.auditEvent.create({
    data: {
      depositRequestId: deposit.id,
      actorId: reviewerId,
      actorRole: reviewerRole,
      eventType: "INTERNAL_REVIEW_PROPOSED",
      fromStatus: deposit.status,
      toStatus: deposit.status,
      metadata: {
        claimDisputeId: claim.id,
        proposedHostAmount: hostAmount,
        proposedGuestAmount: guestAmount,
        appealDeadlineAt: appealDeadlineAt.toISOString(),
        justificationProvided: true,
        justificationLength: trimmedJustification.length,
      },
    },
  });

  const notify = deps?.notify ?? sendTransactionalNotification;
  for (const to of [deposit.host.email, deposit.guest.email || deposit.guestEmail].filter(Boolean)) {
    void notify({
      to,
      template: "INTERNAL_REVIEW_PROPOSED",
      depositRequestId: deposit.id,
      data: {
        hostAmount,
        guestAmount,
        currency: deposit.currency,
        reason: trimmedJustification,
        depositSlug: deposit.publicSlug,
        appealDeadlineAt: appealDeadlineAt.toISOString(),
      },
    }).catch(() => {});
  }

  return {
    deposit,
    claim: updatedClaim,
    proposal: {
      hostAmount,
      guestAmount,
      justification: trimmedJustification,
      proposedResolutionAt: now,
      appealDeadlineAt,
    },
  };
}

async function executeSplitAndSettle(
  params: {
    deposit: DepositData;
    claim: ClaimData;
    reviewerId: string | null;
    guardActorId: string;
    guardActorRole: EscrowActorRole;
    hostAmount: number;
    guestAmount: number;
    justification: string;
    paymentMethod: PaymentMethod;
  },
  deps?: MediationDeps,
) {
  const { deposit, claim, reviewerId, guardActorId, guardActorRole, hostAmount, guestAmount, justification, paymentMethod } = params;
  const db = await getDb(deps);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) {
    throw new EscrowServiceError(`Cannot resolve dispute in status ${deposit.status}.`, 409);
  }
  assertValidSplitAmounts(hostAmount, guestAmount, Number(deposit.amount));
  if (!deposit.guest) throw new EscrowServiceError("Guest account must be linked before resolving a dispute.", 400);

  await assertReleaseAllowed(
    {
      depositRequestId: deposit.id,
      actorId: guardActorId,
      actorRole: guardActorRole,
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
  const notify = deps?.notify ?? sendTransactionalNotification;

  const escrow = deposit.escrowRecord;
  // The host proposed the claim; if the guest never disputed it on-chain, the host opens the dispute.
  const split = await resolveEscrowSplit(
    {
      depositId: deposit.id,
      contractId: escrow.contractId,
      depositGross: Number(deposit.amount),
      hostGross: hostAmount,
      host: deposit.host,
      guest: deposit.guest,
      alreadyDisputed: deposit.status === "DISPUTE_OPEN",
      opener: deposit.host,
    },
    tx,
  );
  const releaseTxHash = split.resolveTxHash;

  const hostPayout =
    split.hostNet > 0
      ? await rail.initiatePayout({
          depositRequestId: deposit.id,
          amountUsd: split.hostNet,
          method: paymentMethod,
          destinationPublicKey: split.hostAddress,
          beneficiaryReference: deposit.host.email,
        })
      : null;
  const guestPayout =
    split.guestNet > 0
      ? await rail.initiatePayout({
          depositRequestId: deposit.id,
          amountUsd: split.guestNet,
          method: paymentMethod,
          destinationPublicKey: split.guestAddress,
          beneficiaryReference: deposit.guest.email,
        })
      : null;

  const now = getNow(deps);
  const updatedEscrow = await db.escrowRecord.update({
    where: { id: escrow.id },
    data: {
      releaseTxHash,
      releasedToHostAmount: split.hostNet,
      releasedToGuestAmount: split.guestNet,
      feesWithheldAmount: split.feesWithheld,
      resolvedAt: now,
    },
  });
  const updatedClaim = await db.claimDispute.update({
    where: { id: claim.id },
    data: {
      status: "RESOLVED_SPLIT",
      mediatorId: reviewerId ?? claim.mediatorId ?? null,
      mediatorResolutionNote: justification,
      resolvedHostAmount: hostAmount,
      resolvedGuestAmount: guestAmount,
      resolvedAt: now,
    },
  });
  const updatedDeposit = await transitionStatus({
    depositRequestId: deposit.id,
    toStatus: "RESOLVED_SPLIT",
    actorId: guardActorId,
    actorRole: guardActorRole,
    eventType: "DISPUTE_RESOLVED_SPLIT",
    metadata: {
      claimDisputeId: claim.id,
      contractId: escrow.contractId,
      disputeTxHash: split.disputeTxHash,
      releaseTxHash,
      hostAmount,
      guestAmount,
      hostNet: split.hostNet,
      guestNet: split.guestNet,
      feesWithheld: split.feesWithheld,
      justificationProvided: true,
      justificationLength: justification.length,
      hostResolutionConsentAt: claim.hostResolutionConsentAt ? new Date(claim.hostResolutionConsentAt).toISOString() : null,
      guestResolutionConsentAt: claim.guestResolutionConsentAt ? new Date(claim.guestResolutionConsentAt).toISOString() : null,
      hostPayoutId: hostPayout?.payoutId ?? null,
      guestPayoutId: guestPayout?.payoutId ?? null,
    },
  });

  const receipt = buildFiscalReceiptBreakdown({
    depositAmount: Number(deposit.amount),
    retainedAmount: hostAmount,
    currency: deposit.currency,
    platformFeePercent: tx.trustlessWork.platformFeePercent,
  }).summaryText;
  for (const to of [deposit.host.email, deposit.guest.email].filter(Boolean)) {
    void notify({
      to,
      template: "DISPUTE_RESOLVED",
      depositRequestId: deposit.id,
      data: { hostAmount, guestAmount, currency: deposit.currency, reason: justification, depositSlug: deposit.publicSlug, receipt },
    }).catch(() => {});
  }

  return { deposit: updatedDeposit, escrow: updatedEscrow, claim: updatedClaim, releaseTxHash, hostPayout, guestPayout };
}

/**
 * Records explicit consent from the deposit's host or guest for a pending internal review proposal.
 * Once both parties have consented (and no appeal exists), executes the on-chain split automatically.
 */
export async function recordPartyResolutionConsent(
  { depositRequestId, actorId, actorEmail, actorRole, paymentMethod = "SINPE" }: RecordResolutionConsentInput,
  deps?: MediationDeps,
) {
  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: DEPOSIT_DETAIL_INCLUDE });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);

  const party = assertPartyAuthorization(deposit, actorId, actorEmail, actorRole);
  if (deposit.status !== "DISPUTE_OPEN") {
    throw new EscrowServiceError(`Cannot consent to resolution in status ${deposit.status}.`, 409);
  }

  const claim = deposit.claimsDisputes[0];
  if (!claim) throw new EscrowServiceError("No dispute claim found for this deposit.", 409);
  if (claim.status === "APPEALED" || claim.appealedAt) {
    throw new EscrowServiceError("Resolution has been appealed and cannot be consented.", 409);
  }
  if (
    claim.status !== "PROPOSED_RESOLUTION" ||
    !claim.proposedResolutionAt ||
    claim.proposedHostAmount == null ||
    claim.proposedGuestAmount == null
  ) {
    throw new EscrowServiceError("No proposed internal review resolution pending consent.", 409);
  }

  const now = getNow(deps);
  const alreadyConsented = party === "HOST" ? Boolean(claim.hostResolutionConsentAt) : Boolean(claim.guestResolutionConsentAt);
  const consentField = party === "HOST" ? "hostResolutionConsentAt" : "guestResolutionConsentAt";

  let updatedClaim = claim;
  if (!alreadyConsented) {
    updatedClaim = await db.claimDispute.update({
      where: { id: claim.id },
      data: { [consentField]: now },
    });
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id,
        actorId,
        actorRole,
        eventType: "INTERNAL_REVIEW_CONSENTED",
        fromStatus: deposit.status,
        toStatus: deposit.status,
        metadata: {
          claimDisputeId: claim.id,
          party,
          consentedAt: now.toISOString(),
        },
      },
    });
  }

  const hostConsented = Boolean(updatedClaim.hostResolutionConsentAt);
  const guestConsented = Boolean(updatedClaim.guestResolutionConsentAt);
  const bothConsented = hostConsented && guestConsented;

  if (!bothConsented) {
    return {
      deposit,
      claim: updatedClaim,
      bothConsented: false,
      executed: false,
    };
  }

  const resolution = await executeConsentedResolutionSplit(
    {
      depositRequestId: deposit.id,
      actorId,
      actorRole,
      paymentMethod,
    },
    deps,
  );
  return {
    ...resolution,
    bothConsented: true,
    executed: true,
  };
}

/**
 * Executes the on-chain split for a proposal that has bilateral host & guest consent.
 */
export async function executeConsentedResolutionSplit(
  {
    depositRequestId,
    actorId,
    actorRole,
    paymentMethod = "SINPE",
  }: {
    depositRequestId: string;
    actorId: string;
    actorRole: EscrowActorRole;
    paymentMethod?: PaymentMethod;
  },
  deps?: MediationDeps,
) {
  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: DEPOSIT_DETAIL_INCLUDE });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);

  const claim = deposit.claimsDisputes[0];
  assertBilateralConsent(claim);
  if (claim.proposedHostAmount == null || claim.proposedGuestAmount == null) {
    throw new EscrowServiceError("Proposed split amounts are missing.", 409);
  }
  const justification = claim.mediatorResolutionNote?.trim() || "Consented internal review resolution";

  return executeSplitAndSettle(
    {
      deposit,
      claim,
      reviewerId: claim.mediatorId ?? deposit.assignedMediatorId ?? null,
      guardActorId: actorId,
      guardActorRole: actorRole,
      hostAmount: Number(claim.proposedHostAmount),
      guestAmount: Number(claim.proposedGuestAmount),
      justification,
      paymentMethod,
    },
    deps,
  );
}

/**
 * Records a written appeal from host or guest before `appealDeadlineAt`, keeping funds
 * in DISPUTE_OPEN, blocking any on-chain split, and returning Costa Rica Ley 7727 RAC guidance.
 */
export async function submitResolutionAppeal(
  { depositRequestId, actorId, actorEmail, actorRole, reason }: SubmitResolutionAppealInput,
  deps?: MediationDeps,
): Promise<{
  deposit: DepositData;
  claim: ClaimData;
  racNotice: PostConflictRacNotice;
}> {
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new EscrowServiceError("A written appeal reason is required.", 400);
  }

  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: DEPOSIT_DETAIL_INCLUDE });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);

  const party = assertPartyAuthorization(deposit, actorId, actorEmail, actorRole);
  if (deposit.status !== "DISPUTE_OPEN") {
    throw new EscrowServiceError(`Cannot appeal resolution in status ${deposit.status}.`, 409);
  }

  const claim = deposit.claimsDisputes[0];
  if (!claim) throw new EscrowServiceError("No dispute claim found for this deposit.", 409);
  if (claim.status === "APPEALED" || claim.appealedAt) {
    throw new EscrowServiceError("This internal review resolution has already been appealed.", 409);
  }
  if (claim.status !== "PROPOSED_RESOLUTION" || !claim.proposedResolutionAt) {
    throw new EscrowServiceError("No proposed internal review resolution exists to appeal.", 409);
  }

  const now = getNow(deps);
  if (claim.appealDeadlineAt && now.getTime() > new Date(claim.appealDeadlineAt).getTime()) {
    throw new EscrowServiceError("The appeal window has expired.", 409);
  }

  const updatedClaim = await db.claimDispute.update({
    where: { id: claim.id },
    data: {
      status: "APPEALED",
      appealedAt: now,
      appealedById: actorId,
      appealReason: trimmedReason,
    },
  });

  await db.auditEvent.create({
    data: {
      depositRequestId: deposit.id,
      actorId,
      actorRole,
      eventType: "INTERNAL_REVIEW_APPEALED",
      fromStatus: deposit.status,
      toStatus: deposit.status,
      metadata: {
        claimDisputeId: claim.id,
        party,
        appealedById: actorId,
        appealedAt: now.toISOString(),
        reasonLength: trimmedReason.length,
        leyRef: POST_CONFLICT_RAC_NOTICE.leyRef,
      },
    },
  });

  const notify = deps?.notify ?? sendTransactionalNotification;
  for (const to of [deposit.host.email, deposit.guest?.email || deposit.guestEmail].filter(Boolean)) {
    void notify({
      to,
      template: "INTERNAL_REVIEW_APPEALED",
      depositRequestId: deposit.id,
      data: {
        reason: trimmedReason,
        depositSlug: deposit.publicSlug,
      },
    }).catch(() => {});
  }

  return {
    deposit,
    claim: updatedClaim,
    racNotice: POST_CONFLICT_RAC_NOTICE,
  };
}

/**
 * Executes an on-chain dispute split on behalf of the assigned internal reviewer ONLY when
 * bilateral host and guest consent is recorded and no appeal has been filed.
 */
export async function resolveDisputeSplit(
  { depositRequestId, mediatorId, mediatorRole, hostAmount, guestAmount, justification, paymentMethod = "SINPE" }: ResolveDisputeSplitInput,
  deps?: MediationDeps,
) {
  if (mediatorRole !== "ADMIN_MEDIATOR") throw new EscrowServiceError("Only ADMIN_MEDIATOR can resolve disputes.", 403);
  if (!Number.isFinite(hostAmount) || !Number.isFinite(guestAmount) || hostAmount < 0 || guestAmount < 0) {
    throw new EscrowServiceError("Split amounts must be non-negative numbers.", 400);
  }
  const trimmedJustification = justification.trim();
  if (!trimmedJustification) throw new EscrowServiceError("Justification is required.", 400);

  const db = await getDb(deps);
  const deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId }, include: DEPOSIT_DETAIL_INCLUDE });
  if (!deposit) throw new EscrowServiceError("Deposit request not found.", 404);
  if (!isAdminAssignedToCase(mediatorId, deposit.assignedMediatorId)) throw new EscrowServiceError("Forbidden.", 403);
  if (!deposit.escrowRecord) throw new EscrowServiceError("Escrow record not found for deposit.", 409);
  if (!canTransitionDepositStatus(deposit.status, "RESOLVED_SPLIT")) {
    throw new EscrowServiceError(`Cannot resolve dispute in status ${deposit.status}.`, 409);
  }
  assertValidSplitAmounts(hostAmount, guestAmount, Number(deposit.amount));

  const claim = deposit.claimsDisputes[0];
  assertBilateralConsent(claim);
  if (
    claim.proposedHostAmount != null &&
    claim.proposedGuestAmount != null &&
    (Math.abs(hostAmount - Number(claim.proposedHostAmount)) >= 0.0001 ||
      Math.abs(guestAmount - Number(claim.proposedGuestAmount)) >= 0.0001)
  ) {
    throw new EscrowServiceError("Split amounts must match the consented internal review proposal.", 409);
  }

  return executeSplitAndSettle(
    {
      deposit,
      claim,
      reviewerId: mediatorId,
      guardActorId: mediatorId,
      guardActorRole: mediatorRole,
      hostAmount,
      guestAmount,
      justification: trimmedJustification,
      paymentMethod,
    },
    deps,
  );
}
