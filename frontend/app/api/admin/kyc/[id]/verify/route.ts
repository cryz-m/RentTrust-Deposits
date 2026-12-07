import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getKycErrorStatus, reviewKycVerification } from "@/server/kyc/service";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Mediator role required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { status?: unknown; rejectionReason?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  if (body.status !== "VERIFIED" && body.status !== "REJECTED") {
    return NextResponse.json({ error: "Invalid KYC review status." }, { status: 400 });
  }

  try {
    const { id } = await context.params;
    const result = await reviewKycVerification({
      verificationId: id,
      actorId: session.userId,
      actorRole: session.role,
      status: body.status,
      rejectionReason: typeof body.rejectionReason === "string" ? body.rejectionReason : null,
    });
    return NextResponse.json({ kyc: result });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
