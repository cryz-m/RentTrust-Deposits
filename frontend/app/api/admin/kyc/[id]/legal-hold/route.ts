import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { parseKycLegalHoldBody } from "@/server/kyc/legal-hold-request";
import { getKycErrorStatus, setKycLegalHold } from "@/server/kyc/service";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Mediator role required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  const payload = parseKycLegalHoldBody(body);
  if (!payload) return NextResponse.json({ error: "legalHold must be a boolean." }, { status: 400 });

  try {
    const { id } = await context.params;
    const result = await setKycLegalHold({
      customerId: id,
      actorId: session.userId,
      actorRole: session.role,
      legalHold: payload.legalHold,
      reason: typeof payload.reason === "string" ? payload.reason : null,
    });
    return NextResponse.json({ kyc: result });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
