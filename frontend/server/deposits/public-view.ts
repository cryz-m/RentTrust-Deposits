import { CLAIM_CATEGORIES, type ClaimCategory } from "./claim.ts";
import { parsePropertyDescription } from "../properties/service.ts";
import { canActorAccessDeposit, type ActorRole } from "../storage/presigned-s3.ts";

export interface PublicClaimView {
  category: ClaimCategory;
}

export interface PublicDepositView {
  status: string;
  amount: number;
  currency: string;
  checkInAt: Date | string;
  checkoutAt: Date | string;
  stayLengthDays: number;
  stayReviewStatus: string;
  checkedInAt: Date | string | null;
  arrivalEvidenceEndsAt: Date | string | null;
  reviewDeadlineAt: Date | string | null;
  property: { type: string; accessibilityFeatures: string[]; accessibilityNotes: string | null };
  latestClaim: PublicClaimView | null;
}

export interface AuthenticatedClaimDetail {
  id: string;
  status: string;
  claimedAmount: number;
  resolvedHostAmount: number | null;
  currency: string;
  reason: string;
  createdAt: Date | string;
  mediatorResolutionNote: string | null;
  proposedHostAmount: number | null;
  proposedGuestAmount: number | null;
  proposedResolutionAt: Date | string | null;
  hostResolutionConsentAt: Date | string | null;
  guestResolutionConsentAt: Date | string | null;
  appealDeadlineAt: Date | string | null;
  appealedAt: Date | string | null;
  appealedById: string | null;
  appealReason: string | null;
}

export interface AuthenticatedDepositDetail {
  id: string;
  publicSlug: string;
  guestName: string | null;
  guestEmail: string;
  reservationCode: string | null;
  property: {
    id: string;
    name: string;
    address: string | null;
    currency: string;
    reviewWindowHours: number;
    arrivalEvidenceWindowHours: number;
    metadata: ReturnType<typeof parsePropertyDescription>;
  };
  escrowRecord: {
    fundTxHash: string | null;
    releaseTxHash: string | null;
    fundedAt: Date | string | null;
    resolvedAt: Date | string | null;
    platformFeeBps?: number;
  } | null;
  latestClaim: AuthenticatedClaimDetail | null;
  evidenceSummary: { total: number; byStage: Record<string, number> };
  arrivalEvidence: Array<{
    id: string;
    stage: string;
    originalFilename: string | null;
    notes: string | null;
    createdAt: Date | string | null;
  }>;
}

export type DepositResponse = PublicDepositView & { authenticatedDetail?: AuthenticatedDepositDetail };

export interface DepositViewRecord {
  id: string;
  publicSlug: string;
  status: string;
  amount: unknown;
  currency: string;
  checkInAt: Date | string;
  checkoutAt: Date | string;
  stayLengthDays?: number;
  stayReviewStatus?: string;
  checkedInAt?: Date | string | null;
  arrivalEvidenceEndsAt?: Date | string | null;
  reviewDeadlineAt?: Date | string | null;
  hostId: string;
  guestId?: string | null;
  assignedMediatorId?: string | null;
  guestEmail: string;
  guestName?: string | null;
  reservationCode?: string | null;
  property: {
    id: string;
    name: string;
    type: string;
    address?: string | null;
    currency?: string;
    reviewWindowHours?: number;
    arrivalEvidenceWindowHours?: number;
    description?: string | null;
    accessibilityFeatures?: string[];
    accessibilityNotes?: string | null;
  };
  escrowRecord?: {
    fundTxHash?: string | null;
    releaseTxHash?: string | null;
    fundedAt?: Date | string | null;
    resolvedAt?: Date | string | null;
    platformFeeBps?: number | null;
  } | null;
  claimsDisputes?: Array<{
    id: string;
    status: string;
    claimedAmount: unknown;
    resolvedHostAmount?: unknown;
    currency: string;
    reason: string;
    createdAt: Date | string;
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
  }>;
  evidenceFiles?: Array<{
    id: string;
    stage: string;
    originalFilename?: string | null;
    notes?: string | null;
    createdAt?: Date | string | null;
  }>;
}

export interface DepositViewer {
  userId: string;
  role: ActorRole;
  email: string;
}

export function parseClaimCategory(reason: string): ClaimCategory {
  const match = /^\[([A-Z_]+)\]/.exec(reason.trim());
  const candidate = match?.[1];
  return CLAIM_CATEGORIES.includes(candidate as ClaimCategory) ? (candidate as ClaimCategory) : "OTHER";
}

