import {
  ICT_VERIFICATION_STATUSES,
  PROPERTY_DOCUMENT_TYPES,
  PROPERTY_DOCUMENT_STATUSES,
  SWORN_DECLARATION_VERSION,
  evaluatePropertyOnboarding,
  normalizeAccessibilityFeatures,
  normalizeAccessibilityNotes,
  type IctVerificationStatus,
  type OnboardingDocumentSnapshot,
  type OnboardingDocumentView,
  type OnboardingPropertySnapshot,
  type OnboardingReadiness,
  type PropertyDocumentStatus,
  type PropertyDocumentType,
} from "../../lib/property-onboarding.ts";

export interface PropertyDocumentRecord extends OnboardingDocumentSnapshot {
  id: string;
  propertyId: string;
}

export interface OnboardingPropertyRecord extends OnboardingPropertySnapshot {
  id: string;
  hostId: string;
  name: string;
  type?: string;
  isActive?: boolean;
  accessibilityFeatures?: string[] | null;
  accessibilityNotes?: string | null;
  documents?: OnboardingDocumentSnapshot[] | null;
}

export interface HostPropertyOnboardingDto {
  propertyId: string;
  name: string;
  accessibilityFeatures: string[];
  accessibilityNotes: string | null;
  ictVerificationStatus: IctVerificationStatus;
  ictVerifiedAt: string | null;
  swornDeclarationAcceptedAt: string | null;
  swornDeclarationVersion: string | null;
  documents: OnboardingDocumentView[];
  readiness: OnboardingReadiness;
}

export interface PropertyOnboardingDocumentInput {
  type?: unknown;
  status?: unknown;
  documentNumber?: unknown;
  documentUrl?: unknown;
  issuedAt?: unknown;
  expiresAt?: unknown;
  rejectionReason?: unknown;
}

export interface UpdateHostPropertyOnboardingInput {
  declarationAccepted?: unknown;
  accessibilityFeatures?: unknown;
  accessibilityNotes?: unknown;
  documents?: unknown;
}

export interface ReviewPropertyOnboardingInput {
  ictVerificationStatus?: unknown;
  documents?: unknown;
}

export interface PropertyOnboardingDeps {
  db?: {
    property: {
      findUnique(args: { where: { id: string }; include: { documents: true } }): Promise<OnboardingPropertyRecord | null>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<OnboardingPropertyRecord>;
    };
    propertyDocument: {
      upsert(args: {
        where: { propertyId_type: { propertyId: string; type: PropertyDocumentType } };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }): Promise<PropertyDocumentRecord>;
    };
  };
}

export class PropertyOnboardingError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PropertyOnboardingError";
    this.status = status;
  }
}

export function getPropertyOnboardingErrorStatus(error: unknown): { status: number; message: string } {
  return error instanceof PropertyOnboardingError
    ? { status: error.status, message: error.message }
    : { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const cleanText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

const parseOptionalDate = (value: unknown, label: string): Date | null => {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new PropertyOnboardingError(`Invalid ${label} date.`, 400);
  return date;
};

const isDocumentType = (value: unknown): value is PropertyDocumentType =>
  typeof value === "string" && (PROPERTY_DOCUMENT_TYPES as readonly string[]).includes(value);

const isDocumentStatus = (value: unknown): value is PropertyDocumentStatus =>
  typeof value === "string" && (PROPERTY_DOCUMENT_STATUSES as readonly string[]).includes(value);

const isIctStatus = (value: unknown): value is IctVerificationStatus =>
  typeof value === "string" && (ICT_VERIFICATION_STATUSES as readonly string[]).includes(value);

async function getDb(deps?: PropertyOnboardingDeps) {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<PropertyOnboardingDeps["db"]>);
}

async function requireOwnedProperty(
  hostId: string,
  propertyId: string,
  deps?: PropertyOnboardingDeps,
): Promise<{ db: NonNullable<PropertyOnboardingDeps["db"]>; property: OnboardingPropertyRecord }> {
  const db = await getDb(deps);
  const property = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!property) throw new PropertyOnboardingError("Property not found.", 404);
  if (property.hostId !== hostId) {
    throw new PropertyOnboardingError("You do not have permission to modify this property.", 403);
  }
  return { db, property };
}

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const toDto = (property: OnboardingPropertyRecord): HostPropertyOnboardingDto => {
  const readiness = evaluatePropertyOnboarding(property);
  return {
    propertyId: property.id,
    name: property.name,
    accessibilityFeatures: Array.isArray(property.accessibilityFeatures) ? property.accessibilityFeatures : [],
    accessibilityNotes: property.accessibilityNotes ?? null,
    ictVerificationStatus: readiness.ictVerificationStatus,
    ictVerifiedAt: toIso(property.ictVerifiedAt),
    swornDeclarationAcceptedAt: toIso(property.swornDeclarationAcceptedAt),
    swornDeclarationVersion: property.swornDeclarationVersion ?? null,
    documents: readiness.documents,
    readiness,
  };
};

