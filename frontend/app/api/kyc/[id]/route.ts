import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { eraseKycRecord, getKycErrorStatus, getKycRecord } from "@/server/kyc/service";

function getCustomerId(context: { params: Promise<{ id: string }> }) {
  return context.params.then(({ id }) => id?.trim() ?? "");
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  try {
    const customerId = await getCustomerId(context);
    const result = await getKycRecord({
      customerId,
      actorId: session.userId,
      actorRole: session.role,
      actorEmail: session.email,
    });
    return NextResponse.json({ kyc: result });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  try {
    const customerId = await getCustomerId(context);
    const result = await eraseKycRecord({
      customerId,
      actorId: session.userId,
      actorRole: session.role,
      actorEmail: session.email,
      reason: typeof body?.reason === "string" ? body.reason : null,
    });
    return NextResponse.json({ kyc: result });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
