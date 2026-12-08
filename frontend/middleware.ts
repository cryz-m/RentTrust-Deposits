import { NextResponse, type NextRequest } from "next/server";
import { getRoleRedirect } from "@/server/auth/route-access";
import { buildRateLimitKey, getClientIp, getRateLimitRule, rateLimiter } from "@/lib/rate-limit";

const SESSION_COOKIE_NAME = "rt_session";
const VALID_ROLES = new Set(["GUEST", "HOST", "ADMIN_MEDIATOR"]);

function getSigningSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) return secret;
  return process.env.NODE_ENV === "production" ? null : "renttrust-dev-session-secret-change-me";
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4),
  );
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
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    if (!(await crypto.subtle.verify("HMAC", key, decodeBase64Url(sig), enc.encode(encoded))))
      return null;
    const data = JSON.parse(new TextDecoder().decode(decodeBase64Url(encoded))) as {
      userId?: unknown;
      role?: unknown;
      exp?: unknown;
    };
    if (
      typeof data.userId !== "string" ||
      typeof data.role !== "string" ||
      !VALID_ROLES.has(data.role)
    )
      return null;
    return typeof data.exp === "number" && data.exp > Math.floor(Date.now() / 1000)
      ? { role: data.role }
      : null;
  } catch {
    return null;
  }
}

function rateLimitExceededResponse(kind: "api" | "page", retryAfterSeconds: number): NextResponse {
  const headers = {
    "Retry-After": String(retryAfterSeconds),
    "Cache-Control": "no-store",
  };
  if (kind === "api") {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers },
    );
  }
  return new NextResponse("Demasiadas solicitudes. Intenta de nuevo más tarde.", {
    status: 429,
    headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const rule = getRateLimitRule(pathname);
  if (rule) {
    const key = buildRateLimitKey(getClientIp(request.headers), rule.bucket);
    const result = rateLimiter.check(key, rule.policy);
    if (!result.allowed) return rateLimitExceededResponse(rule.kind, result.retryAfterSeconds);
  }

  const isProtected =
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/");
  if (!isProtected) return NextResponse.next();

  const session = await verifyEdgeSession(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }
  const redirectTo = getRoleRedirect(pathname, session.role);
  if (redirectTo) return NextResponse.redirect(new URL(redirectTo, request.url));
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/mis-solicitudes",
    "/login",
    "/api/auth/otp/:path*",
    "/api/public/deposits/:path*",
    "/api/public/accessibility-requests",
    "/api/evidence/:path*",
  ],
};
