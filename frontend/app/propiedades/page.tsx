import Link from "next/link";
import { PropertyCard } from "@/components/property-card";
import { PublicHeader } from "@/components/public-header";
import { PROPERTY_TYPE_LABELS } from "@/lib/property-ui";
import { listPublicProperties } from "@/server/catalog/service";

export const dynamic = "force-dynamic";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string }> }) {
  const { q = "", tipo = "" } = await searchParams;
  const properties = await listPublicProperties({ query: q, type: tipo });
  const chipHref = (type: string) => {
    const params = new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { tipo: type } : {}) });
    const qs = params.toString();
    return qs ? `/propiedades?${qs}` : "/propiedades";
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <PublicHeader />

        <section className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Alojamientos con depósito protegido</h1>
            <p className="mt-1 text-sm text-slate-600">Explora sin crear cuenta. Solo te pedimos verificar tu correo cuando envías una solicitud.</p>
          </div>

          <form action="/propiedades" className="flex gap-2">
            {tipo && <input type="hidden" name="tipo" value={tipo} />}
            <input
              type="search" name="q" defaultValue={q} placeholder="Buscar por nombre o zona (ej. Tamarindo)"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
            />
            <button type="submit" className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700">Buscar</button>
          </form>

          <div className="flex flex-wrap gap-2 text-sm">
            {[["", "Todos"], ...Object.entries(PROPERTY_TYPE_LABELS)].map(([type, label]) => (
              <Link
                key={type || "all"} href={chipHref(type)}
                className={`rounded-full px-3.5 py-1.5 font-medium transition ${tipo === type ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"}`}
              >
                {label}
              </Link>
            ))}
          </div>
        </section>

        {properties.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="font-semibold text-slate-900">No encontramos alojamientos</p>
            <p className="mt-1 text-sm text-slate-600">
              {q || tipo ? "Prueba con otra búsqueda o quita los filtros." : "Todavía no hay alojamientos publicados."}
            </p>
            {(q || tipo) && <Link href="/propiedades" className="mt-3 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800">Ver todos</Link>}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {properties.map((property) => <PropertyCard key={property.id} property={property} />)}
          </div>
        )}
      </div>
    </main>
  );
}
