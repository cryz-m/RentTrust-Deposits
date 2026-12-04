import { NextResponse } from "next/server";
import { OAUTH_STATE_COOKIE_NAME, buildGoogleAuthUrl, isGoogleOAuthConfigured } from "@/server/auth/google";
import { appendCookieHeader } from "@/server/auth/session";

export async function GET(request: Request) {
  if (!isGoogleOAuthConfigured()) return NextResponse.redirect(new URL("/login?error=google_not_configured", request.url));
  const { searchParams, origin } = new URL(request.url);
  const role = searchParams.get("role") === "HOST" ? "HOST" : "GUEST";
  const { url, stateToken } = buildGoogleAuthUrl({ role, next: searchParams.get("next"), origin });
  const response = NextResponse.redirect(url);
  appendCookieHeader(response, OAUTH_STATE_COOKIE_NAME, stateToken, 600);
  return response;
}
