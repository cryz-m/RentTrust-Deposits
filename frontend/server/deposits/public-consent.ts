import { buildGuestInfoNotes, validateGuestInfoPayload } from "../../lib/deposit-ui.ts";
import {
  buildConsentRecord,
  formatConsentReceiptText,
  validateConsentVersionPayload,
  type ConsentMethod,
  type ConsentRecord,
} from "../../lib/legal-cr.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { SessionPayload } from "../auth/session.ts";
import { submitKycDocument, type KycDb } from "../kyc/service.ts";
import { isPublicSlugExpired } from "./public-link.ts";

export interface PublicConsentDepositRecord {
  id: string;
  publicSlug: string;
  status: string;
  publicSlugExpiresAt: Date | null;
  assignedMediatorId: string | null;
  guestId: string | null;
  guestEmail: string;
  guestName: string | null;
}

export interface PublicConsentSavedDeposit {
  id: string;
  publicSlug: string;
  guestName: string | null;
  guestEmail: string;
  status: string;
}

export interface PublicConsentTxDb {
  depositRequest: {
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
      select: { id: true; publicSlug: true; guestName: true; guestEmail: true; status: true };
    }): Promise<PublicConsentSavedDeposit>;
  };
  auditEvent: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
  customer: KycDb["customer"];
  kycVerification: KycDb["kycVerification"];
}

export interface PublicConsentDb extends PublicConsentTxDb {
  depositRequest: PublicConsentTxDb["depositRequest"] & {
    findUnique(args: { where: { publicSlug: string } }): Promise<PublicConsentDepositRecord | null>;
  };
  user?: {
    findUnique(args: {
      where: { id: string };
      select?: { emailVerifiedAt: boolean };
    }): Promise<{ emailVerifiedAt: Date | null } | null>;
  };
  $transaction?: <T>(fn: (tx: PublicConsentTxDb) => Promise<T>) => Promise<T>;
}

export interface ConsentReceipt extends ConsentRecord {
  auditEventId: string | null;
  depositId: string;
  publicSlug: string;
  guestName: string | null;
  guestEmail: string;
  receiptText: string;
}

export type PublicConsentResult =
  | { status: 200; body: { deposit: PublicConsentSavedDeposit; consentReceipt: ConsentReceipt } }
  | { status: 400 | 403 | 404 | 409; body: { error: string } };

