import { verifySessionToken, type SessionPayload } from "./session.ts";

export type AdminTokenResult =
  { ok: true; session: SessionPayload } | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Server-side guard for admin pages. The edge middleware already redirects
 * non-admins, but pages must not rely on it alone: the session cookie is
 * verified again here and only ADMIN_MEDIATOR is accepted.
 */
export function authorizeAdminToken(token: string | null | undefined): AdminTokenResult {
  if (!token) return { ok: false, reason: "unauthenticated" };
  let session: SessionPayload | null;
  try {
    session = verifySessionToken(token);
  } catch {
    session = null;
  }
  if (!session) return { ok: false, reason: "unauthenticated" };
  if (session.role !== "ADMIN_MEDIATOR") return { ok: false, reason: "forbidden" };
  return { ok: true, session };
}
