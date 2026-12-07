import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { canActorAccessDeposit, createPresignedStorageUrl, getEvidenceActor } from "@/server/storage/presigned-s3";

const TTL_SECONDS = 300;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = getEvidenceActor(request);
  if (!actor) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  const evidence = await prisma.evidenceFile.findUnique({
    where: { id },
    select: {
      storageKey: true,
      mimeType: true,
      sha256Hash: true,
      verifiedAt: true,
      depositRequestId: true,
      depositRequest: { select: { hostId: true, guestId: true, guestEmail: true, assignedMediatorId: true } },
    },
  });
  if (!evidence) return NextResponse.json({ error: "Evidence file not found." }, { status: 404 });
  if (!canActorAccessDeposit(actor, evidence.depositRequest)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  if (!evidence.verifiedAt) return NextResponse.json({ error: "Evidence upload has not been verified yet." }, { status: 409 });

  if (actor.role === "ADMIN_MEDIATOR") {
    await prisma.auditEvent.create({
      data: {
        depositRequestId: evidence.depositRequestId,
        actorId: actor.id,
        actorRole: actor.role,
        eventType: "ADMIN_EVIDENCE_VIEWED",
        metadata: { route: "evidence_read_url" },
      },
    });
  }

  const readUrl = createPresignedStorageUrl({ method: "GET", key: evidence.storageKey, expiresInSeconds: TTL_SECONDS });
  return NextResponse.json({ readUrl, expiresInSeconds: TTL_SECONDS, mimeType: evidence.mimeType, sha256Hash: evidence.sha256Hash, verifiedAt: evidence.verifiedAt });
}
