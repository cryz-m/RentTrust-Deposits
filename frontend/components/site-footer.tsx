import Link from "next/link";

interface SiteFooterProps {
  className?: string;
}

export function SiteFooter({ className = "" }: SiteFooterProps) {
  return (
    <footer className={`border-t border-slate-200 bg-white ${className}`}>
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-0.5">
          <p>RentTrust Deposits · Depósitos de garantía para hospedaje temporal.</p>
          <p className="text-slate-500">
            Contacto:{" "}
            <a
              href="mailto:soporte@renttrust.app"
              className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
            >
              soporte@renttrust.app
            </a>{" "}
            ·{" "}
            <Link
              href="/legal/privacy#contacto"
              className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
            >
              Canal legal y ARCO
            </Link>
          </p>
        </div>
        <nav aria-label="Enlaces legales">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            <li>
              <Link
                href="/legal/terms"
                className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Términos y condiciones
              </Link>
            </li>
            <li>
              <Link
                href="/legal/privacy"
                className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Aviso de privacidad
              </Link>
            </li>
            <li>
              <Link
                href="/legal/accessibility"
                className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Declaración de accesibilidad
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
