import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  exchangeGoogleCode,
  isGoogleOAuthConfigured,
  sanitizeNextPath,
  verifyOAuthState,
} from "@/server/auth/google";
import { appendCookieHeader, parseCookieValue, setSessionCookie, signSessionToken } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { ensureUserEmbeddedWallet } from "@/server/wallet/embedded-wallet";

function redirectWithError(requestUrl: string, errorCode: string) {
  const response = NextResponse.redirect(new URL(`/login?error=${errorCode}`, requestUrl));
  appendCookieHeader(response, OAUTH_STATE_COOKIE_NAME, "", 0);
  return response;
}

export async function GET(request: Request) {
  if (!isGoogleOAuthConfigured()) return redirectWithError(request.url, "google_not_configured");
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const cookieToken = parseCookieValue(request, OAUTH_STATE_COOKIE_NAME);
  if (!code || !state || !cookieToken) return redirectWithError(request.url, "google_oauth_failed");

  const verifiedState = verifyOAuthState(cookieToken, state);
  if (!verifiedState) return redirectWithError(request.url, "google_state_invalid");

  try {
    const profile = await exchangeGoogleCode(code, origin);
    const user = await prisma.user.upsert({
      where: { email: profile.email },
      update: { emailVerifiedAt: new Date(), ...(profile.name ? { name: profile.name } : {}) },
      create: { email: profile.email, name: profile.name, role: verifiedState.role, emailVerifiedAt: new Date() },
      select: { id: true, email: true, role: true, stellarPublicKey: true },
    });
    const stellarPublicKey = await ensureUserEmbeddedWallet(user.id, user.email, { onboarding: "best-effort" });
    const response = NextResponse.redirect(new URL(sanitizeNextPath(verifiedState.next), request.url));
    setSessionCookie(response, signSessionToken({ userId: user.id, email: user.email, role: user.role, stellarPublicKey, sessionId: randomUUID() }));
    appendCookieHeader(response, OAUTH_STATE_COOKIE_NAME, "", 0);
    return response;
  } catch {
    return redirectWithError(request.url, "google_oauth_failed");
  }
}
