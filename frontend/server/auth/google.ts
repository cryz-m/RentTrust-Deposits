import { randomBytes } from "node:crypto";
import { signHmacPayload, verifyHmacPayload } from "./session.ts";

export const OAUTH_STATE_COOKIE_NAME = "rt_oauth_state";
export type OAuthRole = "GUEST" | "HOST";
export type OAuthStatePayload = { nonce: string; role: OAuthRole; next: string; exp: number };

const isSet = (v: string | undefined): v is string => Boolean(v?.trim() && !v.trim().startsWith("replace-with-"));
export const isGoogleOAuthConfigured = () => isSet(process.env.GOOGLE_CLIENT_ID) && isSet(process.env.GOOGLE_CLIENT_SECRET);
export const sanitizeNextPath = (p?: string | null) => (!p || !p.startsWith("/") || p.startsWith("//") ? "/dashboard" : p);

function getGoogleConfig(origin?: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!isSet(clientId) || !isSet(clientSecret)) throw new Error("Google OAuth credentials are not configured.");
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || origin || "http://localhost:3000").replace(/\/+$/, "");
  return { clientId, clientSecret, redirectUri: `${appUrl}/api/auth/google/callback` };
}

export function buildGoogleAuthUrl(params: { role?: OAuthRole; next?: string | null; origin?: string; nowMs?: number } = {}) {
  const { clientId, redirectUri } = getGoogleConfig(params.origin);
  const nonce = randomBytes(16).toString("hex");
  const role: OAuthRole = params.role === "HOST" ? "HOST" : "GUEST";
  const next = sanitizeNextPath(params.next);
  const stateToken = signHmacPayload({ nonce, role, next, exp: Math.floor((params.nowMs ?? Date.now()) / 1000) + 600 });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state: nonce, prompt: "select_account" }).toString();
  return { url: url.toString(), stateToken, nonce };
}

export function verifyOAuthState(cookieToken: string, returnedState: string, nowMs = Date.now()): OAuthStatePayload | null {
  const p = verifyHmacPayload<Partial<OAuthStatePayload>>(cookieToken);
  if (!p || typeof p.nonce !== "string" || p.nonce !== returnedState || (p.role !== "GUEST" && p.role !== "HOST")) return null;
  if (typeof p.exp !== "number" || p.exp <= Math.floor(nowMs / 1000)) return null;
  return { nonce: p.nonce, role: p.role, next: sanitizeNextPath(p.next), exp: p.exp };
}

export async function exchangeGoogleCode(code: string, origin?: string): Promise<{ email: string; name: string | null }> {
  const { clientId, clientSecret, redirectUri } = getGoogleConfig(origin);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!tokenRes.ok) throw new Error("Failed to exchange Google authorization code.");
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error("Google token response is missing access_token.");
  const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
  if (!userRes.ok) throw new Error("Failed to fetch Google user profile.");
  const profile = (await userRes.json()) as { email?: string; name?: string };
  if (!profile.email) throw new Error("Google profile is missing an email address.");
  return { email: profile.email.trim().toLowerCase(), name: profile.name?.trim() || null };
}
