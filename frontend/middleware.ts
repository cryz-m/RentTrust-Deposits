import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "rt_session";
const VALID_ROLES = new Set(["GUEST", "HOST", "ADMIN_MEDIATOR"]);

function getSigningSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) return secret;
  return process.env.NODE_ENV === "production" ? null : "renttrust-dev-session-secret-change-me";
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function verifyEdgeSession(token: string | undefined): Promise<{ role: string } | null> {
  if (!token) return null;
  const [encoded, sig, extra] = token.split(".");
  const secret = getSigningSecret();
  if (!encoded || !sig || extra !== undefined || !secret) return null;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("HMAC", key, decodeBase64Url(sig), enc.encode(encoded)))) return null;
    const data = JSON.parse(new TextDecoder().decode(decodeBase64Url(encoded))) as { userId?: unknown; role?: unknown; exp?: unknown };
    if (typeof data.userId !== "string" || typeof data.role !== "string" || !VALID_ROLES.has(data.role)) return null;
    return typeof data.exp === "number" && data.exp > Math.floor(Date.now() / 1000) ? { role: data.role } : null;
  } catch { return null; }
}

export async function middleware(request: NextRequest) {
  const session = await verifyEdgeSession(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const { pathname, search } = request.nextUrl;
  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }
  if (pathname.startsWith("/admin") && session.role !== "ADMIN_MEDIATOR") return NextResponse.redirect(new URL("/dashboard", request.url));
  return NextResponse.next();
}

export const config = { matcher: ["/dashboard/:path*", "/admin/:path*", "/mis-solicitudes"] };
