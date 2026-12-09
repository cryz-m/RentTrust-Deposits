import assert from "node:assert/strict";
import test from "node:test";
import { createOtpChallenge, generateOtpCode, sendOtpEmail, verifyOtpChallenge } from "../server/auth/otp.ts";
import { buildGoogleAuthUrl, isGoogleOAuthConfigured, sanitizeNextPath, verifyOAuthState } from "../server/auth/google.ts";
import { SESSION_COOKIE_NAME, clearSessionCookie, getSessionFromRequest, setSessionCookie, signHmacPayload, signSessionToken, verifySessionToken } from "../server/auth/session.ts";
import { getEvidenceActor } from "../server/storage/presigned-s3.ts";

test("signSessionToken and verifySessionToken validate signature and expiry", () => {
  const now = 1_700_000_000_000;
  const token = signSessionToken({ userId: "usr_1", email: "host@example.com", role: "HOST", stellarPublicKey: "GABC", exp: 1_700_003_600 });
  assert.deepEqual(verifySessionToken(token, now), { userId: "usr_1", email: "host@example.com", role: "HOST", stellarPublicKey: "GABC", exp: 1_700_003_600 });
  assert.equal(verifySessionToken(`${token}tampered`, now), null);
  assert.equal(verifySessionToken(token, 1_700_003_600_000), null);
});

test("session cookies work with getSessionFromRequest, clearSessionCookie, and getEvidenceActor", () => {
  const token = signSessionToken({ userId: "usr_2", email: "guest@example.com", role: "GUEST" });
  const res = new Response("ok");
  setSessionCookie(res, token);
  assert.match(res.headers.get("set-cookie") ?? "", new RegExp(`^${SESSION_COOKIE_NAME}=.*; Path=/; HttpOnly; SameSite=Lax`));

  const req = new Request("http://localhost/api/auth/me", {
    headers: { cookie: `other=1; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`, "x-actor-id": "fallback", "x-actor-role": "HOST" },
  });
  assert.equal(getSessionFromRequest(req)?.userId, "usr_2");
  assert.deepEqual(getEvidenceActor(req), { id: "usr_2", role: "GUEST", email: "guest@example.com" });

  const cleared = new Response("ok");
  clearSessionCookie(cleared);
  assert.match(cleared.headers.get("set-cookie") ?? "", /Max-Age=0/);
});

test("generateOtpCode and OTP challenge lifecycle handle success, wrong attempts, and expiry", () => {
  const code = generateOtpCode();
  assert.match(code, /^\d{6}$/);

  const now = 1_700_000_000_000;
  const { token, expiresInMinutes } = createOtpChallenge({ email: "Guest@Example.com", role: "GUEST", code, nowMs: now, expiryMinutes: 5 });
  assert.equal(expiresInMinutes, 5);
  assert.deepEqual(verifyOtpChallenge(token, "guest@example.com", code, now + 60_000), { ok: true, email: "guest@example.com", role: "GUEST" });
  assert.deepEqual(verifyOtpChallenge(token, "guest@example.com", code, now + 5 * 60_000), { ok: false, reason: "EXPIRED" });

  let current = token;
  for (let i = 1; i <= 4; i++) {
    const res = verifyOtpChallenge(current, "guest@example.com", "000000", now + 1000);
    assert.deepEqual(res.ok ? null : { reason: res.reason, left: res.attemptsRemaining }, { reason: "INVALID_CODE", left: 5 - i });
    if (!res.ok && res.updatedToken) current = res.updatedToken;
  }
  const locked = verifyOtpChallenge(current, "guest@example.com", "000000", now + 1000);
  assert.equal(locked.ok, false);
  if (!locked.ok) {
    assert.equal(locked.reason, "MAX_ATTEMPTS");
    assert.deepEqual(verifyOtpChallenge(locked.updatedToken!, "guest@example.com", code, now + 1000), { ok: false, reason: "MAX_ATTEMPTS", attemptsRemaining: 0 });
  }
});

test("Google OAuth URL builder and signed state verification handle valid, mismatched, and expired states", () => {
  const prev = [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.NEXT_PUBLIC_APP_URL];
  process.env.GOOGLE_CLIENT_ID = "replace-with-google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "secret-123";
  assert.equal(isGoogleOAuthConfigured(), false);

  process.env.GOOGLE_CLIENT_ID = "client-123";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.renttrust.test";
  assert.equal(isGoogleOAuthConfigured(), true);

  const now = 1_700_000_000_000;
  const { url, stateToken, nonce } = buildGoogleAuthUrl({ role: "HOST", next: "//evil.example", nowMs: now });
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://accounts.google.com");
  assert.equal(parsed.searchParams.get("redirect_uri"), "https://app.renttrust.test/api/auth/google/callback");
  assert.deepEqual(verifyOAuthState(stateToken, nonce, now + 60_000), { nonce, role: "HOST", next: "/dashboard", exp: 1_700_000_600 });
  assert.equal(verifyOAuthState(stateToken, "wrong-nonce", now + 60_000), null);
  assert.equal(verifyOAuthState(stateToken, nonce, now + 700_000), null);
  [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.NEXT_PUBLIC_APP_URL] = prev;
});

