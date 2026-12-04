import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { getHealthStatus } from "@/server/health";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const health = getHealthStatus();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-slate-200 bg-white/90 p-8 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
          Fase 0 · Base verificada
        </span>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900">
          RentTrust Deposits
        </h1>
        <p className="mt-2 text-base text-slate-600">
          Infraestructura base de Next.js, TypeScript y Tailwind CSS para depósitos de garantía en
          hoteles y Airbnb con Trustless Work en Stellar.
        </p>

        <section className="mt-8 grid gap-3 sm:grid-cols-2" aria-label="Estado del sistema">
          <StatusBadge label="API Health" value={health.status.toUpperCase()} tone="success" />
          <StatusBadge label="Red Stellar" value={health.stellarNetwork} />
          <StatusBadge label="Entorno" value={health.environment} />
          <StatusBadge label="Servicio" value={health.service} />
        </section>

        <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-6 text-sm">
          <Link
            href="/api/health"
            className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 font-medium text-white transition hover:bg-slate-800"
          >
            Verificar /api/health
          </Link>
          <span className="font-mono text-xs text-slate-500">
            Última verificación: {health.timestamp}
          </span>
        </div>
      </div>
    </main>
  );
}
