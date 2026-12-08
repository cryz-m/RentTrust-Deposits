import {
  KYC_DOCUMENT_TYPES,
  decryptKycDocumentId,
  encryptKycDocumentId,
  getKycDocumentLast4,
  getKycEncryptionKey,
  hashKycDocumentId,
  isValidKycDocumentId,
  maskKycDocumentId,
  normalizeKycDocumentId,
  type KycDocumentType,
} from "../../lib/kyc-crypto.ts";

export const KYC_ACTOR_ROLES = ["GUEST", "HOST", "ADMIN_MEDIATOR"] as const;
export const KYC_SOURCES = ["SELF_SERVICE", "PUBLIC_DEPOSIT_LINK", "LEGACY_NOTES_BACKFILL"] as const;
export const KYC_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export const DEFAULT_KYC_RETENTION_DAYS = 365;
export const MAX_KYC_RETENTION_DAYS = 3650;

export type KycActorRole = (typeof KYC_ACTOR_ROLES)[number];
export type KycSource = (typeof KYC_SOURCES)[number];
export type KycStatus = (typeof KYC_STATUSES)[number];

export interface KycCustomerRow {
  id: string;
  userId: string | null;
  email: string | null;
  documentType: KycDocumentType | null;
  documentIdCiphertext: string | null;
  documentIdHash: string | null;
  documentIdLast4: string | null;
  retentionUntil: Date | null;
  legalHold: boolean;
  legalHoldReason: string | null;
  legalHoldSetAt: Date | null;
  erasedAt: Date | null;
  createdAt: Date;
  updatedAt?: Date;
}

export interface KycVerificationRow {
  id: string;
  customerId: string;
  depositRequestId: string | null;
  status: KycStatus;
  source: KycSource;
  submittedById: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt?: Date;
}

export interface KycDepositRow {
  id: string;
  guestId: string | null;
  guestEmail: string;
  hostId?: string;
}

export interface KycDb {
  customer: {
    findUnique(args: { where: { id: string } }): Promise<KycCustomerRow | null>;
    findFirst(args: { where: Record<string, unknown>; orderBy?: Record<string, unknown> }): Promise<KycCustomerRow | null>;
    findMany(args: { where: Record<string, unknown>; take?: number; orderBy?: Record<string, unknown> }): Promise<KycCustomerRow[]>;
    create(args: { data: Record<string, unknown> }): Promise<KycCustomerRow>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<KycCustomerRow>;
  };
  kycVerification: {
    findUnique(args: { where: { id: string } }): Promise<KycVerificationRow | null>;
    findFirst(args: { where: Record<string, unknown>; orderBy?: Record<string, unknown> }): Promise<KycVerificationRow | null>;
    findMany(args: { where: Record<string, unknown>; take?: number; orderBy?: Record<string, unknown> }): Promise<KycVerificationRow[]>;
    create(args: { data: Record<string, unknown> }): Promise<KycVerificationRow>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<KycVerificationRow>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
  auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  depositRequest?: {
    findUnique(args: { where: { id: string } }): Promise<KycDepositRow | null>;
  };
}

export interface KycDeps {
  db?: KycDb;
}

export class KycError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "KycError";
    this.status = status;
  }
}

export function getKycErrorStatus(error: unknown): { status: number; message: string } {
  return error instanceof KycError
    ? { status: error.status, message: error.message }
    : { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}

export interface PublicKycCustomer {
  id: string;
  userId: string | null;
  email: string | null;
  documentType: KycDocumentType | null;
  documentIdLast4: string | null;
  maskedDocumentId: string | null;
  retentionUntil: Date | null;
  legalHold: boolean;
  legalHoldReason: string | null;
  legalHoldSetAt: Date | null;
  erasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date | null;
}

export function toPublicKycCustomer(customer: KycCustomerRow): PublicKycCustomer {
  return {
    id: customer.id,
    userId: customer.userId,
    email: customer.email,
    documentType: customer.documentType,
    documentIdLast4: customer.documentIdLast4,
    maskedDocumentId: maskKycDocumentId(customer.documentIdLast4),
    retentionUntil: customer.retentionUntil,
    legalHold: customer.legalHold,
    legalHoldReason: customer.legalHoldReason,
    legalHoldSetAt: customer.legalHoldSetAt,
    erasedAt: customer.erasedAt,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt ?? null,
  };
}

async function getDb(deps?: KycDeps): Promise<KycDb> {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as KycDb);
}

const normalizeEmail = (value: string | null | undefined) => (typeof value === "string" ? value.trim().toLowerCase() : "");

