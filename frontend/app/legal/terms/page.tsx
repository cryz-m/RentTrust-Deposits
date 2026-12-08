import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { CURRENT_TERMS_VERSION } from "@/lib/legal-cr";

export default function LegalTermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 text-slate-800 sm:px-6">
      <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <header className="space-y-1 border-b border-slate-200 pb-4">
          <p className="text-sm font-semibold text-emerald-700">Costa Rica, versión {CURRENT_TERMS_VERSION}</p>
          <h1 className="text-2xl font-bold text-slate-900">Términos y Condiciones del Depósito de Garantía</h1>
          <p className="text-sm text-slate-600">Reglas aplicables al resguardo y devolución de depósitos en alojamientos temporales.</p>
        </header>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">1. Naturaleza del hospedaje (Ley N.º 7527)</h2>
          <p>
            El presente depósito corresponde exclusivamente a una estadía de hospedaje turístico o alojamiento temporal con fecha fija de ingreso y salida,
            excluido del régimen de arrendamiento de vivienda ordinaria conforme a la Ley General de Arrendamientos Urbanos y Suburbanos (Ley N.º 7527).
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">2. Transparencia y defensa del consumidor (Ley N.º 7472 · MEIC)</h2>
          <p>
            En cumplimiento de la Ley de Promoción de la Competencia y Defensa Efectiva del Consumidor (Ley N.º 7472), el huésped conoce de previo el monto
            exacto del depósito, los conceptos cubiertos, el plazo de revisión posterior al check-out y las reglas de devolución automática sin cargos ocultos.
          </p>
          <p>
            Si el anfitrión no presenta un reclamo documentado dentro de la ventana de revisión acordada, el depósito se libera automáticamente de forma íntegra.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">3. Separación fiscal y custodia (Ministerio de Hacienda)</h2>
          <p>
            <strong>Garantía en custodia (exenta de IVA):</strong> los fondos depositados permanecen en resguardo temporal como garantía reembolsable y no
            constituyen ingreso gravable ni pago por servicios de hospedaje mientras se mantengan en custodia o sean devueltos al huésped.
          </p>
          <p>
            En caso de aplicarse una retención parcial o total aprobada por daños o cargos cubiertos, el alojamiento es responsable de emitir la factura
            electrónica correspondiente ante el Ministerio de Hacienda por el monto efectivamente retenido.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">4. Registro de consentimiento, revisión interna y RAC (Ley N.º 7727)</h2>
          <p>
            Al aceptar estos términos, se registra la versión vigente, fecha y hora exacta, dirección IP y agente de usuario como respaldo verificable. Las
            disputas se evalúan mediante un procedimiento de revisión interna no vinculante con base en evidencia fotográfica de llegada y salida.
          </p>
          <p>
            Cualquier propuesta de distribución emitida por un revisor interno requiere el consentimiento expreso y bilateral de anfitrión y huésped antes de
            ejecutar movimientos en el escrow. Cualquiera de las partes puede apelar por escrito dentro del plazo indicado, manteniendo los fondos en custodia
            y dejando a salvo el sometimiento voluntario posterior al conflicto (opt-in) ante un centro RAC acreditado o la vía judicial conforme a la Ley N.º 7727.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">5. Protección de datos personales (Ley N.º 8968 · PRODHAB)</h2>
          <p>
            En cumplimiento de la Ley de Protección de la Persona frente al Tratamiento de sus Datos Personales (Ley N.º 8968), los datos recopilados
            (nombre, correo electrónico, teléfono, documento opcional de identificación, dirección IP y agente de usuario) se utilizan exclusivamente para
            gestionar el depósito de garantía, verificar la identidad de las partes y resolver eventuales reclamos.
          </p>
          <p>
            El titular puede solicitar el acceso, rectificación o eliminación de sus datos personales una vez concluido el período de resguardo y las
            obligaciones legales de auditoría aplicables.
          </p>
        </section>

        <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
          <nav aria-label="Enlaces legales y de navegación">
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              <li>
                <Link href="/legal/accessibility" className="font-semibold text-emerald-700 underline hover:text-emerald-800">Declaración de accesibilidad</Link>
              </li>
              <li>
                <Link href="/" className="font-semibold text-emerald-700 underline hover:text-emerald-800">Volver al inicio</Link>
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
