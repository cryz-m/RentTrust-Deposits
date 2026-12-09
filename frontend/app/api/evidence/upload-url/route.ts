import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getArrivalWindowState, validateArrivalEvidenceUpload } from "@/server/deposits/arrival";
import { EscrowServiceError } from "@/server/deposits/escrow";
import { EvidenceValidationError, buildEvidenceStorageKey, canActorAccessDeposit, createPresignedEvidenceUpload, getEvidenceActor, validateEvidenceUploadInput } from "@/server/storage/presigned-s3";

const TTL_SECONDS = 300;

export async function POST(request: Request) {
  const actor = getEvidenceActor(request);
  if (!actor) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  try {
    const validated = validateEvidenceUploadInput(body);
    const deposit = await prisma.depositRequest.findUnique({
      where: { id: validated.depositRequestId },
      select: { id: true, hostId: true, guestId: true, guestEmail: true, assignedMediatorId: true, checkInAt: true, checkedInAt: true, arrivalEvidenceEndsAt: true, property: { select: { arrivalEvidenceWindowHours: true } } },
    });
    if (!deposit) return NextResponse.json({ error: "Deposit request not found." }, { status: 404 });
    if (!canActorAccessDeposit(actor, deposit)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    if (validated.stage === "ARRIVAL_2H") {
      const existingCount = await prisma.evidenceFile.count({ where: { depositRequestId: deposit.id, stage: "ARRIVAL_2H", verificationFailedAt: null } });
      validateArrivalEvidenceUpload(getArrivalWindowState({ checkInAt: deposit.checkInAt, checkedInAt: deposit.checkedInAt, arrivalEvidenceEndsAt: deposit.arrivalEvidenceEndsAt, windowHours: deposit.property.arrivalEvidenceWindowHours, existingCount }));
    }

    const claimDisputeId = typeof body.claimDisputeId === "string" ? body.claimDisputeId.trim() || null : null;
    if (claimDisputeId) {
      const dispute = await prisma.claimDispute.findFirst({ where: { id: claimDisputeId, depositRequestId: deposit.id }, select: { id: true } });
      if (!dispute) return NextResponse.json({ error: "Claim dispute not found." }, { status: 404 });
    }

    const storageKey = buildEvidenceStorageKey(validated);
    const upload = createPresignedEvidenceUpload({ key: storageKey, mimeType: validated.mimeType, sizeBytes: validated.sizeBytes, sha256Hash: validated.sha256Hash, expiresInSeconds: TTL_SECONDS });
    const evidence = await prisma.evidenceFile.create({
      data: {
        depositRequestId: deposit.id,
        claimDisputeId,
        uploaderId: actor.id,
        uploaderRole: actor.role,
        stage: validated.stage,
        storageKey,
        originalFilename: typeof body.originalFilename === "string" ? body.originalFilename.trim() || null : null,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        sha256Hash: validated.sha256Hash,
        notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
      },
      select: { id: true, storageKey: true },
    });

    if (actor.role === "ADMIN_MEDIATOR") {
      await prisma.auditEvent.create({
        data: {
          depositRequestId: deposit.id,
          actorId: actor.id,
          actorRole: actor.role,
          eventType: "ADMIN_EVIDENCE_UPLOADED",
          metadata: { stage: validated.stage, route: "evidence_upload_url" },
        },
      });
    }

    // The client must PUT with `uploadHeaders` (type + size + checksum are signed), then call
    // POST /api/evidence/:id/confirm so the server re-hashes the stored object.
    return NextResponse.json(
      { evidenceId: evidence.id, storageKey: evidence.storageKey, uploadUrl: upload.url, uploadHeaders: { "content-type": upload.headers["content-type"], "x-amz-checksum-sha256": upload.headers["x-amz-checksum-sha256"] }, expiresInSeconds: TTL_SECONDS },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof EvidenceValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof EscrowServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
