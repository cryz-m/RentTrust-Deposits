/**
 * Shared Costa Rica host-onboarding vocabulary and readiness rules.
 *
 * This module is intentionally dependency-free so it can be used by server
 * services, API routes, tests and client components without pulling Prisma in.
 */

export const PROPERTY_DOCUMENT_TYPES = [
  "ICT_DGT",
  "MUNICIPAL_PATENT",
  "LAND_USE",
  "HEALTH",
  "FIRE",
  "CONDO",
] as const;

export type PropertyDocumentType = (typeof PROPERTY_DOCUMENT_TYPES)[number];

export const PROPERTY_DOCUMENT_STATUSES = [
  "PENDING",
  "SUBMITTED",
  "VERIFIED",
  "REJECTED",
  "EXPIRED",
  "NOT_APPLICABLE",
] as const;

export type PropertyDocumentStatus = (typeof PROPERTY_DOCUMENT_STATUSES)[number];

export const ICT_VERIFICATION_STATUSES = [
  "NOT_SUBMITTED",
  "PENDING",
  "VERIFIED",
  "REJECTED",
] as const;

export type IctVerificationStatus = (typeof ICT_VERIFICATION_STATUSES)[number];

export const STAY_REVIEW_STATUSES = [
  "NOT_REQUIRED",
  "PENDING_REVIEW",
  "APPROVED",
  "REJECTED",
] as const;

export type StayReviewStatus = (typeof STAY_REVIEW_STATUSES)[number];

/**
 * Minimum documents required before a host can generate a deposit link.
 * Condominium rules are conditional, so CONDO is not part of the minimum.
 */
export const REQUIRED_PROPERTY_DOCUMENT_TYPES = [
  "ICT_DGT",
  "MUNICIPAL_PATENT",
  "LAND_USE",
  "HEALTH",
  "FIRE",
] as const satisfies readonly PropertyDocumentType[];

export const SWORN_DECLARATION_VERSION = "2026-12-cr-host-onboarding-v1";

export const PROPERTY_DOCUMENT_LABELS: Record<PropertyDocumentType, string> = {
  ICT_DGT: "Registro ICT/DGT",
  MUNICIPAL_PATENT: "Patente municipal",
  LAND_USE: "Uso de suelo",
  HEALTH: "Permiso sanitario (salud)",
  FIRE: "Permiso de bomberos",
  CONDO: "Reglamento de condominio",
};

export const ICT_VERIFICATION_LABELS: Record<IctVerificationStatus, string> = {
  NOT_SUBMITTED: "Sin enviar",
  PENDING: "En revisión",
  VERIFIED: "Verificado",
  REJECTED: "Rechazado",
};

export interface OnboardingDocumentSnapshot {
  type: string;
  status?: string | null;
  documentNumber?: string | null;
  documentUrl?: string | null;
  issuedAt?: Date | string | null;
  expiresAt?: Date | string | null;
  submittedAt?: Date | string | null;
  verifiedAt?: Date | string | null;
  rejectionReason?: string | null;
}

export interface OnboardingPropertySnapshot {
  ictVerificationStatus?: string | null;
  ictVerifiedAt?: Date | string | null;
  swornDeclarationAcceptedAt?: Date | string | null;
  swornDeclarationVersion?: string | null;
  accessibilityFeatures?: string[] | null;
  accessibilityNotes?: string | null;
  documents?: OnboardingDocumentSnapshot[] | null;
}

export interface OnboardingDocumentView {
  type: PropertyDocumentType;
  status: PropertyDocumentStatus | "MISSING";
  required: boolean;
  satisfied: boolean;
  hasEvidence: boolean;
  expired: boolean;
  documentNumber: string | null;
  documentUrl: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  blockers: string[];
}

export interface OnboardingReadiness {
  ready: boolean;
  requiredDocuments: PropertyDocumentType[];
  missingDocuments: PropertyDocumentType[];
  documents: OnboardingDocumentView[];
  declarationAccepted: boolean;
  ictVerificationStatus: IctVerificationStatus;
  ictVerificationVerified: boolean;
  blockers: string[];
}

const isDocumentType = (value: string): value is PropertyDocumentType =>
  (PROPERTY_DOCUMENT_TYPES as readonly string[]).includes(value);

const isDocumentStatus = (value: string): value is PropertyDocumentStatus =>
  (PROPERTY_DOCUMENT_STATUSES as readonly string[]).includes(value);

export const isRequiredDocument = (type: PropertyDocumentType): boolean =>
  (REQUIRED_PROPERTY_DOCUMENT_TYPES as readonly string[]).includes(type);

