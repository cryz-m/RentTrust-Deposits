import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocumentActions } from "@/components/legal-document-actions";
import { SiteFooter } from "@/components/site-footer";
import {
  CANONICAL_TERMS_V2_TEXT,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_HASH,
  CURRENT_TERMS_VERSION,
} from "@/lib/legal-cr";

export const metadata: Metadata = {
  title: "Términos y Condiciones v2 | RentTrust Deposits",
  description:
    "Términos y condiciones del depósito de garantía para alojamientos temporales en Costa Rica (Ley 7527, Ley 7472, Ley 8968).",
};

export default function LegalTermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 text-slate-800 sm:px-6"
      >
        <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <header className="space-y-2 border-b border-slate-200 pb-5">
            <p className="text-xs font-semibold tracking-wider text-emerald-700 uppercase">
              Costa Rica · Versión {CURRENT_TERMS_VERSION}
            </p>
            <h1 className="text-2xl font-bold text-slate-900">
              Términos y Condiciones del Depósito de Garantía
            </h1>
            <p className="text-sm text-slate-600">
              Reglas aplicables al resguardo, verificación de evidencia, reclamos y devolución de
              depósitos de garantía en alojamientos temporales en Costa Rica.
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <p>
                <strong>Versión vigente:</strong>{" "}
                <span className="font-mono">{CURRENT_TERMS_VERSION}</span> ·{" "}
                <strong>Aviso de privacidad:</strong>{" "}
                <Link
                  href="/legal/privacy"
                  className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                >
                  {CURRENT_PRIVACY_VERSION}
                </Link>
              </p>
              <p className="mt-1 break-all">
                <strong>SHA-256 canónico:</strong>{" "}
                <code className="font-mono text-[11px] text-slate-800">{CURRENT_TERMS_HASH}</code>
              </p>
              <div className="mt-2">
                <LegalDocumentActions
                  filename={`renttrust-terminos-${CURRENT_TERMS_VERSION}.txt`}
                  content={CANONICAL_TERMS_V2_TEXT}
                  hash={CURRENT_TERMS_HASH}
                  downloadLabel="Descargar Términos v2 (.txt)"
                />
              </div>
            </div>
          </header>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
            <p className="font-semibold">Datos corporativos pendientes de confirmación antes de Mainnet</p>
            <p className="mt-1">
              «RentTrust Deposits» es el nombre comercial de la plataforma. Antes del lanzamiento en
              Mainnet y publicación definitiva se completarán con validación legal en Costa Rica:
              razón social, cédula jurídica, domicilio físico en Costa Rica y correo oficial de
              privacidad/DPO.
            </p>
          </div>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              1. Identidad del operador y alcance del servicio
            </h2>
            <p>
              La plataforma <strong>RentTrust Deposits</strong> (Razón social:{" "}
              <code>[PENDIENTE DE CONFIRMACIÓN]</code>; Cédula jurídica:{" "}
              <code>[PENDIENTE DE CONFIRMACIÓN]</code>; Domicilio físico en Costa Rica:{" "}
              <code>[PENDIENTE DE CONFIRMACIÓN]</code>; Correo de privacidad/DPO:{" "}
              <code>[PENDIENTE DE CONFIRMACIÓN]</code>) provee infraestructura tecnológica para
              resguardar temporalmente depósitos de garantía reembolsables vinculados a reservas de
              alojamiento temporal.
            </p>
            <p>
              La plataforma no actúa como parte arrendadora ni propietaria del inmueble; facilita el
              enlace de depósito, el resguardo en escrow, el registro documental de evidencia y, en
              caso de objeción, la mediación administrativa imparcial.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              2. Naturaleza del hospedaje temporal (Ley N.º 7527)
            </h2>
            <p>
              El presente depósito corresponde exclusivamente a una estadía de hospedaje turístico o
              alojamiento temporal con fecha fija de ingreso y salida, excluido del régimen de
              arrendamiento de vivienda ordinaria conforme a la Ley General de Arrendamientos Urbanos
              y Suburbanos (Ley N.º 7527).
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              3. Transparencia, información previa y derecho de retracto (Ley N.º 7472 · MEIC)
            </h2>
            <p>
              En cumplimiento de la Ley de Promoción de la Competencia y Defensa Efectiva del
              Consumidor (Ley N.º 7472), el huésped conoce de previo el monto exacto del depósito, la
              moneda, los conceptos cubiertos, el plazo de revisión posterior al check-out y las
              reglas de devolución automática sin costos ocultos.
            </p>
            <p>
              <strong>Aviso sobre derecho de retracto (Art. 40, Ley N.º 7472):</strong> cuando la
              contratación se realice por medios a distancia y resulte jurídicamente aplicable el
              artículo 40 de la Ley N.º 7472, el consumidor conserva su derecho de información veraz
              y de desistimiento o retracto dentro de los términos legales antes de que la estadía o
              el servicio de resguardo quede ejecutado, sin perjuicio de las condiciones de
              cancelación informadas previamente por el alojamiento.
            </p>
            <p>
              <strong>Cancelaciones antes del check-in:</strong> el depósito es reembolsable si el
              huésped cancela con 48 horas o más de anticipación, o si cancela el anfitrión. Si el
              huésped cancela con menos de 48 horas, no es reembolsable y se retiene a favor del
              anfitrión (sujeto a 13% de IVA).
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              4. Moneda, red blockchain y estructura de comisiones
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Moneda y red:</strong> los depósitos en escrow se resguardan en{" "}
                <strong>USDC</strong> sobre la red <strong>Stellar</strong> mediante contratos
                inteligentes de liberación única (<em>single-release</em>) operados con{" "}
                <strong>Trustless Work</strong> (en red de pruebas TESTNET o producción MAINNET
                según el entorno configurado).
              </li>
              <li>
                <strong>Comisiones transparentes:</strong> al liquidar o liberar un escrow, el
                protocolo deduce on-chain la comisión de protocolo de{" "}
                <strong>Trustless Work (0.3 %)</strong> y, cuando corresponda, la comisión de
                plataforma informada previamente en el detalle de la operación.
              </li>
              <li>
                <strong>Rieles locales:</strong> si el huésped utiliza un riel local de pago o
                conversión (como SINPE Móvil o tarjeta), los eventuales costos del proveedor de
                pago se muestran antes de confirmar.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              5. Separación fiscal y custodia (Ministerio de Hacienda)
            </h2>
            <p>
              <strong>
                Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea
                reembolsable):
              </strong>{" "}
              los fondos depositados permanecen en resguardo temporal como garantía reembolsable y no
              constituyen contraprestación, ingreso gravable ni pago por servicios de hospedaje
              mientras se mantengan en custodia o sean devueltos al huésped.
            </p>
            <p>
              En caso de aplicarse una retención por consumo extra o renta/estadía pendiente, el
              alojamiento debe emitir el comprobante electrónico correspondiente ante el Ministerio
              de Hacienda con IVA del 13%. Cuando la retención corresponda a indemnización o
              reposición por daños físicos o llaves/accesos, el alojamiento debe verificar con su
              asesor fiscal la emisión de comprobantes aplicables.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              6. Ventanas de evidencia, reclamos y proceso de disputas
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Evidencia de llegada:</strong> tras el check-in, el huésped dispone de la
                ventana configurada para subir fotografías de respaldo del estado inicial del
                alojamiento.
              </li>
              <li>
                <strong>Liberación automática:</strong> si el anfitrión no presenta un reclamo
                documentado dentro de la ventana de revisión posterior al check-out, el depósito se
                libera íntegro automáticamente.
              </li>
              <li>
                <strong>Reclamo y respuesta en 48 horas:</strong> si el anfitrión registra un reclamo
                con evidencia dentro del plazo, el huésped cuenta con <strong>48 horas</strong> para
                aceptar la retención propuesta u objetarla con sus pruebas.
              </li>
              <li>
                <strong>Mediación:</strong> ante objeción o vencimiento de las 48 horas sin
                respuesta, el caso escala a un mediador asignado (<code>ADMIN_MEDIATOR</code>), quien
                determina la distribución final entre anfitrión y huésped con base en la evidencia
                documental y registra la resolución on-chain.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              7. Plazos de conservación y retención de registros
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Depósitos, consentimientos y auditoría:</strong> se conservan durante la
                estadía, la ventana de revisión o disputa y los plazos legales, contables y de
                prescripción aplicables en Costa Rica.
              </li>
              <li>
                <strong>Verificación KYC cifrada:</strong> los documentos opcionales de identidad se
                almacenan cifrados con un plazo base de retención de <strong>365 días</strong>{" "}
                (extensible únicamente ante disputa activa o retención legal ordenada por autoridad),
                tras lo cual se eliminan o anonimizan.
              </li>
              <li>
                <strong>Registros de seguridad y acceso:</strong> se conservan por un plazo operativo
                limitado para prevención de fraude y auditoría técnica.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed">
            <h2 className="text-base font-bold text-slate-900">
              8. Consentimiento electrónico y datos personales (Ley N.º 8968 · PRODHAB)
            </h2>
            <p>
              Al aceptar estos términos, la plataforma registra un comprobante auditable con la
              versión y huella SHA-256 de los Términos y del{" "}
              <Link
                href="/legal/privacy"
                className="font-semibold text-emerald-700 underline hover:text-emerald-800"
              >
                Aviso de Privacidad
              </Link>
              , el alcance del consentimiento, la fecha y hora UTC del servidor, dirección IP, agente
              de usuario, identificador de usuario/sesión, verificación OTP y método de aceptación.
            </p>
            <p>
              En cumplimiento de la Ley N.º 8968, el titular puede ejercer sus derechos de acceso,
              rectificación, cancelación y oposición (ARCO) o revocar su consentimiento en los
              términos descritos en nuestro{" "}
              <Link
                href="/legal/privacy"
                className="font-semibold text-emerald-700 underline hover:text-emerald-800"
              >
                Aviso de Privacidad
              </Link>
              .
            </p>
          </section>

          <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
            <nav aria-label="Enlaces legales y de navegación">
              <ul className="flex flex-wrap gap-x-5 gap-y-2">
                <li>
                  <Link
                    href="/legal/privacy"
                    className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                  >
                    Aviso de privacidad
                  </Link>
                </li>
                <li>
                  <Link
                    href="/legal/accessibility"
                    className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                  >
                    Declaración de accesibilidad
                  </Link>
                </li>
                <li>
                  <Link
                    href="/"
                    className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                  >
                    Volver al inicio
                  </Link>
                </li>
              </ul>
            </nav>
          </footer>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
