import { NextResponse } from "next/server";
import { buildGuestInfoNotes, validateGuestInfoPayload } from "@/lib/deposit-ui";
import { buildConsentRecord } from "@/lib/legal-cr";
import { isAdminAssignedToCase } from "@/server/auth/case-access";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { isPublicSlugExpired } from "@/server/deposits/public-link";
import { buildDepositResponse } from "@/server/deposits/public-view";
import { submitKycDocument, type KycDb } from "@/server/kyc/service";

function logAdminPublicAccess(actor: { userId: string }, depositRequestId: string, granted: boolean) {
  return prisma.auditEvent.create({
    data: {
      depositRequestId,
      actorId: actor.userId,
      actorRole: "ADMIN_MEDIATOR",
      eventType: granted ? "ADMIN_DEPOSIT_VIEWED" : "ADMIN_DEPOSIT_ACCESS_DENIED",
      metadata: { route: "public_deposit_link" },
    },
  });
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!slug?.trim()) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  const record = await prisma.depositRequest.findUnique({
    where: { publicSlug: slug.trim() },
    include: {
      property: true,
      escrowRecord: { select: { fundTxHash: true, releaseTxHash: true, fundedAt: true, resolvedAt: true, platformFeeBps: true } },
      claimsDisputes: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          claimedAmount: true,
          resolvedHostAmount: true,
          currency: true,
          reason: true,
          createdAt: true,
          mediatorResolutionNote: true,
          proposedHostAmount: true,
          proposedGuestAmount: true,
          proposedResolutionAt: true,
          hostResolutionConsentAt: true,
          guestResolutionConsentAt: true,
          appealDeadlineAt: true,
          appealedAt: true,
          appealedById: true,
          appealReason: true,
        },
      },
      evidenceFiles: { select: { id: true, stage: true, originalFilename: true, notes: true, createdAt: true } },
    },
  });
  if (!record) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  if (isPublicSlugExpired(record.publicSlugExpiresAt)) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });

  const session = getSessionFromRequest(request);
  if (session?.role === "ADMIN_MEDIATOR") {
    await logAdminPublicAccess(session, record.id, isAdminAssignedToCase(session.userId, record.assignedMediatorId));
  }
  const viewer = session ? { userId: session.userId, role: session.role, email: session.email } : null;
  return NextResponse.json({ deposit: buildDepositResponse(record, viewer) });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!slug?.trim()) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  const record = await prisma.depositRequest.findUnique({ where: { publicSlug: slug.trim() } });
  if (!record) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  if (isPublicSlugExpired(record.publicSlugExpiresAt)) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });

  const session = getSessionFromRequest(request);
  if (session?.role === "ADMIN_MEDIATOR" && !isAdminAssignedToCase(session.userId, record.assignedMediatorId)) {
    await logAdminPublicAccess(session, record.id, false);
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const parsed = validateGuestInfoPayload(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const consent = buildConsentRecord({ request });
  const { guestName, guestEmail, guestPhone, documentId, documentType } = parsed.data;
  const notes = buildGuestInfoNotes({ guestPhone, documentId });
  const deposit = await prisma.$transaction(async (tx) => {
    const saved = await tx.depositRequest.update({
      where: { id: record.id },
      data: { guestName, guestEmail, notes, ...(session?.role === "GUEST" ? { guestId: session.userId } : {}) },
      select: { id: true, publicSlug: true, guestName: true, guestEmail: true, status: true },
    });
    if (documentId) {
      await submitKycDocument(
        {
          actorId: session?.userId ?? null,
          actorRole: session?.role ?? "GUEST",
          actorEmail: guestEmail,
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
        depositRequestId: record.id, actorId: session?.userId ?? null, actorRole: session?.role ?? "GUEST",
        eventType: "GUEST_INFO_SUBMITTED", fromStatus: record.status, toStatus: record.status,
        metadata: { hasGuestName: Boolean(guestName), hasGuestPhone: Boolean(guestPhone), hasDocumentId: Boolean(documentId) },
      },
    });
    await tx.auditEvent.create({
      data: {
        depositRequestId: record.id, actorId: session?.userId ?? null, actorRole: session?.role ?? "GUEST",
        eventType: "TERMS_ACCEPTED", fromStatus: record.status, toStatus: record.status,
        metadata: { ...consent },
      },
    });
    if (session?.role === "ADMIN_MEDIATOR") {
      await tx.auditEvent.create({
        data: {
          depositRequestId: record.id, actorId: session.userId, actorRole: session.role,
          eventType: "ADMIN_DEPOSIT_UPDATED", fromStatus: record.status, toStatus: record.status,
          metadata: { action: "guest_info_submitted" },
        },
      });
    }
    return saved;
  });
  return NextResponse.json({ deposit });
}
