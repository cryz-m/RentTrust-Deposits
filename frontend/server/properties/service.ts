import {
  evaluatePropertyOnboarding,
  normalizeAccessibilityFeatures,
  normalizeAccessibilityNotes,
  type IctVerificationStatus,
  type OnboardingDocumentView,
  type OnboardingReadiness,
  type PropertyDocumentType,
} from "../../lib/property-onboarding.ts";

export const PROPERTY_TYPES = ["HOTEL", "AIRBNB", "VACATION_RENTAL", "OTHER"] as const;
export const PROPERTY_CURRENCIES = ["USD", "CRC", "USDC"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type PropertyCurrency = (typeof PROPERTY_CURRENCIES)[number];
export interface PropertyMetadata { summary?: string; photoUrl?: string; coveredConcepts?: string[]; masterItemPhotos?: string[]; galleryPhotos?: string[]; }

export interface PropertyDocumentSummary {
  type: PropertyDocumentType;
  status: string;
  documentNumber: string | null;
  documentUrl: string | null;
  expiresAt: string | null;
  verifiedAt: string | null;
}

export interface PropertyRecord {
  id: string; hostId: string; name: string; type: PropertyType; description: string | null; address: string | null;
  countryCode: string; currency: string; defaultDepositAmount: unknown; reviewWindowHours: number;
  arrivalEvidenceWindowHours: number; isActive: boolean; isPublic?: boolean;
  ictVerificationStatus?: IctVerificationStatus | string | null; ictVerifiedAt?: Date | string | null;
  swornDeclarationAcceptedAt?: Date | string | null; swornDeclarationVersion?: string | null;
  accessibilityFeatures?: string[] | null; accessibilityNotes?: string | null;
  documents?: Array<{ type: string; status: string; documentNumber?: string | null; documentUrl?: string | null; expiresAt?: Date | string | null; verifiedAt?: Date | string | null }> | null;
  createdAt?: Date | string; updatedAt?: Date | string;
}
export interface PropertyDto extends Omit<PropertyRecord, "defaultDepositAmount"> {
  defaultDepositAmount: number | null; metadata: PropertyMetadata;
  accessibilityFeatures: string[]; accessibilityNotes: string | null;
  ictVerificationStatus: IctVerificationStatus; ictVerifiedAt: string | null;
  swornDeclarationAcceptedAt: string | null; swornDeclarationVersion: string | null;
  documents: OnboardingDocumentView[]; onboarding: OnboardingReadiness;
}
export interface CreatePropertyInput {
  name?: unknown; type?: unknown; description?: string | null; metadata?: PropertyMetadata; address?: string | null;
  countryCode?: string; currency?: unknown; defaultDepositAmount?: unknown; reviewWindowHours?: unknown; arrivalEvidenceWindowHours?: unknown;
  accessibilityFeatures?: unknown; accessibilityNotes?: unknown;
}
export interface UpdatePropertyInput extends CreatePropertyInput { isActive?: boolean; isPublic?: unknown; }
export interface PropertyDeps { db?: { property: {
  findMany(args: { where: { hostId: string; isActive: boolean }; orderBy: { createdAt: "desc" }; include?: { documents: true } }): Promise<PropertyRecord[]>;
  findUnique(args: { where: { id: string }; include?: { documents: true } }): Promise<PropertyRecord | null>;
  create(args: { data: Record<string, unknown> }): Promise<PropertyRecord>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<PropertyRecord>;
}; }; }

export class PropertyServiceError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.name = "PropertyServiceError"; this.status = status; }
}
export function getPropertyErrorStatus(error: unknown): { status: number; message: string } {
  return error instanceof PropertyServiceError
    ? { status: error.status, message: error.message }
    : { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}
export const getDefaultReviewWindowHours = (type: PropertyType): number => (type === "HOTEL" ? 12 : type === "AIRBNB" ? 48 : 24);

function normalizeMetadata(raw: Record<string, unknown>): PropertyMetadata {
  const clean = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean) : []);
  const meta: PropertyMetadata = {};
  if (typeof raw.summary === "string" && raw.summary.trim()) meta.summary = raw.summary.trim();
  if (typeof raw.photoUrl === "string" && raw.photoUrl.trim()) meta.photoUrl = raw.photoUrl.trim();
  const concepts = clean(raw.coveredConcepts);
  if (concepts.length > 0) meta.coveredConcepts = concepts;
  const photos = clean(raw.masterItemPhotos);
  if (photos.length > 0) meta.masterItemPhotos = photos;
  const gallery = clean(raw.galleryPhotos);
  if (gallery.length > 0) meta.galleryPhotos = gallery;
  return meta;
}

