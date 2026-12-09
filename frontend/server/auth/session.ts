import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "rt_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const SESSION_ROLES = ["GUEST", "HOST", "ADMIN_MEDIATOR"] as const;

export type SessionRole = (typeof SESSION_ROLES)[number];
export type SessionPayload = {
  userId: string;
  email: string;
  role: SessionRole;
  stellarPublicKey?: string | null;
  sessionId?: string;
  otpVerifiedAt?: string;
  exp: number;
};

export function getSigningSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET environment variable is required in production.");
  return "renttrust-dev-session-secret-change-me";
}

export function signHmacPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyHmacPayload<T>(token: string): T | null {
  const [encoded, sig, extra] = token.split(".");
  if (!encoded || !sig || extra !== undefined) return null;
  const expected = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function signSessionToken(payload: Omit<SessionPayload, "exp"> & { exp?: number }, ttlSeconds = SESSION_TTL_SECONDS): string {
  return signHmacPayload({ ...payload, exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds });
}

export function verifySessionToken(token: string, nowMs = Date.now()): SessionPayload | null {
  const data = verifyHmacPayload<Partial<SessionPayload>>(token);
  if (!data || typeof data.userId !== "string" || typeof data.email !== "string") return null;
  if (!data.role || !SESSION_ROLES.includes(data.role) || typeof data.exp !== "number" || data.exp <= Math.floor(nowMs / 1000)) return null;
  return {
    userId: data.userId,
    email: data.email,
    role: data.role,
    stellarPublicKey: data.stellarPublicKey ?? null,
    ...(typeof data.sessionId === "string" ? { sessionId: data.sessionId } : {}),
    ...(typeof data.otpVerifiedAt === "string" ? { otpVerifiedAt: data.otpVerifiedAt } : {}),
    exp: data.exp,
  };
}

export function parseCookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx !== -1 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function getSessionFromRequest(request: Request): SessionPayload | null {
  const token = parseCookieValue(request, SESSION_COOKIE_NAME);
  return token ? verifySessionToken(token) : null;
}

export function appendCookieHeader(response: Response, name: string, value: string, maxAgeSeconds: number): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.headers.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`);
}

export function setSessionCookie(response: Response, token: string, maxAgeSeconds = SESSION_TTL_SECONDS): void {
  appendCookieHeader(response, SESSION_COOKIE_NAME, token, maxAgeSeconds);
}

export function clearSessionCookie(response: Response): void {
  appendCookieHeader(response, SESSION_COOKIE_NAME, "", 0);
}