test("sendOtpEmail never logs OTP codes in production and sends Spanish emails via Resend", async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevKey = process.env.EMAIL_PROVIDER_API_KEY;
  const logs: string[] = [];
  const origInfo = console.info;
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.info = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.warn = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  console.error = (...args: unknown[]) => logs.push(args.map(String).join(" "));

  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.EMAIL_PROVIDER_API_KEY = "replace-with-email-provider-api-key";

    await assert.rejects(() => sendOtpEmail("guest@example.com", "849201", 10));
    assert.equal(logs.some((line) => line.includes("849201")), false, "OTP code must never be logged in production");

    process.env.EMAIL_PROVIDER_API_KEY = "re_live_key_123";
    let sentPayload: { subject?: string; text?: string; html?: string } | null = null;
    const result = await sendOtpEmail("guest@example.com", "849201", 10, {
      fetch: async (_url, init) => {
        sentPayload = JSON.parse(String(init?.body ?? "{}")) as { subject?: string; text?: string; html?: string };
        return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
      },
    });
    assert.equal(result.delivered, "resend");
    assert.equal(logs.some((line) => line.includes("849201")), false, "OTP code must never be logged when Resend sends");
    assert.ok(sentPayload);
    const payload = sentPayload as { subject?: string; text?: string; html?: string };
    assert.equal(payload.subject, "Tu código de verificación RentTrust");
    assert.match(String(payload.text), /Usa el código 849201 para ingresar/);
    assert.match(String(payload.html), /Código de verificación/);
  } finally {
    console.info = origInfo;
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    process.env.EMAIL_PROVIDER_API_KEY = prevKey;
  }
});

test("signSessionToken and verifySessionToken preserve optional sessionId and otpVerifiedAt", () => {
  const token = signSessionToken({
    userId: "usr_3",
    email: "guest@example.com",
    role: "GUEST",
    sessionId: "sess_99",
    otpVerifiedAt: "2026-12-08T01:00:00.000Z",
    exp: 1_900_000_000,
  });
  assert.deepEqual(verifySessionToken(token, 1_800_000_000_000), {
    userId: "usr_3",
    email: "guest@example.com",
    role: "GUEST",
    stellarPublicKey: null,
    sessionId: "sess_99",
    otpVerifiedAt: "2026-12-08T01:00:00.000Z",
    exp: 1_900_000_000,
  });
});

test("sanitizeNextPath blocks open redirects, backslashes, and control chars while preserving safe relative paths", () => {
  const rejectedInputs = [
    undefined,
    null,
    "",
    123 as unknown as string,
    "/\\evil.example",
    "\\\\evil.example",
    "//evil.example",
    "///evil.example",
    "/.//evil.example",
    "/..//evil.example",
    "/%2e%2e//evil.example",
    "/%2e//evil.example",
    "https://evil.example",
    "http://evil.example/dashboard",
    "javascript:alert(1)",
    " /dashboard",
    "/\t/evil",
    "/\r/evil",
    "/\n/evil",
    "/dashboard\r",
    "/dashboard\n",
    "/dashboard\0",
    "/dashboard\x1f",
    "/dashboard\x7f",
    "/dashboard\\evil",
  ];
  for (const input of rejectedInputs) {
    assert.equal(sanitizeNextPath(input), "/dashboard", `Expected ${JSON.stringify(input)} to fall back to /dashboard`);
  }

  for (const encoded of ["/%5cevil.example", "/%5Cevil.example", "/%2f%2fevil.example", "/%09/evil.example"]) {
    const sanitized = sanitizeNextPath(encoded);
    assert.equal(new URL(sanitized, "https://app.renttrust.test").origin, "https://app.renttrust.test");
    assert.ok(sanitized.startsWith("/") && !sanitized.startsWith("//") && !sanitized.includes("\\"));
  }

  assert.equal(sanitizeNextPath("/dashboard"), "/dashboard");
  assert.equal(sanitizeNextPath("/mis-solicitudes"), "/mis-solicitudes");
  assert.equal(sanitizeNextPath("/dashboard?tab=1#top"), "/dashboard?tab=1#top");

  const now = 1_700_000_000_000;
  const legacyToken = signHmacPayload({
    nonce: "nonce-1",
    role: "GUEST",
    next: "/\\evil.example",
    exp: Math.floor(now / 1000) + 600,
  });
  assert.equal(verifyOAuthState(legacyToken, "nonce-1", now + 1000)?.next, "/dashboard");
});