const toDate = (value: Date | string | null | undefined): Date | null => {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const toIso = (value: Date | string | null | undefined): string | null => toDate(value)?.toISOString() ?? null;

const cleanText = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * Evaluate the minimum onboarding gate for a property.
 *
 * Required documents are satisfied when they have been submitted (or verified)
 * with a document number or URL and are not expired. A submitted ICT/DGT
 * registration may still be PENDING platform verification; rejected or
 * missing ICT verification blocks the gate.
 */
export function evaluatePropertyOnboarding(
  property: OnboardingPropertySnapshot,
  now: Date = new Date(),
): OnboardingReadiness {
  const rawDocuments = Array.isArray(property.documents) ? property.documents : [];
  const documentByType = new Map<PropertyDocumentType, OnboardingDocumentSnapshot>();
  for (const raw of rawDocuments) {
    if (!raw || typeof raw.type !== "string" || !isDocumentType(raw.type)) continue;
    documentByType.set(raw.type, raw);
  }

  const blockers: string[] = [];
  const views: OnboardingDocumentView[] = [];
  const missingDocuments: PropertyDocumentType[] = [];

  for (const type of PROPERTY_DOCUMENT_TYPES) {
    const document = documentByType.get(type);
    const required = isRequiredDocument(type);
    const label = PROPERTY_DOCUMENT_LABELS[type];
    const status: PropertyDocumentStatus | "MISSING" =
      document && typeof document.status === "string" && isDocumentStatus(document.status)
        ? document.status
        : document
          ? "PENDING"
          : "MISSING";
    const documentNumber = cleanText(document?.documentNumber);
    const documentUrl = cleanText(document?.documentUrl);
    const hasEvidence = Boolean(documentNumber || documentUrl);
    const expiresAt = document?.expiresAt ?? null;
    const expired = (() => {
      const parsed = toDate(expiresAt);
      return parsed ? parsed.getTime() <= now.getTime() : false;
    })();
    const satisfied =
      (status === "SUBMITTED" || status === "VERIFIED") && hasEvidence && !expired;
    const documentBlockers: string[] = [];

    if (required && !satisfied) {
      missingDocuments.push(type);
      if (!document) {
        documentBlockers.push(`Falta registrar el documento: ${label}.`);
      } else if (status === "REJECTED") {
        documentBlockers.push(`El documento ${label} fue rechazado.`);
      } else if (status === "EXPIRED" || expired) {
        documentBlockers.push(`El documento ${label} está vencido.`);
      } else if (status === "NOT_APPLICABLE") {
        documentBlockers.push(`El documento ${label} es obligatorio y no puede marcarse como no aplicable.`);
      } else if (status === "PENDING") {
        documentBlockers.push(`El documento ${label} está pendiente de envío.`);
      } else {
        documentBlockers.push(`El documento ${label} no tiene número ni archivo adjunto.`);
      }
      blockers.push(...documentBlockers);
    }

    views.push({
      type,
      status,
      required,
      satisfied,
      hasEvidence,
      expired,
      documentNumber,
      documentUrl,
      issuedAt: toIso(document?.issuedAt),
      expiresAt: toIso(expiresAt),
      submittedAt: toIso(document?.submittedAt),
      verifiedAt: toIso(document?.verifiedAt),
      rejectionReason: cleanText(document?.rejectionReason),
      blockers: documentBlockers,
    });
  }

  const declarationAccepted = toDate(property.swornDeclarationAcceptedAt) !== null;
  const rawIctStatus = typeof property.ictVerificationStatus === "string" ? property.ictVerificationStatus : "NOT_SUBMITTED";
  const ictVerificationStatus: IctVerificationStatus = (ICT_VERIFICATION_STATUSES as readonly string[]).includes(rawIctStatus)
    ? (rawIctStatus as IctVerificationStatus)
    : "NOT_SUBMITTED";

  if (!declarationAccepted) {
    blockers.unshift("Debe aceptar la declaración jurada de cumplimiento.");
  }

  if (ictVerificationStatus === "NOT_SUBMITTED") {
    blockers.push("El registro ICT/DGT no ha sido enviado para verificación.");
  } else if (ictVerificationStatus === "REJECTED") {
    blockers.push("La verificación ICT/DGT fue rechazada.");
  }

  return {
    ready: blockers.length === 0,
    requiredDocuments: [...REQUIRED_PROPERTY_DOCUMENT_TYPES],
    missingDocuments,
    documents: views,
    declarationAccepted,
    ictVerificationStatus,
    ictVerificationVerified: ictVerificationStatus === "VERIFIED",
    blockers,
  };
}

export function formatOnboardingBlockers(readiness: OnboardingReadiness): string {
  return readiness.blockers.join(" ");
}

export const MAX_ACCESSIBILITY_FEATURES = 20;
export const MAX_ACCESSIBILITY_FEATURE_LENGTH = 80;
export const MAX_ACCESSIBILITY_NOTES_LENGTH = 1000;

export function normalizeAccessibilityFeatures(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new TypeError("accessibilityFeatures must be an array of strings.");
  const features = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.slice(0, MAX_ACCESSIBILITY_FEATURE_LENGTH));
  return Array.from(new Set(features)).slice(0, MAX_ACCESSIBILITY_FEATURES);
}

export function normalizeAccessibilityNotes(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new TypeError("accessibilityNotes must be a string.");
  const notes = value.trim();
  if (notes.length > MAX_ACCESSIBILITY_NOTES_LENGTH) {
    throw new RangeError(`accessibilityNotes must be at most ${MAX_ACCESSIBILITY_NOTES_LENGTH} characters.`);
  }
  return notes || null;
}