function assertActor(actorId: string | null | undefined, actorRole: KycActorRole | null | undefined): asserts actorId is string {
  if (!actorId || !actorRole || !KYC_ACTOR_ROLES.includes(actorRole)) throw new KycError("Authentication required.", 401);
}

function requireAdmin(actorRole: KycActorRole | null | undefined): void {
  if (actorRole !== "ADMIN_MEDIATOR") throw new KycError("Mediator role required.", 403);
}

function assertDocumentType(value: unknown): KycDocumentType {
  if (value === undefined || value === null || value === "") return "OTHER";
  if (typeof value !== "string" || !KYC_DOCUMENT_TYPES.includes(value as KycDocumentType)) {
    throw new KycError("Invalid KYC document type.", 400);
  }
  return value as KycDocumentType;
}

function assertDocumentId(value: unknown): string {
  if (typeof value !== "string") throw new KycError("Document ID is required.", 400);
  const normalized = normalizeKycDocumentId(value);
  if (!isValidKycDocumentId(normalized)) throw new KycError("Document ID must contain between 5 and 32 letters or digits.", 400);
  return normalized;
}

export function getKycRetentionDays(value: string | undefined = process.env.KYC_RETENTION_DAYS): number {
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= MAX_KYC_RETENTION_DAYS ? days : DEFAULT_KYC_RETENTION_DAYS;
}

