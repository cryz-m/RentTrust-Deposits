import { NextResponse } from "next/server";
import { clearAdminMfaStepUpCookie } from "@/server/auth/admin-mfa";
import { clearSessionCookie } from "@/server/auth/session";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  clearAdminMfaStepUpCookie(response);
  return response;
}
