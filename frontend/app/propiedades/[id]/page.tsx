import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicHeader } from "@/components/public-header";
import { StayRequestForm } from "@/components/stay-request-form";
import { formatAutoReturnWindow, formatPublicAmount } from "@/lib/deposit-ui";
import { propertyTypeLabel } from "@/lib/property-ui";
import { getPublicProperty } from "@/server/catalog/service";

export const dynamic = "force-dynamic";

export default async function PropertyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const property = await getPublicProperty(id);
  if (!property) notFound();
  const { metadata } = property;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <PublicHeader />
        <Link href="/propiedades" className="inline-block text-sm font-medium text-slate-600 hover:text-slate-900">← Volver a alojamientos</Link>

        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {metadata.photoUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={metadata.photoUrl} alt={property.name} className="h-64 w-full object-cover" />
            )}
            <div className="space-y-4 p-5 sm:p-6">
              <div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">{propertyTypeLabel(property.type)}</span>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{property.name}</h1>
                {property.address && <p className="text-sm text-slate-500">{property.address}</p>}
              </div>
              {metadata.summary && <p className="text-sm leading-relaxed text-slate-700">{metadata.summary}</p>}
              <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-500">Depósito de garantía</p>
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {property.defaultDepositAmount != null ? formatPublicAmount(property.defaultDepositAmount, property.currency) : "Lo define el anfitrión"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Devolución</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{formatAutoReturnWindow(property.reviewWindowHours)}</p>
                </div>
              </div>
              {metadata.coveredConcepts && metadata.coveredConcepts.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">El depósito cubre</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {metadata.coveredConcepts.map((item) => <span key={item} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{item}</span>)}
                  </div>
                </div>
              )}
              <ol className="space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                <li><span className="font-semibold text-slate-900">1.</span> Envías tu solicitud con las fechas.</li>
                <li><span className="font-semibold text-slate-900">2.</span> El anfitrión la aprueba y te llega un link por correo.</li>
                <li><span className="font-semibold text-slate-900">3.</span> Con ese link proteges tu depósito en escrow y lo usas durante toda la estadía.</li>
              </ol>
            </div>
          </section>

          <aside className="lg:sticky lg:top-6 lg:self-start">
            <StayRequestForm propertyId={property.id} propertyName={property.name} />
          </aside>
        </div>
      </div>
    </main>
  );
}