export function serializePropertyDescription(meta: PropertyMetadata | string | null | undefined): string | null {
  if (meta == null) return null;
  if (typeof meta === "string") return meta.trim() || null;
  const normalized = normalizeMetadata(meta as Record<string, unknown>);
  return Object.keys(normalized).length > 0 ? JSON.stringify(normalized) : null;
}

export function parsePropertyDescription(raw: string | null | undefined): PropertyMetadata {
  const trimmed = raw?.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return normalizeMetadata(parsed as Record<string, unknown>);
    } catch { return { summary: trimmed }; }
  }
  return { summary: trimmed };
}

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const toDto = (r: PropertyRecord): PropertyDto => {
  const onboarding = evaluatePropertyOnboarding(r);
  return {
    ...r,
    defaultDepositAmount: r.defaultDepositAmount == null ? null : Number(r.defaultDepositAmount),
    metadata: parsePropertyDescription(r.description),
    accessibilityFeatures: Array.isArray(r.accessibilityFeatures) ? r.accessibilityFeatures : [],
    accessibilityNotes: r.accessibilityNotes ?? null,
    ictVerificationStatus: onboarding.ictVerificationStatus,
    ictVerifiedAt: toIso(r.ictVerifiedAt),
    swornDeclarationAcceptedAt: toIso(r.swornDeclarationAcceptedAt),
    swornDeclarationVersion: r.swornDeclarationVersion ?? null,
    documents: onboarding.documents,
    onboarding,
  };
};

async function getDb(deps?: PropertyDeps) {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<PropertyDeps["db"]>);
}

function parseName(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new PropertyServiceError("Property name is required.", 400);
  return v.trim();
}
function parseType(v: unknown): PropertyType {
  if (typeof v !== "string" || !PROPERTY_TYPES.includes(v as PropertyType)) throw new PropertyServiceError("Invalid property type.", 400);
  return v as PropertyType;
}
function parseCurrency(v: unknown): PropertyCurrency {
  if (typeof v !== "string" || !PROPERTY_CURRENCIES.includes(v as PropertyCurrency)) throw new PropertyServiceError("Currency must be USD, CRC, or USDC.", 400);
  return v as PropertyCurrency;
}
function parseDepositAmount(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new PropertyServiceError("Default deposit amount must be 0 or greater.", 400);
  return n;
}
function parseReviewWindowHours(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 168) throw new PropertyServiceError("Review window hours must be between 1 and 168.", 400);
  return n;
}
function parseAccessibilityFeaturesInput(v: unknown): string[] {
  try {
    return normalizeAccessibilityFeatures(v);
  } catch (error) {
    throw new PropertyServiceError(error instanceof Error ? error.message : "Invalid accessibility features.", 400);
  }
}
function parseAccessibilityNotesInput(v: unknown): string | null {
  try {
    return normalizeAccessibilityNotes(v);
  } catch (error) {
    throw new PropertyServiceError(error instanceof Error ? error.message : "Invalid accessibility notes.", 400);
  }
}

export async function listHostProperties(hostId: string, deps?: PropertyDeps): Promise<PropertyDto[]> {
  const db = await getDb(deps);
  return (await db.property.findMany({
    where: { hostId, isActive: true },
    orderBy: { createdAt: "desc" },
    include: { documents: true },
  })).map(toDto);
}

