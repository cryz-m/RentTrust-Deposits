import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { getHealthStatus } from "@/server/health";

const linkClass =
  "text-slate-600 underline-offset-2 transition hover:text-slate-900 hover:underline";

export function PublicFooter() {
  const { stellarNetwork } = getHealthStatus();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-200 pt-8 pb-4 text-sm">
      <div className="grid gap-8 sm:grid-cols-[1.5fr_1fr_1fr]">
        <div className="space-y-3">
          <BrandMark priority={false} />
          <p className="max-w-xs text-slate-500">
            Depósitos de garantía en escrow para hoteles y Airbnb, con Trustless Work sobre Stellar.
          </p>
        </div>

        <nav aria-label="Explorar" className="space-y-2">
          <p className="font-semibold text-slate-900">Explorar</p>
          <ul className="space-y-1.5">
            <li>
              <Link href="/propiedades" className={linkClass}>
                Alojamientos
              </Link>
            </li>
            <li>
              <Link href="/mis-solicitudes" prefetch={false} className={linkClass}>
                Mis solicitudes
              </Link>
            </li>
            <li>
              <Link href="/dashboard" prefetch={false} className={linkClass}>
                Panel de anfitrión
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Legal" className="space-y-2">
          <p className="font-semibold text-slate-900">Legal</p>
          <ul className="space-y-1.5">
            <li>
              <Link href="/legal/terms" className={linkClass}>
                Términos y condiciones
              </Link>
            </li>
            <li>
              <Link href="/legal/privacy" className={linkClass}>
                Aviso de privacidad
              </Link>
            </li>
            <li>
              <Link href="/legal/accessibility" className={linkClass}>
                Declaración de accesibilidad
              </Link>
            </li>
            <li>
              <a href="mailto:soporte@renttrust.app" className={linkClass}>
                soporte@renttrust.app
              </a>
            </li>
          </ul>
        </nav>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
        <span>
          © {year} RentTrust Deposits ·{" "}
          <Link href="/legal/privacy#contacto" className={linkClass}>
            Contacto legal y privacidad
          </Link>
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            Servicio operativo
          </span>
          <span>Red Stellar: {stellarNetwork}</span>
        </div>
      </div>
    </footer>
  );
}
