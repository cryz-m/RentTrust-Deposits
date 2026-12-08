import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizeAdminToken } from "@/server/auth/admin-page-guard";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";

/**
 * Server-side admin gate for admin pages. Redirects anonymous users to login
 * and non-admin users to their dashboard before any data is loaded.
 */
export async function requireAdminPage(nextPath: string): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const result = authorizeAdminToken(token);
  if (result.ok) return;
  if (result.reason === "unauthenticated") {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  redirect("/dashboard");
}
