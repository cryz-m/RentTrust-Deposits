import type { Metadata } from "next";
import Link from "next/link";
import { AccessibilityRequestForm } from "@/components/accessibility-request-form";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: "Declaración de accesibilidad | RentTrust Deposits",
  description:
    "Compromiso de RentTrust Deposits con la accesibilidad WCAG 2.2 nivel AA y canal para solicitar ajustes razonables.",
};

export default function AccessibilityPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 text-slate-800 sm:px-6"
      >
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <header className="space-y-1 border-b border-slate-200 pb-4">
            <p className="text-xs font-semibold tracking-wider text-emerald-800 uppercase">
              RentTrust Deposits
            </p>
            <h1 className="text-2xl font-bold text-slate-900">Declaración de accesibilidad</h1>
            <p className="text-sm text-slate-600">Última actualización: 6 de diciembre de 2026.</p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">1. Compromiso</h2>
            <p>
              RentTrust Deposits busca que huéspedes, anfitriones y personal de mediación puedan
              usar la plataforma sin barreras, incluidas las personas que navegan con teclado,
              lectores de pantalla, ampliación, contraste alto o tecnologías de asistencia.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">2. Estado de conformidad</h2>
            <p>
              La interfaz se está alineando con las Pautas de Accesibilidad para el Contenido Web
              (WCAG) 2.2, nivel AA. Actualmente el estado es <strong>conformidad parcial</strong>:
              se corrigieron los problemas detectados en una primera revisión interna, pero todavía
              no se ha completado una auditoría formal con usuarios y tecnologías de asistencia.
            </p>
            <p>
              Los criterios de nivel A y AA son el objetivo de referencia. No se declara conformidad
              total hasta contar con evidencia de una evaluación independiente.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">3. Medidas implementadas</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Idioma de la página declarado como español (<code>lang=&quot;es&quot;</code>).
              </li>
              <li>
                Enlace para saltar al contenido principal y landmarks de navegación, cabecera y pie.
              </li>
              <li>Un encabezado principal por página y jerarquía de encabezados consistente.</li>
              <li>
                Formularios con etiquetas visibles o nombres accesibles, errores anunciados y campos
                obligatorios identificados.
              </li>
              <li>Indicador de foco visible para la navegación por teclado.</li>
              <li>Contraste reforzado en botones, enlaces, badges y textos secundarios.</li>
              <li>
                Imágenes con texto alternativo y gráficos decorativos ocultos a tecnologías de
                asistencia.
              </li>
              <li>
                Controles agrupados semánticamente y estados seleccionados expuestos con atributos
                ARIA.
              </li>
              <li>Respeto a la preferencia de movimiento reducido del sistema operativo.</li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">4. Limitaciones conocidas</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Algunos flujos con actualizaciones asíncronas todavía no anuncian todos los cambios
                de estado a lectores de pantalla.
              </li>
              <li>
                La revisión no incluyó pruebas con todos los navegadores, lectores de pantalla ni
                dispositivos móviles del mercado.
              </li>
              <li>
                El contenido generado por terceros, como comprobantes en PDF o enlaces externos,
                puede no cumplir los mismos criterios.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              5. Comentarios y solicitudes de ajuste
            </h2>
            <p>
              Si encuentras una barrera de accesibilidad o necesitas un ajuste razonable, completa
              el siguiente formulario. Respondemos en un máximo de 5 días hábiles. También puedes
              reportarlo al anfitrión de tu estadía.
            </p>
            <div id="solicitar-ajuste" className="scroll-mt-6">
              <AccessibilityRequestForm />
            </div>
            <p className="rounded-lg bg-slate-50 p-3 text-slate-700">
              <strong>Correo de accesibilidad:</strong> pendiente de confirmación. Se publicará aquí
              cuando el responsable del servicio confirme el canal dedicado, igual que el correo de
              privacidad del{" "}
              <Link
                href="/legal/privacy"
                className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Aviso de privacidad
              </Link>
              .
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">6. Evaluación y próxima revisión</h2>
            <p>
              Esta declaración se basa en una revisión interna semiautomática y manual del código y
              la interfaz. La próxima revisión incluirá pruebas de teclado, zoom al 200 %, contraste
              y recorridos con lector de pantalla. La declaración se actualizará cuando se complete
              esa evaluación.
            </p>
          </section>

          <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
            <nav aria-label="Enlaces legales y de navegación">
              <ul className="flex flex-wrap gap-x-5 gap-y-2">
                <li>
                  <Link
                    href="/legal/terms"
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                  >
                    Términos y condiciones
                  </Link>
                </li>
                <li>
                  <Link
                    href="/legal/privacy"
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                  >
                    Aviso de privacidad
                  </Link>
                </li>
                <li>
                  <Link
                    href="/"
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                  >
                    Volver al inicio
                  </Link>
                </li>
              </ul>
            </nav>
          </footer>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
