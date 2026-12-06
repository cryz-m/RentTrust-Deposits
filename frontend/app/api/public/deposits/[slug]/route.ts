import { NextResponse } from "next/server";
import { buildGuestInfoNotes, validateGuestInfoPayload } from "@/lib/deposit-ui";
import { buildConsentRecord } from "@/lib/legal-cr";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { buildDepositResponse } from "@/server/deposits/public-view";
import { submitKycDocument, type KycDb } from "@/server/kyc/service";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!slug?.trim()) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  const record = await prisma.depositRequest.findUnique({
    where: { publicSlug: slug.trim() },
    include: {
      property: true,
      escrowRecord: { select: { fundTxHash: true, releaseTxHash: true, fundedAt: true, resolvedAt: true } },
      claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, claimedAmount: true, currency: true, reason: true, createdAt: true } },
      evidenceFiles: { select: { id: true, stage: true, originalFilename: true, notes: true, createdAt: true } },
    },
  });
  if (!record) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });

  const session = getSessionFromRequest(request);
  const viewer = session ? { userId: session.userId, role: session.role, email: session.email } : null;
  return NextResponse.json({ deposit: buildDepositResponse(record, viewer) });
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  if (!slug?.trim()) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });
  const parsed = validateGuestInfoPayload(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const record = await prisma.depositRequest.findUnique({ where: { publicSlug: slug.trim() } });
  if (!record) return NextResponse.json({ error: "Deposit link not found." }, { status: 404 });

  const session = getSessionFromRequest(request);
  const consent = buildConsentRecord({ request });
  const { guestName, guestEmail, guestPhone, documentId, documentType } = parsed.data;
  const notes = buildGuestInfoNotes({ guestPhone, documentId });
  const deposit = await prisma.$transaction(async (tx) => {
    const saved = await tx.depositRequest.update({
      where: { id: record.id },
      data: { guestName, guestEmail, notes, ...(session ? { guestId: session.userId } : {}) },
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
        metadata: { guestName, guestEmail, guestPhone, hasDocumentId: Boolean(documentId) },
      },
    });
    await tx.auditEvent.create({
      data: {
        depositRequestId: record.id, actorId: session?.userId ?? null, actorRole: session?.role ?? "GUEST",
        eventType: "TERMS_ACCEPTED", fromStatus: record.status, toStatus: record.status,
        metadata: { ...consent },
      },
    });
    return saved;
  });
  return NextResponse.json({ deposit });
}