export async function getHostPropertyOnboarding(
  hostId: string,
  propertyId: string,
  deps?: PropertyOnboardingDeps,
): Promise<HostPropertyOnboardingDto> {
  const { property } = await requireOwnedProperty(hostId, propertyId, deps);
  return toDto(property);
}

export async function getPropertyOnboardingForReviewer(
  reviewerRole: string,
  propertyId: string,
  deps?: PropertyOnboardingDeps,
): Promise<HostPropertyOnboardingDto> {
  if (reviewerRole !== "ADMIN_MEDIATOR") {
    throw new PropertyOnboardingError("Mediator role required.", 403);
  }
  const db = await getDb(deps);
  const property = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!property) throw new PropertyOnboardingError("Property not found.", 404);
  return toDto(property);
}

function parseDocumentInput(raw: unknown): PropertyOnboardingDocumentInput {
  const input = asObject(raw);
  if (!input) throw new PropertyOnboardingError("Invalid document payload.", 400);
  return input;
}

function sameDocumentContent(existing: OnboardingDocumentSnapshot, next: Record<string, unknown>): boolean {
  const existingExpiry = toIso(existing.expiresAt);
  const nextExpiry = toIso(next.expiresAt as Date | null);
  return (
    (existing.documentNumber ?? null) === (next.documentNumber ?? null) &&
    (existing.documentUrl ?? null) === (next.documentUrl ?? null) &&
    existingExpiry === nextExpiry
  );
}

export async function updateHostPropertyOnboarding(
  hostId: string,
  propertyId: string,
  input: UpdateHostPropertyOnboardingInput,
  deps?: PropertyOnboardingDeps,
): Promise<HostPropertyOnboardingDto> {
  const { db, property } = await requireOwnedProperty(hostId, propertyId, deps);
  const propertyData: Record<string, unknown> = {};
  const existingDocuments = new Map<PropertyDocumentType, OnboardingDocumentSnapshot>();
  for (const document of property.documents ?? []) {
    if (document && typeof document.type === "string" && isDocumentType(document.type)) {
      existingDocuments.set(document.type, document);
    }
  }

  const rawDocuments = input.documents;
  if (rawDocuments !== undefined && !Array.isArray(rawDocuments)) {
    throw new PropertyOnboardingError("documents must be an array.", 400);
  }

  for (const raw of Array.isArray(rawDocuments) ? rawDocuments : []) {
    const documentInput = parseDocumentInput(raw);
    if (!isDocumentType(documentInput.type)) {
      throw new PropertyOnboardingError("Invalid property document type.", 400);
    }
    const type = documentInput.type;
    const existing = existingDocuments.get(type) ?? null;
    const requestedStatus = documentInput.status === undefined ? "SUBMITTED" : documentInput.status;
    if (!isDocumentStatus(requestedStatus)) {
      throw new PropertyOnboardingError("Invalid property document status.", 400);
    }
    if (requestedStatus === "VERIFIED" || requestedStatus === "REJECTED" || requestedStatus === "EXPIRED") {
      throw new PropertyOnboardingError("Only platform reviewers can change document verification state.", 403);
    }
    if (requestedStatus === "NOT_APPLICABLE" && type !== "CONDO") {
      throw new PropertyOnboardingError("Only the condominium document can be marked as not applicable.", 400);
    }

    const documentNumber = cleanText(documentInput.documentNumber);
    const documentUrl = cleanText(documentInput.documentUrl);
    const content = {
      documentNumber,
      documentUrl,
      issuedAt: parseOptionalDate(documentInput.issuedAt, "issue"),
      expiresAt: parseOptionalDate(documentInput.expiresAt, "expiry"),
    };
    if (requestedStatus === "SUBMITTED" && !documentNumber && !documentUrl) {
      throw new PropertyOnboardingError(
        "Submitted documents must include a document number or a document URL.",
        400,
      );
    }
    if (content.issuedAt && content.expiresAt && content.expiresAt.getTime() <= content.issuedAt.getTime()) {
      throw new PropertyOnboardingError("Document expiry date must be after the issue date.", 400);
    }

    const contentChanged = existing ? !sameDocumentContent(existing, content) : true;
    const keepVerification = existing?.status === "VERIFIED" && !contentChanged;
    const nextStatus: PropertyDocumentStatus = requestedStatus === "NOT_APPLICABLE"
      ? "NOT_APPLICABLE"
      : keepVerification
        ? "VERIFIED"
        : requestedStatus;
    const now = new Date();
    const update = {
      ...content,
      status: nextStatus,
      submittedAt: nextStatus === "PENDING" ? null : now,
      verifiedAt: keepVerification ? existing?.verifiedAt ?? null : null,
      rejectionReason: null,
    };
    await db.propertyDocument.upsert({
      where: { propertyId_type: { propertyId, type } },
      create: { propertyId, type, ...update },
      update,
    });

    if (type === "ICT_DGT" && nextStatus === "SUBMITTED" && !keepVerification) {
      propertyData.ictVerificationStatus = "PENDING";
      propertyData.ictVerifiedAt = null;
    }
  }

  if (input.declarationAccepted !== undefined) {
    if (typeof input.declarationAccepted !== "boolean") {
      throw new PropertyOnboardingError("declarationAccepted must be a boolean.", 400);
    }
    propertyData.swornDeclarationAcceptedAt = input.declarationAccepted ? new Date() : null;
    propertyData.swornDeclarationVersion = input.declarationAccepted ? SWORN_DECLARATION_VERSION : null;
  }

  try {
    if (input.accessibilityFeatures !== undefined) {
      propertyData.accessibilityFeatures = normalizeAccessibilityFeatures(input.accessibilityFeatures);
    }
    if (input.accessibilityNotes !== undefined) {
      propertyData.accessibilityNotes = normalizeAccessibilityNotes(input.accessibilityNotes);
    }
  } catch (error) {
    throw new PropertyOnboardingError(
      error instanceof Error ? error.message : "Invalid accessibility fields.",
      400,
    );
  }

  if (Object.keys(propertyData).length > 0) {
    await db.property.update({ where: { id: property.id }, data: propertyData });
  }

  return getHostPropertyOnboarding(hostId, propertyId, deps);
}

