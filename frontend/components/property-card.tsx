import Link from "next/link";
import { formatAutoReturnWindow, formatPublicAmount } from "@/lib/deposit-ui";
import { propertyTypeLabel } from "@/lib/property-ui";
import type { PublicPropertyDto } from "@/server/catalog/service";

export function PropertyCard({
  property,
  headingLevel = "h2",
}: {
  property: PublicPropertyDto;
  headingLevel?: "h2" | "h3";
}) {
  const { metadata } = property;
  const Heading = headingLevel;
  return (
    <Link
      href={`/propiedades/${property.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-slate-300 hover:shadow-md"
    >
      <div className="relative">
        {metadata.photoUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={metadata.photoUrl} alt={property.name} className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="flex aspect-[4/3] items-end bg-emerald-900 p-4">
            <span className="font-display text-5xl font-bold leading-none text-emerald-300/60">{property.name.slice(0, 1).toUpperCase()}</span>
          </div>
        )}
        <span className="absolute top-3 left-3 rounded-md bg-white/95 px-2 py-0.5 text-xs font-semibold text-slate-800">
          {propertyTypeLabel(property.type)}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <Heading className="text-lg font-semibold leading-snug text-slate-900 group-hover:text-emerald-700">{property.name}</Heading>
        {property.address && <p className="text-sm text-slate-500">{property.address}</p>}
        {metadata.summary && <p className="line-clamp-2 text-sm text-slate-600">{metadata.summary}</p>}
        <dl className="mt-auto flex items-end justify-between gap-3 border-t border-dashed border-slate-200 pt-3 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Depósito</dt>
            <dd className="font-display text-base font-bold whitespace-nowrap text-slate-900">
              {property.defaultDepositAmount != null ? formatPublicAmount(property.defaultDepositAmount, property.currency) : "A definir"}
            </dd>
          </div>
          <div className="max-w-[9rem] text-right">
            <dt className="sr-only">Devolución</dt>
            <dd className="text-xs leading-snug text-emerald-700">{formatAutoReturnWindow(property.reviewWindowHours)}</dd>
          </div>
        </dl>
      </div>
    </Link>
  );
}
