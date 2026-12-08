import Link from "next/link";
import { PropertyCard } from "@/components/property-card";
import { PROPERTY_TYPE_LABELS } from "@/lib/property-ui";
import { listPublicProperties } from "@/server/catalog/service";

type PropertyCatalogProps = {
  query: string;
  type: string;
  /** Route the search form and filter chips point to (e.g. "/" or "/propiedades"). */
  basePath: string;
  /** Optional hash fragment to preserve scroll position (e.g. "#alojamientos"). */
  anchor?: string;
  /** Heading level for each property card title. */
  headingLevel?: "h2" | "h3";
};

export async function PropertyCatalog({
  query,
  type,
  basePath,
  anchor = "",
  headingLevel = "h2",
}: PropertyCatalogProps) {
  const properties = await listPublicProperties({ query, type });
  const chipHref = (chipType: string) => {
    const params = new URLSearchParams({ ...(query ? { q: query } : {}), ...(chipType ? { tipo: chipType } : {}) });
    const qs = params.toString();
    return `${qs ? `${basePath}?${qs}` : basePath}${anchor}`;
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <form action={`${basePath}${anchor}`} className="flex gap-2">
          {type && <input type="hidden" name="tipo" value={type} />}
          <input
            type="search" name="q" defaultValue={query} placeholder="Buscar por nombre o zona (ej. Tamarindo)"
            aria-label="Buscar alojamientos" className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
          <button type="submit" className="min-h-[48px] rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white transition hover:bg-emerald-700">Buscar</button>
        </form>

        <div className="flex flex-wrap gap-2 text-sm">
          {[["", "Todos"], ...Object.entries(PROPERTY_TYPE_LABELS)].map(([chipType, label]) => (
            <Link
              key={chipType || "all"} href={chipHref(chipType)}
              aria-current={type === chipType ? "page" : undefined}
              className={`rounded-lg px-3.5 py-1.5 font-medium transition ${type === chipType ? "bg-emerald-600 text-white" : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100"}`}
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
            {query || type ? "Prueba con otra búsqueda o quita los filtros." : "Todavía no hay alojamientos publicados."}
          </p>
          {(query || type) && <Link href={`${basePath}${anchor}`} className="mt-3 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800">Ver todos</Link>}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((property) => <PropertyCard key={property.id} property={property} headingLevel={headingLevel} />)}
        </div>
      )}
    </div>
  );
}
