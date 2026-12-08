import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { JsonBlock, formatDateTime } from "@/components/admin-console";
import { getPaymentIntentDetail } from "@/server/admin/payments-console";
import { requireAdminPage } from "../../require-admin";

export const dynamic = "force-dynamic";

export default async function AdminPaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireAdminPage(`/admin/payments/${id}`);
  const detail = await getPaymentIntentDetail(id);
  if (!detail) notFound();

  return (
    <DashboardShell
      role="ADMIN_MEDIATOR"
      title={`Intent ${detail.id}`}
      subtitle="Detalle de solo lectura. No hay acciones disponibles en esta versión."
    >
      <div className="space-y-6">
        <Link href="/admin/payments" className="text-sm text-sky-700 underline">
          Volver a la lista
        </Link>

        <section className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
          <p>
            Estado: <strong>{detail.status}</strong>
          </p>
          <p>
            Provider: {detail.provider} ({detail.method})
          </p>
          <p>
            Fiat: {detail.fiatAmount} {detail.fiatCurrency}
          </p>
          <p>USDC: {detail.usdcAmount}</p>
          <p>
            Depósito: <span className="font-mono text-xs">{detail.depositRequestId}</span>
          </p>
          <p>
            Usuario: <span className="font-mono text-xs">{detail.userId}</span>
          </p>
          <p>Creado: {formatDateTime(detail.createdAt)}</p>
          <p>Expira: {formatDateTime(detail.expiresAt)}</p>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Timeline</h2>
          <ol className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
            {detail.timeline.map((event, index) => (
              <li key={`${event.type}-${index}`}>
                <span className="font-mono text-xs text-slate-500">{formatDateTime(event.at)}</span>{" "}
                <strong>{event.label}</strong>
                {event.detail ? <span className="text-slate-600"> - {event.detail}</span> : null}
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Errores</h2>
          {detail.errors.length === 0 ? (
            <p className="text-sm text-slate-500">Sin errores registrados.</p>
          ) : (
            <ul className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
              {detail.errors.map((error, index) => (
                <li key={index}>
                  [{error.source}] {formatDateTime(error.at)}: {error.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-800">
            Intentos del provider (payload redactado)
          </h2>
          <div className="space-y-3">
            {detail.attempts.map((attempt) => (
              <details key={attempt.id} className="rounded-xl border border-slate-200 bg-white p-3">
                <summary className="cursor-pointer text-sm">
                  {formatDateTime(attempt.createdAt)} - {attempt.providerEvent} (
                  {attempt.providerStatus})
                </summary>
                <div className="mt-2">
                  <JsonBlock value={attempt.rawPayload} />
                </div>
              </details>
            ))}
            {detail.attempts.length === 0 ? (
              <p className="text-sm text-slate-500">Sin intentos registrados.</p>
            ) : null}
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
