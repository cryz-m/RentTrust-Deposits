export type StayRequestsLoadError = "login" | "retry";

export const STAY_REQUESTS_LOGIN_HREF = `/login?next=${encodeURIComponent("/mis-solicitudes")}`;

/** Maps an HTTP status (null for network failures) to the UI state to show. */
export function classifyStayRequestsError(status: number | null): StayRequestsLoadError {
  return status === 401 ? "login" : "retry";
}
