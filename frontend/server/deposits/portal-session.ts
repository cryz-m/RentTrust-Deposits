import { verifySessionToken } from "../auth/session.ts";

export type PortalInitialUser = { id: string; email: string; role: string };

/** Reduces the session cookie to the minimal user shape the guest portal needs. */
export function getPortalInitialUser(token: string | undefined): PortalInitialUser | null {
  if (!token) return null;
  try {
    const session = verifySessionToken(token);
    return session ? { id: session.userId, email: session.email, role: session.role } : null;
  } catch {
    return null;
  }
}
