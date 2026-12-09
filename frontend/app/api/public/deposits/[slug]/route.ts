import { NextResponse } from "next/server";
import { isAdminAssignedToCase } from "@/server/auth/case-access";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { submitPublicGuestConsent, type PublicConsentDb } from "@/server/deposits/public-consent";
import { isPublicSlugExpired } from "@/server/deposits/public-link";
import { buildDepositResponse } from "@/server/deposits/public-view";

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
      claimsDisputes: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, category: true, status: true, claimedAmount: true, resolvedHostAmount: true, currency: true, reason: true, createdAt: true } },
      evidenceFiles: { where: { verificationFailedAt: null }, select: { id: true, stage: true, originalFilename: true, notes: true, createdAt: true } },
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
  const session = getSessionFromRequest(request);
  const body = await request.json().catch(() => null);
  const result = await submitPublicGuestConsent({
    slug,
    request,
    body,
    session,
    db: prisma as unknown as PublicConsentDb,
  });
  return NextResponse.json(result.body, { status: result.status });
}
