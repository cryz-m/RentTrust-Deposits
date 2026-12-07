import { NextResponse } from "next/server";
import { beginAdminMfaEnrollment, getAdminMfaErrorStatus } from "@/server/auth/admin-mfa";
import { getSessionFromRequest } from "@/server/auth/session";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  try {
    return NextResponse.json(await beginAdminMfaEnrollment(session.userId), {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const { status, message } = getAdminMfaErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
