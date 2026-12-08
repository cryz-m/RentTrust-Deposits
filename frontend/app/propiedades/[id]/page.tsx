import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicFooter } from "@/components/public-footer";
import { PhotoGallery } from "@/components/photo-gallery";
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
    <div className="min-h-screen px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <PublicHeader />
        <main id="main-content" tabIndex={-1} className="space-y-6">
          <Link
            href="/propiedades"
            className="inline-block text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            ← Volver a alojamientos
          </Link>

          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <PhotoGallery
                images={
                  metadata.galleryPhotos?.length
                    ? metadata.galleryPhotos
                    : metadata.photoUrl
                      ? [metadata.photoUrl]
                      : []
                }
                title={property.name}
              />
              <div className="space-y-4 p-5 sm:p-6">
                <div>
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                    {propertyTypeLabel(property.type)}
                  </span>
                  <h1 className="mt-2 text-3xl font-extrabold text-slate-900">{property.name}</h1>
                  {property.address && <p className="text-sm text-slate-500">{property.address}</p>}
                </div>
                {metadata.summary && (
                  <p className="text-sm leading-relaxed text-slate-700">{metadata.summary}</p>
                )}
                <div className="grid gap-3 rounded-xl border border-dashed border-slate-300 p-4 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-slate-500">Depósito de garantía</p>
                    <p className="mt-0.5 font-display text-xl font-bold text-slate-900">
                      {property.defaultDepositAmount != null
                        ? formatPublicAmount(property.defaultDepositAmount, property.currency)
                        : "Lo define el anfitrión"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Devolución</p>
                    <p className="mt-0.5 font-semibold text-emerald-700">
                      {formatAutoReturnWindow(property.reviewWindowHours)}
                    </p>
                  </div>
                </div>
                {metadata.coveredConcepts && metadata.coveredConcepts.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-500">El depósito cubre</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {metadata.coveredConcepts.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {(property.accessibility.features.length > 0 || property.accessibility.notes) && (
                  <section aria-labelledby="property-accessibility-heading">
                    <h2
                      id="property-accessibility-heading"
                      className="text-xs font-semibold text-slate-500"
                    >
                      Accesibilidad del alojamiento
                    </h2>
                    {property.accessibility.features.length > 0 && (
                      <ul className="mt-1.5 flex flex-wrap gap-1.5">
                        {property.accessibility.features.map((feature) => (
                          <li
                            key={feature}
                            className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                          >
                            {feature}
                          </li>
                        ))}
                      </ul>
                    )}
                    {property.accessibility.notes && (
                      <p className="mt-1.5 text-sm text-slate-700">{property.accessibility.notes}</p>
                    )}
                    <p className="mt-1.5 text-xs text-slate-500">
                      ¿Necesitas un ajuste?{" "}
                      <Link
                        href="/legal/accessibility#solicitar-ajuste"
                        className="font-semibold text-emerald-700 underline underline-offset-2"
                      >
                        Solicítalo aquí
                      </Link>
                      .
                    </p>
                  </section>
                )}
                <ol className="space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                  <li>
                    <span className="font-semibold text-slate-900">1.</span> Envías tu solicitud con
                    las fechas.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-900">2.</span> El anfitrión la aprueba
                    y te llega un link por correo.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-900">3.</span> Con ese link proteges
                    tu depósito en escrow y lo usas durante toda la estadía.
                  </li>
                </ol>
              </div>
            </section>

            <aside className="lg:sticky lg:top-6 lg:self-start">
              <StayRequestForm propertyId={property.id} propertyName={property.name} />
            </aside>
          </div>
        </main>
        <PublicFooter />
      </div>
    </div>
  );
}
