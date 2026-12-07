import { NextResponse } from "next/server";
import { getAdminMfaErrorStatus, setAdminMfaStepUpCookie, verifyAdminMfaStepUp } from "@/server/auth/admin-mfa";
import { getSessionFromRequest } from "@/server/auth/session";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  if (!body || typeof body.code !== "string" || !body.code.trim()) {
    return NextResponse.json({ error: "A 6-digit MFA code is required." }, { status: 400 });
  }

  try {
    const result = await verifyAdminMfaStepUp(session.userId, body.code);
    const response = NextResponse.json({
      mfaVerified: true,
      mfaEnabled: true,
      newlyEnabled: result.newlyEnabled,
      expiresInSeconds: result.expiresInSeconds,
    }, { headers: { "Cache-Control": "no-store" } });
    setAdminMfaStepUpCookie(response, result.token);
    return response;
  } catch (error) {
    const { status, message } = getAdminMfaErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
