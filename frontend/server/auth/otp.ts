import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { renderNotificationEmail } from "../notifications/templates.ts";
import { appendCookieHeader, getSigningSecret, signHmacPayload, verifyHmacPayload, type SessionRole } from "./session.ts";

export const OTP_CHALLENGE_COOKIE_NAME = "rt_otp_challenge";
type OtpChallengePayload = { email: string; role: SessionRole; codeHash: string; attempts: number; exp: number };
export type VerifyOtpResult =
  | { ok: true; email: string; role: SessionRole }
  | { ok: false; reason: "INVALID_CHALLENGE" | "EXPIRED" | "INVALID_CODE" | "MAX_ATTEMPTS"; attemptsRemaining?: number; updatedToken?: string };

const envInt = (val: string | undefined, fallback: number) => (Number.isInteger(Number(val)) && Number(val) > 0 ? Number(val) : fallback);
export const getOtpExpiryMinutes = () => envInt(process.env.OTP_EXPIRY_MINUTES, 10);
export const getOtpMaxAttempts = () => envInt(process.env.OTP_MAX_ATTEMPTS, 5);
export const generateOtpCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");

const hashOtpCode = (email: string, code: string) =>
  createHmac("sha256", getSigningSecret()).update(`${email.toLowerCase()}:${code}`).digest("hex");

export function createOtpChallenge(input: { email: string; role?: SessionRole; code: string; nowMs?: number; expiryMinutes?: number }) {
  const email = input.email.trim().toLowerCase();
  const expiresInMinutes = input.expiryMinutes ?? getOtpExpiryMinutes();
  const exp = Math.floor((input.nowMs ?? Date.now()) / 1000) + expiresInMinutes * 60;
  const token = signHmacPayload({ email, role: input.role ?? "GUEST", codeHash: hashOtpCode(email, input.code), attempts: 0, exp });
  return { token, expiresInMinutes };
}

export function verifyOtpChallenge(token: string, emailInput: string, codeInput: string, nowMs = Date.now()): VerifyOtpResult {
  const p = verifyHmacPayload<Partial<OtpChallengePayload>>(token);
  if (!p || typeof p.email !== "string" || typeof p.codeHash !== "string" || typeof p.exp !== "number" || typeof p.attempts !== "number" || !p.role) {
    return { ok: false, reason: "INVALID_CHALLENGE" };
  }
  const email = emailInput.trim().toLowerCase();
  if (p.email !== email) return { ok: false, reason: "INVALID_CHALLENGE" };
  if (p.exp <= Math.floor(nowMs / 1000)) return { ok: false, reason: "EXPIRED" };
  const maxAttempts = getOtpMaxAttempts();
  if (p.attempts >= maxAttempts) return { ok: false, reason: "MAX_ATTEMPTS", attemptsRemaining: 0 };

  const actual = Buffer.from(hashOtpCode(email, codeInput.trim()), "hex");
  const expected = Buffer.from(p.codeHash, "hex");
  if (actual.length === expected.length && timingSafeEqual(actual, expected)) return { ok: true, email: p.email, role: p.role };

  const nextAttempts = p.attempts + 1;
  const updatedToken = signHmacPayload({ ...p, attempts: nextAttempts });
  return nextAttempts >= maxAttempts
    ? { ok: false, reason: "MAX_ATTEMPTS", attemptsRemaining: 0, updatedToken }
    : { ok: false, reason: "INVALID_CODE", attemptsRemaining: maxAttempts - nextAttempts, updatedToken };
}

export const setOtpChallengeCookie = (res: Response, token: string, maxAge = getOtpExpiryMinutes() * 60) =>
  appendCookieHeader(res, OTP_CHALLENGE_COOKIE_NAME, token, maxAge);

export const clearOtpChallengeCookie = (res: Response) => appendCookieHeader(res, OTP_CHALLENGE_COOKIE_NAME, "", 0);

export function isEmailProviderConfigured(): boolean {
  const key = process.env.EMAIL_PROVIDER_API_KEY?.trim();
  return Boolean(key && !key.startsWith("replace-with-") && !key.includes("placeholder"));
}

export async function sendOtpEmail(
  email: string,
  code: string,
  expiresInMinutes: number,
  deps?: { fetch?: typeof fetch },
): Promise<{ delivered: "console" | "resend" }> {
  if (!isEmailProviderConfigured()) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("EMAIL_PROVIDER_API_KEY must be configured in production to send OTP emails.");
    }
    console.info(`[OTP] email=${email} code=${code} expiresInMinutes=${expiresInMinutes}`);
    return { delivered: "console" };
  }
  const rendered = renderNotificationEmail({
    template: "OTP_VERIFICATION",
    locale: "es",
    data: { code, expiresInMinutes },
  });
  const fetchImpl = deps?.fetch ?? fetch;
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY!.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM?.trim() || "RentTrust Deposits <no-reply@renttrust.app>",
      to: [email],
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    }),
  });
  if (!res.ok) throw new Error(`Failed to send OTP email (${res.status}).`);
  return { delivered: "resend" };
}