export async function createHostProperty(hostId: string, input: CreatePropertyInput, deps?: PropertyDeps): Promise<PropertyDto> {
  const type = parseType(input.type);
  const db = await getDb(deps);
  const created = await db.property.create({
    data: {
      hostId, name: parseName(input.name), type,
      description: input.metadata !== undefined ? serializePropertyDescription(input.metadata) : serializePropertyDescription(input.description),
      address: typeof input.address === "string" ? input.address.trim() || null : null,
      countryCode: typeof input.countryCode === "string" && input.countryCode.trim() ? input.countryCode.trim().toUpperCase() : "CR",
      currency: input.currency === undefined ? "USDC" : parseCurrency(input.currency),
      defaultDepositAmount: parseDepositAmount(input.defaultDepositAmount),
      reviewWindowHours: input.reviewWindowHours === undefined ? getDefaultReviewWindowHours(type) : parseReviewWindowHours(input.reviewWindowHours),
      arrivalEvidenceWindowHours: typeof input.arrivalEvidenceWindowHours === "number" ? input.arrivalEvidenceWindowHours : 2,
      accessibilityFeatures: parseAccessibilityFeaturesInput(input.accessibilityFeatures),
      accessibilityNotes: parseAccessibilityNotesInput(input.accessibilityNotes),
    },
  });
  return toDto(created);
}

async function requireOwnedProperty(hostId: string, propertyId: string, deps?: PropertyDeps) {
  const db = await getDb(deps);
  const existing = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!existing) throw new PropertyServiceError("Property not found.", 404);
  if (existing.hostId !== hostId) throw new PropertyServiceError("You do not have permission to modify this property.", 403);
  return db;
}

export async function updateHostProperty(hostId: string, propertyId: string, input: UpdatePropertyInput, deps?: PropertyDeps): Promise<PropertyDto> {
  const db = await requireOwnedProperty(hostId, propertyId, deps);
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = parseName(input.name);
  if (input.type !== undefined) data.type = parseType(input.type);
  if (input.currency !== undefined) data.currency = parseCurrency(input.currency);
  if (input.defaultDepositAmount !== undefined) data.defaultDepositAmount = parseDepositAmount(input.defaultDepositAmount);
  if (input.reviewWindowHours !== undefined) data.reviewWindowHours = parseReviewWindowHours(input.reviewWindowHours);
  if (input.metadata !== undefined) data.description = serializePropertyDescription(input.metadata);
  else if (input.description !== undefined) data.description = serializePropertyDescription(input.description);
  if (input.address !== undefined) data.address = typeof input.address === "string" ? input.address.trim() || null : null;
  if (input.isPublic !== undefined) {
    if (typeof input.isPublic !== "boolean") throw new PropertyServiceError("isPublic must be a boolean.", 400);
    data.isPublic = input.isPublic;
  }
  if (typeof input.countryCode === "string" && input.countryCode.trim()) data.countryCode = input.countryCode.trim().toUpperCase();
  if (input.accessibilityFeatures !== undefined) data.accessibilityFeatures = parseAccessibilityFeaturesInput(input.accessibilityFeatures);
  if (input.accessibilityNotes !== undefined) data.accessibilityNotes = parseAccessibilityNotesInput(input.accessibilityNotes);
  if (typeof input.isActive === "boolean") data.isActive = input.isActive;
  const updated = await db.property.update({ where: { id: propertyId }, data });
  return toDto((await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } })) ?? updated);
}

export async function deactivateHostProperty(hostId: string, propertyId: string, deps?: PropertyDeps): Promise<PropertyDto> {
  const db = await requireOwnedProperty(hostId, propertyId, deps);
  const updated = await db.property.update({ where: { id: propertyId }, data: { isActive: false } });
  return toDto((await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } })) ?? updated);
}
