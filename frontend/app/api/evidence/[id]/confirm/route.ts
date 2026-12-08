import { NextResponse } from "next/server";
import { confirmEvidenceUpload, getEvidenceActor } from "@/server/storage/presigned-s3";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = getEvidenceActor(request);
  if (!actor) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  const result = await confirmEvidenceUpload({
    evidenceId: id,
    actorId: actor.id,
    actorRole: actor.role,
  });
  if (result.status !== 200) {
    return NextResponse.json(
      { error: result.error, ...(result.reason ? { reason: result.reason } : {}) },
      { status: result.status },
    );
  }
  return NextResponse.json({ evidenceId: result.evidenceId, verifiedAt: result.verifiedAt });
}