export function buildPublicDepositView(record: DepositViewRecord): PublicDepositView {
  const claim = record.claimsDisputes?.[0];
  return {
    status: record.status,
    amount: Number(record.amount),
    currency: record.currency,
    checkInAt: record.checkInAt,
    checkoutAt: record.checkoutAt,
    stayLengthDays: record.stayLengthDays ?? 0,
    stayReviewStatus: record.stayReviewStatus ?? "NOT_REQUIRED",
    checkedInAt: record.checkedInAt ?? null,
    arrivalEvidenceEndsAt: record.arrivalEvidenceEndsAt ?? null,
    reviewDeadlineAt: record.reviewDeadlineAt ?? null,
    property: {
      type: record.property.type,
      accessibilityFeatures: record.property.accessibilityFeatures ?? [],
      accessibilityNotes: record.property.accessibilityNotes ?? null,
    },
    latestClaim: claim ? { category: parseClaimCategory(claim.reason) } : null,
  };
}

export function buildAuthenticatedDepositDetail(record: DepositViewRecord): AuthenticatedDepositDetail {
  const claim = record.claimsDisputes?.[0];
  const files = record.evidenceFiles ?? [];
  const byStage: Record<string, number> = {};
  for (const file of files) byStage[file.stage] = (byStage[file.stage] ?? 0) + 1;

  return {
    id: record.id,
    publicSlug: record.publicSlug,
    guestName: record.guestName ?? null,
    guestEmail: record.guestEmail,
    reservationCode: record.reservationCode ?? null,
    property: {
      id: record.property.id,
      name: record.property.name,
      address: record.property.address ?? null,
      currency: record.property.currency ?? record.currency,
      reviewWindowHours: record.property.reviewWindowHours ?? 48,
      arrivalEvidenceWindowHours: record.property.arrivalEvidenceWindowHours ?? 2,
      metadata: parsePropertyDescription(record.property.description),
    },
    escrowRecord: record.escrowRecord
      ? {
          fundTxHash: record.escrowRecord.fundTxHash ?? null,
          releaseTxHash: record.escrowRecord.releaseTxHash ?? null,
          fundedAt: record.escrowRecord.fundedAt ?? null,
          resolvedAt: record.escrowRecord.resolvedAt ?? null,
          ...(record.escrowRecord.platformFeeBps != null ? { platformFeeBps: record.escrowRecord.platformFeeBps } : {}),
        }
      : null,
    latestClaim: claim
      ? {
          id: claim.id,
          status: claim.status,
          claimedAmount: Number(claim.claimedAmount),
          resolvedHostAmount: claim.resolvedHostAmount != null ? Number(claim.resolvedHostAmount) : null,
          currency: claim.currency,
          reason: claim.reason,
          createdAt: claim.createdAt,
          mediatorResolutionNote: claim.mediatorResolutionNote ?? null,
          proposedHostAmount: claim.proposedHostAmount != null ? Number(claim.proposedHostAmount) : null,
          proposedGuestAmount: claim.proposedGuestAmount != null ? Number(claim.proposedGuestAmount) : null,
          proposedResolutionAt: claim.proposedResolutionAt ?? null,
          hostResolutionConsentAt: claim.hostResolutionConsentAt ?? null,
          guestResolutionConsentAt: claim.guestResolutionConsentAt ?? null,
          appealDeadlineAt: claim.appealDeadlineAt ?? null,
          appealedAt: claim.appealedAt ?? null,
          appealedById: claim.appealedById ?? null,
          appealReason: claim.appealReason ?? null,
        }
      : null,
    evidenceSummary: { total: files.length, byStage },
    arrivalEvidence: files
      .filter((file) => file.stage === "ARRIVAL_2H")
      .map((file) => ({
        id: file.id,
        stage: file.stage,
        originalFilename: file.originalFilename ?? null,
        notes: file.notes ?? null,
        createdAt: file.createdAt ?? null,
      })),
  };
}

export function buildDepositResponse(record: DepositViewRecord, viewer: DepositViewer | null): DepositResponse {
  const deposit = buildPublicDepositView(record);
  if (!viewer) return deposit;
  const authorized = canActorAccessDeposit(
    { id: viewer.userId, role: viewer.role, email: viewer.email },
    { hostId: record.hostId, guestId: record.guestId ?? null, guestEmail: record.guestEmail, assignedMediatorId: record.assignedMediatorId ?? null },
  );
  return authorized ? { ...deposit, authenticatedDetail: buildAuthenticatedDepositDetail(record) } : deposit;
}
