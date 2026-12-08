import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/server/auth/session";
import { PropertyCatalog } from "@/components/property-catalog";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";

export const dynamic = "force-dynamic";

const FLOW_STEPS = [
  {
    step: "1",
    title: "El anfitrión genera un link o QR",
    description:
      "Define el monto del depósito de garantía para su propiedad y lo comparte antes del check-in.",
  },
  {
    step: "2",
    title: "El huésped revisa y deposita",
    description:
      "Ve los detalles de la estadía primero, acepta los términos y verifica su correo recién al fondear.",
  },
  {
    step: "3",
    title: "Liberación automática o revisión interna",
    description:
      "Al finalizar la ventana de revisión tras el check-out, el depósito vuelve al huésped salvo reclamo con evidencia.",
  },
] as const;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tipo?: string }>;
}) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    let role: string | null = null;
    try {
      role = verifySessionToken(token)?.role ?? null;
    } catch {
      role = null;
    }
    if (role && role !== "GUEST") {
      redirect("/dashboard");
    }
  }

  const { q = "", tipo = "" } = await searchParams;

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl space-y-12">
        <PublicHeader />
        <main id="main-content" tabIndex={-1} className="space-y-12">
          <section
            aria-labelledby="hero-title"
            className="grid items-center gap-8 lg:grid-cols-[1.15fr_1fr]"
          >
            <div>
              <h1
                id="hero-title"
                className="text-4xl leading-[1.05] font-extrabold text-slate-900 sm:text-5xl"
              >
                Tu depósito de garantía no se queda con nadie.
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
                Queda guardado en escrow sobre Stellar mientras dura tu estadía y vuelve a ti solo,
                salvo que el anfitrión presente un reclamo con evidencia. Explora alojamientos sin
                crear cuenta.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href="#alojamientos"
                  className="inline-flex min-h-[48px] items-center rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                  Ver alojamientos
                </a>
                <Link
                  href="/login?role=HOST&next=/dashboard"
                  prefetch={false}
                  className="inline-flex min-h-[48px] items-center rounded-xl border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-900 transition hover:bg-slate-100"
                >
                  Soy anfitrión
                </Link>
              </div>
            </div>

            <figure
              aria-label="Ciclo de un depósito"
              className="relative overflow-hidden rounded-2xl bg-emerald-900 p-6 text-emerald-50 sm:p-7"
            >
              <div className="flex items-center justify-between border-b border-dashed border-emerald-700 pb-4">
                <p className="font-display text-lg font-semibold">Tu depósito</p>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-sun-400 px-2.5 py-1 text-xs font-bold text-slate-900">
                  <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5 fill-current">
                    <path d="M5 7V5a3 3 0 1 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z" />
                  </svg>
                  En escrow
                </span>
              </div>
              <ol className="mt-5 space-y-5">
                {FLOW_STEPS.map((item, index) => (
                  <li key={item.step} className="relative flex gap-4">
                    {index < FLOW_STEPS.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-8 bottom-[-1.25rem] left-[0.9rem] w-px bg-emerald-700"
                      />
                    )}
                    <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-500 bg-emerald-900 text-xs font-bold text-emerald-200">
                      {item.step}
                    </span>
                    <div>
                      <p className="font-semibold text-white">{item.title}</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-emerald-200">
                        {item.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </figure>
          </section>

          <section
            id="alojamientos"
            aria-labelledby="catalog-title"
            className="scroll-mt-6 space-y-5"
          >
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 id="catalog-title" className="text-2xl font-bold text-slate-900">
                Alojamientos
              </h2>
              <Link
                href="/propiedades"
                className="text-sm font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
              >
                Ver catálogo completo
              </Link>
            </div>
            <PropertyCatalog query={q} type={tipo} basePath="/" anchor="#alojamientos" headingLevel="h3" />
          </section>

          <section
            aria-label="Para anfitriones"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"
          >
            <div className="max-w-xl">
              <h2 className="text-xl font-bold text-slate-900">¿Tienes un alojamiento?</h2>
              <p className="mt-1 text-sm text-slate-600">
                Publícalo, comparte un link con tus huéspedes y cobra el depósito en escrow sin
                manejar el dinero tú.
              </p>
            </div>
            <Link
              href="/login?role=HOST&next=/dashboard"
              prefetch={false}
              className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-slate-900 px-6 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              Ir al panel de anfitrión
            </Link>
          </section>
        </main>
        <PublicFooter />
      </div>
    </div>
  );
}
