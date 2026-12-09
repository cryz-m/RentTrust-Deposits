// Edge-safe (no imports): shared by middleware.ts and unit tests.

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Role-based page access. Returns the path to redirect to, or null if the
 * role may view the page. Every /dashboard page is a host page, so GUEST
 * sessions go to their stay requests; /admin is limited to ADMIN_MEDIATOR.
 */
export function getRoleRedirect(pathname: string, role: string): string | null {
  if (isUnder(pathname, "/admin") && role !== "ADMIN_MEDIATOR") return "/dashboard";
  if (isUnder(pathname, "/dashboard") && role === "GUEST") return "/mis-solicitudes";
  return null;
}

/** Pages that need a valid session; anonymous visitors go to /login. */
export function requiresSession(pathname: string): boolean {
  return (
    isUnder(pathname, "/dashboard") ||
    isUnder(pathname, "/admin") ||
    pathname === "/mis-solicitudes"
  );
}
