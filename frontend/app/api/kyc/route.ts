import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getKycErrorStatus, submitKycDocument } from "@/server/kyc/service";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });

  try {
    const result = await submitKycDocument({
      actorId: session.userId,
      actorRole: session.role,
      actorEmail: session.email,
      documentType: body.documentType,
      documentId: body.documentId,
      depositRequestId: typeof body.depositRequestId === "string" ? body.depositRequestId : null,
    });
    return NextResponse.json({ kyc: result }, { status: 201 });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
