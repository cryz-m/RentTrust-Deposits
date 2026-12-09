import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { OTP_CHALLENGE_COOKIE_NAME, clearOtpChallengeCookie, setOtpChallengeCookie, verifyOtpChallenge } from "@/server/auth/otp";
import { parseCookieValue, setSessionCookie, signSessionToken } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { ensureUserEmbeddedWallet } from "@/server/wallet/embedded-wallet";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() || null : null;
  if (!email || !code) return NextResponse.json({ error: "Email and verification code are required." }, { status: 400 });

  const challengeToken = parseCookieValue(request, OTP_CHALLENGE_COOKIE_NAME);
  if (!challengeToken) return NextResponse.json({ error: "OTP challenge cookie is missing." }, { status: 401 });

  const result = verifyOtpChallenge(challengeToken, email, code);
  if (!result.ok) {
    const response = NextResponse.json(
      { error: `OTP verification failed (${result.reason}).`, attemptsRemaining: result.attemptsRemaining },
      { status: result.reason === "MAX_ATTEMPTS" ? 429 : 401 },
    );
    if (result.updatedToken) setOtpChallengeCookie(response, result.updatedToken);
    else clearOtpChallengeCookie(response);
    return response;
  }

  const otpVerifiedAt = new Date();
  const user = await prisma.user.upsert({
    where: { email: result.email },
    update: { emailVerifiedAt: otpVerifiedAt, ...(name ? { name } : {}) },
    create: { email: result.email, role: result.role, name, emailVerifiedAt: otpVerifiedAt },
    select: { id: true, email: true, name: true, role: true, stellarPublicKey: true, emailVerifiedAt: true },
  });

  const stellarPublicKey = await ensureUserEmbeddedWallet(user.id, user.email, { onboarding: "best-effort" });
  const response = NextResponse.json({ user: { ...user, stellarPublicKey } });
  setSessionCookie(
    response,
    signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      stellarPublicKey,
      sessionId: randomUUID(),
      otpVerifiedAt: otpVerifiedAt.toISOString(),
    }),
  );
  clearOtpChallengeCookie(response);
  return response;
}