export async function submitPublicGuestConsent(input: {
  slug: string;
  request: Request;
  body: unknown;
  session: SessionPayload | null;
  db: PublicConsentDb;
}): Promise<PublicConsentResult> {
  const slug = input.slug?.trim();
  if (!slug) return { status: 404, body: { error: "Deposit link not found." } };

  const record = await input.db.depositRequest.findUnique({ where: { publicSlug: slug } });
  if (!record || isPublicSlugExpired(record.publicSlugExpiresAt)) {
    return { status: 404, body: { error: "Deposit link not found." } };
  }

  const { session, db } = input;
  if (session?.role === "ADMIN_MEDIATOR" && !isAdminAssignedToCase(session.userId, record.assignedMediatorId)) {
    await db.auditEvent.create({
      data: {
        depositRequestId: record.id,
        actorId: session.userId,
        actorRole: "ADMIN_MEDIATOR",
        eventType: "ADMIN_DEPOSIT_ACCESS_DENIED",
        metadata: { route: "public_deposit_link" },
      },
    });
    return { status: 403, body: { error: "Forbidden." } };
  }

  if (record.status !== "PENDING_FUND") {
    return { status: 409, body: { error: "Deposit can no longer accept guest onboarding updates." } };
  }

  const parsed = validateGuestInfoPayload(input.body);
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };

  const versionParsed = validateConsentVersionPayload(input.body);
  if (!versionParsed.ok) return { status: 400, body: { error: versionParsed.error } };

  const { guestName, guestEmail, guestPhone, documentId, documentType } = parsed.data;
  const submittedEmail = guestEmail.trim().toLowerCase();

  if (record.guestId) {
    if (session?.role === "GUEST" && session.userId !== record.guestId) {
      return { status: 403, body: { error: "Forbidden." } };
    }
    if (record.guestEmail && submittedEmail !== record.guestEmail.trim().toLowerCase()) {
      return { status: 409, body: { error: "Guest email is locked after verification and cannot be changed." } };
    }
  }

  if (session?.role === "GUEST" && submittedEmail !== session.email.trim().toLowerCase()) {
    return { status: 403, body: { error: "Submitted email must match your verified session email." } };
  }

  let otpVerifiedAt = session?.otpVerifiedAt ?? null;
  if (session && !otpVerifiedAt && db.user) {
    const userRow = await db.user.findUnique({ where: { id: session.userId }, select: { emailVerifiedAt: true } });
    otpVerifiedAt = userRow?.emailVerifiedAt ? new Date(userRow.emailVerifiedAt).toISOString() : null;
  }

  const method: ConsentMethod = session
    ? session.role === "ADMIN_MEDIATOR"
      ? "ADMIN_ASSISTED"
      : "OTP_VERIFIED_PORTAL"
    : "PUBLIC_DEPOSIT_FORM";

  const consent = buildConsentRecord({
    request: input.request,
    termsVersion: versionParsed.data.termsVersion,
    termsHash: versionParsed.data.termsHash,
    privacyVersion: versionParsed.data.privacyVersion,
    privacyHash: versionParsed.data.privacyHash,
    consentScope: versionParsed.data.consentScope,
    userId: session?.userId ?? null,
    sessionId: session?.sessionId ?? null,
    otpVerifiedAt,
    method,
  });

  const notes = buildGuestInfoNotes({ guestPhone, documentId });
  const runWrites = async (tx: PublicConsentTxDb) => {
    const saved = await tx.depositRequest.update({
      where: { id: record.id },
      data: {
        guestName,
        guestEmail: submittedEmail,
        notes,
        ...(session?.role === "GUEST" && !record.guestId ? { guestId: session.userId } : {}),
      },
      select: { id: true, publicSlug: true, guestName: true, guestEmail: true, status: true },
    });

    if (documentId) {
      await submitKycDocument(
        {
          actorId: session?.userId ?? null,
          actorRole: session?.role ?? "GUEST",
          actorEmail: submittedEmail,
          documentType: documentType ?? "OTHER",
          documentId,
          depositRequestId: record.id,
          source: "PUBLIC_DEPOSIT_LINK",
        },
        { db: tx as unknown as KycDb },
      );
    }

    await tx.auditEvent.create({
      data: {
        depositRequestId: record.id,
        actorId: session?.userId ?? null,
        actorRole: session?.role ?? "GUEST",
        eventType: "GUEST_INFO_SUBMITTED",
        fromStatus: record.status,
        toStatus: record.status,
        metadata: {
          hasGuestName: Boolean(guestName),
          hasGuestPhone: Boolean(guestPhone),
          hasDocumentId: Boolean(documentId),
        },
      },
    });

    const termsAudit = await tx.auditEvent.create({
      data: {
        depositRequestId: record.id,
        actorId: session?.userId ?? null,
        actorRole: session?.role ?? "GUEST",
        eventType: "TERMS_ACCEPTED",
        fromStatus: record.status,
        toStatus: record.status,
        metadata: { ...consent },
      },
    });

    if (session?.role === "ADMIN_MEDIATOR") {
      await tx.auditEvent.create({
        data: {
          depositRequestId: record.id,
          actorId: session.userId,
          actorRole: session.role,
          eventType: "ADMIN_DEPOSIT_UPDATED",
          fromStatus: record.status,
          toStatus: record.status,
          metadata: { action: "guest_info_submitted" },
        },
      });
    }

    const auditEventId = (termsAudit as { id?: string } | undefined)?.id ?? null;
    return { saved, auditEventId };
  };

  const { saved, auditEventId } = db.$transaction ? await db.$transaction(runWrites) : await runWrites(db);
  const receiptText = formatConsentReceiptText({
    consent,
    depositId: saved.id,
    publicSlug: saved.publicSlug,
    guestName: saved.guestName,
    guestEmail: saved.guestEmail,
    auditEventId,
  });

  return {
    status: 200,
    body: {
      deposit: saved,
      consentReceipt: {
        ...consent,
        auditEventId,
        depositId: saved.id,
        publicSlug: saved.publicSlug,
        guestName: saved.guestName,
        guestEmail: saved.guestEmail,
        receiptText,
      },
    },
  };
}