export async function reviewPropertyOnboarding(
  reviewerRole: string,
  propertyId: string,
  input: ReviewPropertyOnboardingInput,
  deps?: PropertyOnboardingDeps,
): Promise<HostPropertyOnboardingDto> {
  if (reviewerRole !== "ADMIN_MEDIATOR") {
    throw new PropertyOnboardingError("Mediator role required.", 403);
  }
  const db = await getDb(deps);
  const property = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!property) throw new PropertyOnboardingError("Property not found.", 404);

  const existingDocuments = new Map<PropertyDocumentType, OnboardingDocumentSnapshot>();
  for (const document of property.documents ?? []) {
    if (document && typeof document.type === "string" && isDocumentType(document.type)) {
      existingDocuments.set(document.type, document);
    }
  }

  const rawDocuments = input.documents;
  if (rawDocuments !== undefined && !Array.isArray(rawDocuments)) {
    throw new PropertyOnboardingError("documents must be an array.", 400);
  }

  let reviewedIctStatus: IctVerificationStatus | null = null;
  for (const raw of Array.isArray(rawDocuments) ? rawDocuments : []) {
    const documentInput = parseDocumentInput(raw);
    if (!isDocumentType(documentInput.type)) {
      throw new PropertyOnboardingError("Invalid property document type.", 400);
    }
    const type = documentInput.type;
    const existing = existingDocuments.get(type);
    if (!existing) throw new PropertyOnboardingError("Property document not found.", 404);
    const status = documentInput.status;
    if (status !== "VERIFIED" && status !== "REJECTED" && status !== "EXPIRED") {
      throw new PropertyOnboardingError("Review status must be VERIFIED, REJECTED, or EXPIRED.", 400);
    }
    if (status === "VERIFIED" && !cleanText(existing.documentNumber) && !cleanText(existing.documentUrl)) {
      throw new PropertyOnboardingError("Cannot verify a document without a number or URL.", 400);
    }
    if (type === "ICT_DGT") {
      reviewedIctStatus = status === "VERIFIED" ? "VERIFIED" : status === "REJECTED" ? "REJECTED" : "PENDING";
    }
    const rejectionReason = status === "REJECTED"
      ? cleanText(documentInput.rejectionReason) ?? "Document rejected by platform review."
      : null;
    await db.propertyDocument.upsert({
      where: { propertyId_type: { propertyId, type } },
      create: {
        propertyId,
        type,
        status,
        documentNumber: existing.documentNumber ?? null,
        documentUrl: existing.documentUrl ?? null,
        issuedAt: existing.issuedAt ?? null,
        expiresAt: existing.expiresAt ?? null,
        submittedAt: existing.submittedAt ?? null,
        verifiedAt: status === "VERIFIED" ? new Date() : null,
        rejectionReason,
      },
      update: {
        status,
        verifiedAt: status === "VERIFIED" ? new Date() : null,
        rejectionReason,
      },
    });
  }

  const propertyData: Record<string, unknown> = {};
  if (input.ictVerificationStatus !== undefined) {
    if (!isIctStatus(input.ictVerificationStatus)) {
      throw new PropertyOnboardingError("Invalid ICT verification status.", 400);
    }
    propertyData.ictVerificationStatus = input.ictVerificationStatus;
    propertyData.ictVerifiedAt = input.ictVerificationStatus === "VERIFIED" ? new Date() : null;
  } else if (reviewedIctStatus !== null) {
    propertyData.ictVerificationStatus = reviewedIctStatus;
    propertyData.ictVerifiedAt = reviewedIctStatus === "VERIFIED" ? new Date() : null;
  }
  if (Object.keys(propertyData).length > 0) {
    await db.property.update({ where: { id: propertyId }, data: propertyData });
  }

  const updated = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!updated) throw new PropertyOnboardingError("Property not found.", 404);
  return toDto(updated);
}
