import { getSessionFromRequest } from "../auth/session.ts";
import {
  buildReconciliationCsv,
  listReconciliationRunsWithMismatches,
  parseConsoleFilters,
  type PaymentsConsoleDb,
} from "./payments-console.ts";

export interface ReconciliationExportDeps {
  db?: PaymentsConsoleDb;
  now?: () => Date;
}

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Read-only CSV export of reconciliation runs and their mismatches (ADMIN_MEDIATOR only). */
export async function handleReconciliationCsvExport(
  request: Request,
  deps: ReconciliationExportDeps = {},
): Promise<Response> {
  const session = getSessionFromRequest(request);
  if (!session) return jsonError(401, "Authentication required.");
  if (session.role !== "ADMIN_MEDIATOR") return jsonError(403, "Forbidden.");

  const { searchParams } = new URL(request.url);
  const query: Record<string, string> = {};
  for (const [key, value] of searchParams) query[key] ??= value;
  const filters = parseConsoleFilters(query);

  const runs = await listReconciliationRunsWithMismatches(filters, deps.db);
  const stamp = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  return new Response(buildReconciliationCsv(runs), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reconciliation-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
