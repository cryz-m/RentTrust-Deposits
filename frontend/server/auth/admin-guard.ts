import { verifyAdminMfaToken, ADMIN_MFA_COOKIE_NAME, type AdminMfaUserRow } from "./admin-mfa.ts";
import { getSessionFromRequest, parseCookieValue, type SessionPayload } from "./session.ts";

export interface AdminGuardDeps {
  db?: {
    user: { findUnique(args: { where: { id: string } }): Promise<AdminMfaUserRow | null> };
  };
  now?: () => Date;
}

export type AdminGuardResult =
  | { ok: true; session: SessionPayload }
  | { ok: false; status: number; message: string };

/**
 * Step-up guard for destructive admin actions. A valid admin session is not
 * enough: the caller must have enabled TOTP and presented a recent MFA proof.
 */
export async function requireAdminMfa(request: Request, deps?: AdminGuardDeps): Promise<AdminGuardResult> {
  const session = getSessionFromRequest(request);
  if (!session) return { ok: false, status: 401, message: "Authentication required." };
  if (session.role !== "ADMIN_MEDIATOR") return { ok: false, status: 403, message: "Forbidden." };

  const nowMs = (deps?.now ? deps.now() : new Date()).getTime();
  const token = parseCookieValue(request, ADMIN_MFA_COOKIE_NAME);
  if (!token || !verifyAdminMfaToken(token, session.userId, nowMs)) {
    return { ok: false, status: 403, message: "Admin MFA verification required." };
  }

  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<AdminGuardDeps["db"]>);
  const user = await db.user.findUnique({ where: { id: session.userId } });
  if (!user || user.role !== "ADMIN_MEDIATOR" || !user.mfaEnabledAt || !user.mfaSecret) {
    return { ok: false, status: 403, message: "Admin MFA verification required." };
  }
  return { ok: true, session };
}
