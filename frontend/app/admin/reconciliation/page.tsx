import Link from "next/link";
import { DashboardShell } from "@/components/dashboard-shell";
import {
  Cell,
  ConsoleFilterForm,
  ConsoleTable,
  JsonBlock,
  formatDateTime,
} from "@/components/admin-console";
import {
  RECONCILIATION_STATES,
  getReconciliationRunDetail,
  listReconciliationRuns,
  parseConsoleFilters,
} from "@/server/admin/payments-console";
import { requireAdminPage } from "../require-admin";

export const dynamic = "force-dynamic";

export default async function AdminReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage("/admin/reconciliation");
  const query = await searchParams;
  const filters = parseConsoleFilters(query);
  const runs = await listReconciliationRuns(filters);
  const runId = typeof query.run === "string" ? query.run : undefined;
  const selected = runId ? await getReconciliationRunDetail(runId) : null;

  const exportParams = new URLSearchParams();
  for (const key of ["state", "provider", "from", "to"] as const) {
    const value = query[key];
    if (typeof value === "string" && value) exportParams.set(key, value);
  }
  const exportHref = `/api/admin/reconciliation/export${
    exportParams.size ? `?${exportParams.toString()}` : ""
  }`;

  return (
    <DashboardShell
      role="ADMIN_MEDIATOR"
      title="Conciliación"
      subtitle="Corridas de conciliación y diferencias detectadas. Vista de solo lectura con exportación CSV."
    >
      <div className="space-y-4">
        <ConsoleFilterForm
          action="/admin/reconciliation"
          states={RECONCILIATION_STATES}
          withDepositUser={false}
          exportHref={exportHref}
          values={{
            state: filters.state,
            provider: filters.provider,
            from: typeof query.from === "string" ? query.from : undefined,
            to: typeof query.to === "string" ? query.to : undefined,
          }}
        />
        <ConsoleTable
          headers={[
            "Corrida",
            "Estado",
            "Provider",
            "Período",
            "Esperados",
            "Coinciden",
            "Diferencias",
            "Creada",
          ]}
          empty={runs.length === 0}
        >
          {runs.map((run) => (
            <tr key={run.id}>
              <Cell mono>
                <Link
                  className="text-sky-700 underline"
                  href={`/admin/reconciliation?run=${run.id}`}
                >
                  {run.id}
                </Link>
              </Cell>
              <Cell>{run.status}</Cell>
              <Cell>{run.provider}</Cell>
              <Cell>
                {formatDateTime(run.periodStart)} - {formatDateTime(run.periodEnd)}
              </Cell>
              <Cell>{run.expectedCount}</Cell>
              <Cell>{run.matchedCount}</Cell>
              <Cell>{run.mismatchCount}</Cell>
              <Cell>{formatDateTime(run.createdAt)}</Cell>
            </tr>
          ))}
        </ConsoleTable>

        {runId && !selected ? (
          <p className="text-sm text-rose-700">Corrida no encontrada.</p>
        ) : null}
        {selected ? (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-800">Diferencias de {selected.id}</h2>
            <ConsoleTable
              headers={[
                "Tipo",
                "Categoría",
                "Referencia",
                "Depósito",
                "Moneda",
                "Esperado",
                "Actual",
                "Detalle",
              ]}
              empty={selected.mismatches.length === 0}
            >
              {selected.mismatches.map((m, index) => (
                <tr key={`${m.referenceId}-${index}`}>
                  <Cell>{m.type}</Cell>
                  <Cell>{m.category}</Cell>
                  <Cell mono>{m.referenceId}</Cell>
                  <Cell mono>{m.depositRequestId ?? "-"}</Cell>
                  <Cell>{m.currency ?? "-"}</Cell>
                  <Cell>{m.expected ?? "-"}</Cell>
                  <Cell>{m.actual ?? "-"}</Cell>
                  <Cell>{m.details}</Cell>
                </tr>
              ))}
            </ConsoleTable>
            <details>
              <summary className="cursor-pointer text-sm text-sky-700">Totales</summary>
              <JsonBlock value={selected.totals} />
            </details>
          </section>
        ) : null}
      </div>
    </DashboardShell>
  );
}