export function calculateKycRetentionUntil(now: Date, retentionDays = getKycRetentionDays()): Date {
  return new Date(now.getTime() + retentionDays * 86_400_000);
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export async function saveCustomerIdentity(
  input: {
    db: KycDb;
    userId?: string | null;
    email?: string | null;
    documentType: KycDocumentType;
    documentId: string;
    now?: Date;
    retentionDays?: number;
  },
): Promise<{ customer: KycCustomerRow; normalizedDocumentId: string }> {
  const normalizedDocumentId = assertDocumentId(input.documentId);
  const email = normalizeEmail(input.email) || null;
  const userId = input.userId?.trim() || null;
  if (!userId && !email) throw new KycError("A user or email is required to store KYC data.", 400);

  const now = input.now ?? new Date();
  const retentionUntil = calculateKycRetentionUntil(now, input.retentionDays ?? getKycRetentionDays());
  const key = getKycEncryptionKey();
  const documentIdHash = hashKycDocumentId(normalizedDocumentId, key);
  const documentIdLast4 = getKycDocumentLast4(normalizedDocumentId);

  let existing = userId ? await input.db.customer.findFirst({ where: { userId } }) : null;
  if (!existing && email) existing = await input.db.customer.findFirst({ where: { email } });

  const fullData = {
    ...(userId ? { userId } : {}),
    email,
    documentType: input.documentType,
    documentIdCiphertext: encryptKycDocumentId(normalizedDocumentId, key),
    documentIdHash,
    documentIdLast4,
    retentionUntil,
    erasedAt: null,
  };

  try {
    if (!existing) {
      const customer = await input.db.customer.create({ data: fullData });
      return { customer, normalizedDocumentId };
    }
    if (existing.userId && userId && existing.userId !== userId) {
      throw new KycError("KYC record is already linked to another user.", 409);
    }
    // A Customer under legal hold cannot have identity columns rewritten (including
    // re-encrypting documentIdCiphertext with a fresh IV). If the submitted identity
    // matches the stored record, only update operational fields.
    const nextUserId = userId ?? existing.userId;
    const identityUnchanged =
      nextUserId === existing.userId &&
      email === existing.email &&
      input.documentType === existing.documentType &&
      documentIdHash === existing.documentIdHash &&
      documentIdLast4 === existing.documentIdLast4 &&
      existing.documentIdCiphertext !== null;
    const updateData =
      existing.legalHold && identityUnchanged
        ? { retentionUntil, erasedAt: null }
        : fullData;
    const customer = await input.db.customer.update({ where: { id: existing.id }, data: updateData });
    return { customer, normalizedDocumentId };
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new KycError("This document is already linked to another KYC record.", 409);
    throw error;
  }
}

export interface SubmitKycInput {
  actorId?: string | null;
  actorRole?: KycActorRole | null;
  actorEmail?: string | null;
  documentType?: unknown;
  documentId: unknown;
  depositRequestId?: string | null;
  source?: KycSource;
  now?: Date;
}

function assertDepositAccess(
  deposit: KycDepositRow,
  source: KycSource,
  actorId: string | null,
  actorEmail: string,
): void {
  const depositEmail = normalizeEmail(deposit.guestEmail);
  if (source === "PUBLIC_DEPOSIT_LINK") {
    if (depositEmail && depositEmail === actorEmail) return;
    throw new KycError("Forbidden.", 403);
  }
  if (actorId && deposit.guestId === actorId) return;
  if (depositEmail && depositEmail === actorEmail) return;
  throw new KycError("Forbidden.", 403);
}

export async function submitKycDocument(input: SubmitKycInput, deps?: KycDeps) {
  const source = input.source ?? "SELF_SERVICE";
  if (!KYC_SOURCES.includes(source) || source === "LEGACY_NOTES_BACKFILL") throw new KycError("Invalid KYC submission source.", 400);
  if (source === "SELF_SERVICE") assertActor(input.actorId, input.actorRole);

  const documentType = assertDocumentType(input.documentType);
  const documentId = assertDocumentId(input.documentId);
  const actorId = input.actorId?.trim() || null;
  const actorEmail = normalizeEmail(input.actorEmail);
  const depositRequestId = input.depositRequestId?.trim() || null;
  const db = await getDb(deps);
  const now = input.now ?? new Date();

  let deposit: KycDepositRow | null = null;
  if (depositRequestId) {
    if (!db.depositRequest) throw new KycError("Deposit lookup is unavailable.", 500);
    deposit = await db.depositRequest.findUnique({ where: { id: depositRequestId } });
    if (!deposit) throw new KycError("Deposit request not found.", 404);
    assertDepositAccess(deposit, source, actorId, actorEmail);
  }
  if (source === "PUBLIC_DEPOSIT_LINK" && !deposit) throw new KycError("A deposit request is required for public KYC submissions.", 400);

  const email = normalizeEmail(deposit?.guestEmail) || actorEmail;
  if (!email) throw new KycError("KYC submission requires an email address.", 400);
  const userId = deposit?.guestId && deposit.guestId === actorId ? deposit.guestId : source === "SELF_SERVICE" ? actorId : deposit?.guestId ?? null;

  const { customer } = await saveCustomerIdentity({
    db,
    userId,
    email,
    documentType,
    documentId,
    now,
  });

  const verification = await db.kycVerification.create({
    data: {
      customerId: customer.id,
      depositRequestId: deposit?.id ?? null,
      status: "PENDING",
      source,
      submittedById: actorId,
    },
  });

  await db.auditEvent.create({
    data: {
      depositRequestId: deposit?.id ?? null,
      actorId,
      actorRole: input.actorRole ?? null,
      eventType: "KYC_SUBMITTED",
      metadata: {
        customerId: customer.id,
        verificationId: verification.id,
        documentType,
        source,
      },
    },
  });

  return {
    customer: toPublicKycCustomer(customer),
    verification,
    maskedDocumentId: maskKycDocumentId(customer.documentIdLast4),
  };
}

export interface GetKycInput {
  customerId: string;
  actorId: string;
  actorRole: KycActorRole;
  actorEmail?: string | null;
}

async function latestDepositRequestId(db: KycDb, customerId: string): Promise<string | null> {
  const verification = await db.kycVerification.findFirst({
    where: { customerId, depositRequestId: { not: null } },
    orderBy: { createdAt: "desc" },
  });
  return verification?.depositRequestId ?? null;
}

async function auditAccess(
  db: KycDb,
  input: {
    actorId: string | null;
    actorRole: KycActorRole | null;
    customerId: string;
    depositRequestId?: string | null;
    granted: boolean;
    revealed: boolean;
    reason?: string;
  },
): Promise<void> {
  await db.auditEvent.create({
    data: {
      depositRequestId: input.depositRequestId ?? null,
      actorId: input.actorId,
      actorRole: input.actorRole,
      eventType: input.granted ? "KYC_ACCESSED" : "KYC_ACCESS_DENIED",
      metadata: {
        customerId: input.customerId,
        revealed: input.revealed,
        reason: input.reason ?? null,
      },
    },
  });
}

export async function getKycRecord(input: GetKycInput, deps?: KycDeps) {
  assertActor(input.actorId, input.actorRole);
  const customerId = input.customerId?.trim();
  if (!customerId) throw new KycError("KYC record ID is required.", 400);
  const db = await getDb(deps);
  const customer = await db.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new KycError("KYC record not found.", 404);

  const isAdmin = input.actorRole === "ADMIN_MEDIATOR";
  const actorEmail = normalizeEmail(input.actorEmail);
  const isOwner =
    customer.userId === input.actorId ||
    (actorEmail !== "" && normalizeEmail(customer.email) === actorEmail);
  const depositRequestId = await latestDepositRequestId(db, customer.id);

  if (!isAdmin && !isOwner) {
    await auditAccess(db, {
      actorId: input.actorId,
      actorRole: input.actorRole,
      customerId: customer.id,
      depositRequestId,
      granted: false,
      revealed: false,
      reason: "ROLE",
    });
    throw new KycError("Forbidden.", 403);
  }

  const verifications = await db.kycVerification.findMany({
    where: { customerId: customer.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let documentId: string | null = null;
  if (isAdmin && !customer.erasedAt && customer.documentIdCiphertext) {
    try {
      documentId = decryptKycDocumentId(customer.documentIdCiphertext);
    } catch {
      await auditAccess(db, {
        actorId: input.actorId,
        actorRole: input.actorRole,
        customerId: customer.id,
        depositRequestId,
        granted: false,
        revealed: false,
        reason: "DECRYPT_FAILED",
      });
      throw new KycError("KYC document could not be decrypted.", 500);
    }
  }

  await auditAccess(db, {
    actorId: input.actorId,
    actorRole: input.actorRole,
    customerId: customer.id,
    depositRequestId,
    granted: true,
    revealed: documentId !== null,
  });

  return {
    customer: toPublicKycCustomer(customer),
    verifications,
    documentId,
    revealed: documentId !== null,
  };
}

async function eraseCustomerRecord(
  db: KycDb,
  customer: KycCustomerRow,
  options: {
    now: Date;
    actorId: string | null;
    actorRole: KycActorRole | null;
    reason: string | null;
    eventType: "KYC_ERASED" | "KYC_RETENTION_ERASED";
    depositRequestId?: string | null;
  },
): Promise<KycCustomerRow> {
  const updated = await db.customer.update({
    where: { id: customer.id },
    data: {
      email: null,
      documentType: null,
      documentIdCiphertext: null,
      documentIdHash: null,
      documentIdLast4: null,
      legalHold: false,
      legalHoldReason: null,
      legalHoldSetAt: null,
      erasedAt: options.now,
    },
  });
  await db.kycVerification.updateMany({ where: { customerId: customer.id }, data: { rejectionReason: null } });
  await db.auditEvent.create({
    data: {
      depositRequestId: options.depositRequestId ?? null,
      actorId: options.actorId,
      actorRole: options.actorRole,
      eventType: options.eventType,
      metadata: {
        customerId: customer.id,
        trigger: options.eventType === "KYC_RETENTION_ERASED" ? "RETENTION" : "MANUAL",
        reason: options.reason,
      },
    },
  });
  return updated;
}

export async function eraseKycRecord(
  input: {
    customerId: string;
    actorId: string;
    actorRole: KycActorRole;
    actorEmail?: string | null;
    reason?: string | null;
    now?: Date;
  },
  deps?: KycDeps,
) {
  assertActor(input.actorId, input.actorRole);
  const db = await getDb(deps);
  const customer = await db.customer.findUnique({ where: { id: input.customerId.trim() } });
  if (!customer) throw new KycError("KYC record not found.", 404);

  const isAdmin = input.actorRole === "ADMIN_MEDIATOR";
  const actorEmail = normalizeEmail(input.actorEmail);
  const isOwner =
    customer.userId === input.actorId ||
    (actorEmail !== "" && normalizeEmail(customer.email) === actorEmail);
  if (!isAdmin && !isOwner) throw new KycError("Forbidden.", 403);
  if (customer.legalHold) throw new KycError("KYC record is under legal hold and cannot be erased.", 409);
  if (customer.erasedAt) return { customer: toPublicKycCustomer(customer), erased: false };

  const updated = await eraseCustomerRecord(db, customer, {
    now: input.now ?? new Date(),
    actorId: input.actorId,
    actorRole: input.actorRole,
    reason: input.reason?.trim() || null,
    eventType: "KYC_ERASED",
    depositRequestId: await latestDepositRequestId(db, customer.id),
  });
  return { customer: toPublicKycCustomer(updated), erased: true };
}

export async function setKycLegalHold(
  input: {
    customerId: string;
    actorId: string;
    actorRole: KycActorRole;
    legalHold: boolean;
    reason?: string | null;
    now?: Date;
  },
  deps?: KycDeps,
) {
  assertActor(input.actorId, input.actorRole);
  requireAdmin(input.actorRole);
  if (typeof input.legalHold !== "boolean") throw new KycError("legalHold must be a boolean.", 400);
  const reason = input.reason?.trim() || "";
  if (input.legalHold && reason.length < 3) throw new KycError("A legal hold reason is required.", 400);

  const db = await getDb(deps);
  const customer = await db.customer.findUnique({ where: { id: input.customerId.trim() } });
  if (!customer) throw new KycError("KYC record not found.", 404);
  if (customer.erasedAt) throw new KycError("Erased KYC records cannot be put under legal hold.", 409);

  const now = input.now ?? new Date();
  const updated = await db.customer.update({
    where: { id: customer.id },
    data: {
      legalHold: input.legalHold,
      legalHoldReason: input.legalHold ? reason : null,
      legalHoldSetAt: input.legalHold ? now : null,
    },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: await latestDepositRequestId(db, customer.id),
      actorId: input.actorId,
      actorRole: input.actorRole,
      eventType: input.legalHold ? "KYC_LEGAL_HOLD_SET" : "KYC_LEGAL_HOLD_RELEASED",
      metadata: { customerId: customer.id, reason: input.legalHold ? reason : null },
    },
  });
  return { customer: toPublicKycCustomer(updated) };
}

export async function reviewKycVerification(
  input: {
    verificationId: string;
    actorId: string;
    actorRole: KycActorRole;
    status: "VERIFIED" | "REJECTED";
    rejectionReason?: string | null;
    now?: Date;
  },
  deps?: KycDeps,
) {
  assertActor(input.actorId, input.actorRole);
  requireAdmin(input.actorRole);
  if (input.status !== "VERIFIED" && input.status !== "REJECTED") throw new KycError("Invalid KYC review status.", 400);
  const rejectionReason = input.rejectionReason?.trim() || null;
  if (input.status === "REJECTED" && !rejectionReason) throw new KycError("A rejection reason is required.", 400);

  const db = await getDb(deps);
  const verification = await db.kycVerification.findUnique({ where: { id: input.verificationId.trim() } });
  if (!verification) throw new KycError("KYC verification not found.", 404);
  if (verification.status !== "PENDING") throw new KycError("Only pending KYC verifications can be reviewed.", 409);

  const customer = await db.customer.findUnique({ where: { id: verification.customerId } });
  if (!customer) throw new KycError("KYC record not found.", 404);
  if (customer.erasedAt) throw new KycError("Erased KYC records cannot be reviewed.", 409);

  const now = input.now ?? new Date();
  const updated = await db.kycVerification.update({
    where: { id: verification.id },
    data: {
      status: input.status,
      reviewedById: input.actorId,
      reviewedAt: now,
      rejectionReason,
    },
  });

  if (input.status === "VERIFIED") {
    const proposedRetention = calculateKycRetentionUntil(now);
    const retentionUntil =
      customer.retentionUntil && customer.retentionUntil.getTime() > proposedRetention.getTime()
        ? customer.retentionUntil
        : proposedRetention;
    await db.customer.update({ where: { id: customer.id }, data: { retentionUntil } });
  }

  await db.auditEvent.create({
    data: {
      depositRequestId: verification.depositRequestId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      eventType: input.status === "VERIFIED" ? "KYC_VERIFICATION_APPROVED" : "KYC_VERIFICATION_REJECTED",
      metadata: {
        customerId: customer.id,
        verificationId: verification.id,
        rejectionReason,
      },
    },
  });
  return { verification: updated };
}

export async function applyKycRetention(
  input: { now?: Date; limit?: number } = {},
  deps?: KycDeps,
) {
  const db = await getDb(deps);
  const now = input.now ?? new Date();
  const limit = Number.isInteger(input.limit) && input.limit! > 0 ? Math.min(input.limit!, 1000) : 100;
  const baseWhere = { retentionUntil: { lte: now }, erasedAt: null };

  const eligible = await db.customer.findMany({
    where: { ...baseWhere, legalHold: false },
    orderBy: { retentionUntil: "asc" },
    take: limit,
  });
  const held = await db.customer.findMany({
    where: { ...baseWhere, legalHold: true },
    orderBy: { retentionUntil: "asc" },
    take: 1000,
  });

  const errors: Array<{ customerId: string; message: string }> = [];
  let erased = 0;
  for (const customer of eligible) {
    try {
      await eraseCustomerRecord(db, customer, {
        now,
        actorId: null,
        actorRole: null,
        reason: "Retention period expired.",
        eventType: "KYC_RETENTION_ERASED",
      });
      erased += 1;
    } catch (error) {
      errors.push({ customerId: customer.id, message: error instanceof Error ? error.message : "Retention failed." });
    }
  }

  return { due: eligible.length + held.length, erased, held: held.length, errors };
}
