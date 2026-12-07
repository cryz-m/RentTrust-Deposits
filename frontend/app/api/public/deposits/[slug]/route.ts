import { NextResponse } from "next/server";
import { buildGuestInfoNotes, validateGuestInfoPayload } from "@/lib/deposit-ui";
import { buildConsentRecord } from "@/lib/legal-cr";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { submitKycDocument, type KycDb } from "@/server/kyc/service";
import { parsePropertyDescription } from "@/server/properties/service";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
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

  const byStage: Record<string, number> = {};
  for (const file of record.evidenceFiles) byStage[file.stage] = (byStage[file.stage] ?? 0) + 1;
  const claim = record.claimsDisputes[0];
  return NextResponse.json({
    deposit: {
      id: record.id, publicSlug: record.publicSlug, status: record.status, amount: Number(record.amount),
      currency: record.currency, checkInAt: record.checkInAt, checkoutAt: record.checkoutAt,
      stayLengthDays: record.stayLengthDays, stayReviewStatus: record.stayReviewStatus,
      checkedInAt: record.checkedInAt, arrivalEvidenceEndsAt: record.arrivalEvidenceEndsAt,
      guestName: record.guestName, guestEmail: record.guestEmail, reservationCode: record.reservationCode,
      reviewDeadlineAt: record.reviewDeadlineAt,
      property: {
        id: record.property.id, name: record.property.name, type: record.property.type, address: record.property.address,
        currency: record.property.currency, reviewWindowHours: record.property.reviewWindowHours,
        arrivalEvidenceWindowHours: record.property.arrivalEvidenceWindowHours,
        accessibilityFeatures: record.property.accessibilityFeatures,
        accessibilityNotes: record.property.accessibilityNotes,
        metadata: parsePropertyDescription(record.property.description),
      },
      escrowRecord: record.escrowRecord,
      latestClaim: claim ? { ...claim, claimedAmount: Number(claim.claimedAmount) } : null,
      evidenceSummary: { total: record.evidenceFiles.length, byStage },
      arrivalEvidence: record.evidenceFiles.filter((f) => f.stage === "ARRIVAL_2H"),
    },
  });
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
