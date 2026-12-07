import Link from "next/link";
import { formatAutoReturnWindow, formatPublicAmount } from "@/lib/deposit-ui";
import { propertyTypeLabel } from "@/lib/property-ui";
import type { PublicPropertyDto } from "@/server/catalog/service";

export function PropertyCard({ property }: { property: PublicPropertyDto }) {
  const { metadata } = property;
  return (
    <Link
      href={`/propiedades/${property.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      {metadata.photoUrl ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={metadata.photoUrl} alt={property.name} className="h-44 w-full object-cover" />
      ) : (
        <div className="flex h-44 items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-3xl font-bold text-emerald-700/40">
          {property.name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-semibold text-slate-900 group-hover:text-emerald-700">{property.name}</h2>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">{propertyTypeLabel(property.type)}</span>
        </div>
        {property.address && <p className="text-sm text-slate-500">{property.address}</p>}
        {metadata.summary && <p className="line-clamp-2 text-sm text-slate-600">{metadata.summary}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs">
          {property.defaultDepositAmount != null && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">
              Depósito {formatPublicAmount(property.defaultDepositAmount, property.currency)}
            </span>
          )}
          <span className="text-slate-500">{formatAutoReturnWindow(property.reviewWindowHours)}</span>
        </div>
      </div>
    </Link>
  );
}
