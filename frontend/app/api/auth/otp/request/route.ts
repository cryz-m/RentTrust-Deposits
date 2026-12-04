import { NextResponse } from "next/server";
import { createOtpChallenge, generateOtpCode, isEmailProviderConfigured, sendOtpEmail, setOtpChallengeCookie } from "@/server/auth/otp";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
  const role = body.role === undefined ? "GUEST" : body.role === "GUEST" || body.role === "HOST" ? body.role : null;
  if (!role) return NextResponse.json({ error: "Role must be GUEST or HOST." }, { status: 400 });

  const code = generateOtpCode();
  const { token, expiresInMinutes } = createOtpChallenge({ email, role, code });
  await sendOtpEmail(email, code, expiresInMinutes);

  const payload = process.env.NODE_ENV !== "production" && !isEmailProviderConfigured() ? { ok: true, expiresInMinutes, devCode: code } : { ok: true, expiresInMinutes };
  const response = NextResponse.json(payload);
  setOtpChallengeCookie(response, token, expiresInMinutes * 60);
  return response;
}
