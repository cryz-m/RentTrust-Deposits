import { PropertyCatalog } from "@/components/property-catalog";
import { PublicFooter } from "@/components/public-footer";
import { PublicHeader } from "@/components/public-header";

export const dynamic = "force-dynamic";

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tipo?: string }>;
}) {
  const { q = "", tipo = "" } = await searchParams;

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <PublicHeader />
        <main id="main-content" tabIndex={-1} className="space-y-8">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 sm:text-4xl">
              Alojamientos con depósito protegido
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-600">
              Explora sin crear cuenta. Solo te pedimos verificar tu correo cuando envías una
              solicitud.
            </p>
          </div>

          <PropertyCatalog query={q} type={tipo} basePath="/propiedades" />
        </main>
        <PublicFooter />
      </div>
    </div>
  );
}
