import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getEvidenceActor, verifyStoredEvidence } from "@/server/storage/presigned-s3";

/**
 * Called by the uploader after the presigned PUT. The server downloads the stored
 * object and recomputes size + SHA-256; only then is the evidence usable. A mismatch
 * deletes the record so a tampered object can never back a claim.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = getEvidenceActor(request);
  if (!actor) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  const evidence = await prisma.evidenceFile.findUnique({
    where: { id },
    select: { id: true, uploaderId: true, storageKey: true, sizeBytes: true, sha256Hash: true, verifiedAt: true },
  });
  if (!evidence) return NextResponse.json({ error: "Evidence file not found." }, { status: 404 });
  if (evidence.uploaderId !== actor.id) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  if (evidence.verifiedAt) return NextResponse.json({ evidenceId: evidence.id, verifiedAt: evidence.verifiedAt });

  const result = await verifyStoredEvidence(evidence);
  if (!result.ok) {
    if (result.reason !== "OBJECT_NOT_FOUND") await prisma.evidenceFile.delete({ where: { id: evidence.id } });
    return NextResponse.json({ error: "Stored evidence does not match the declared file.", reason: result.reason }, { status: 422 });
  }
  const updated = await prisma.evidenceFile.update({ where: { id: evidence.id }, data: { verifiedAt: new Date() }, select: { id: true, verifiedAt: true } });
  return NextResponse.json({ evidenceId: updated.id, verifiedAt: updated.verifiedAt });
}
