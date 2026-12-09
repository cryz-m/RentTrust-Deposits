import Link from "next/link";
import { LegalDocumentActions } from "@/components/legal-document-actions";
import { SiteFooter } from "@/components/site-footer";
import {
  CANONICAL_PRIVACY_V2_TEXT,
  CURRENT_PRIVACY_HASH,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  PRIVACY_EFFECTIVE_DATE,
} from "@/lib/legal-cr";

export const metadata = {
  title: "Aviso de Privacidad | RentTrust Deposits",
  description:
    "Cómo RentTrust Deposits recopila, usa, conserva y protege los datos personales de sus usuarios.",
};

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 text-slate-800 sm:px-6">
        <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <header className="space-y-2 border-b border-slate-200 pb-5">
            <p className="text-xs font-semibold tracking-wider text-emerald-700 uppercase">
              Costa Rica · Privacidad · Versión {CURRENT_PRIVACY_VERSION}
            </p>
            <h1 className="text-2xl font-bold text-slate-900">Aviso de Privacidad</h1>
            <p className="text-sm text-slate-600">
              Este aviso explica qué datos personales tratamos, para qué los usamos, con quién los
              compartimos y cómo puedes ejercer tus derechos.
            </p>
            <p className="text-xs text-slate-500">
              Última actualización: <time dateTime={PRIVACY_EFFECTIVE_DATE}>8 de diciembre de 2026</time> ·{" "}
              Términos vinculados:{" "}
              <Link href="/legal/terms" className="font-semibold text-emerald-700 underline hover:text-emerald-800">
                {CURRENT_TERMS_VERSION}
              </Link>
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <p className="break-all">
                <strong>SHA-256 canónico:</strong>{" "}
                <code className="font-mono text-[11px] text-slate-800">{CURRENT_PRIVACY_HASH}</code>
              </p>
              <div className="mt-2">
                <LegalDocumentActions
                  filename={`renttrust-privacidad-${CURRENT_PRIVACY_VERSION}.txt`}
                  content={CANONICAL_PRIVACY_V2_TEXT}
                  hash={CURRENT_PRIVACY_HASH}
                  downloadLabel="Descargar Aviso de Privacidad (.txt)"
                />
              </div>
            </div>
          </header>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
          <p className="font-semibold">Datos pendientes de confirmación antes de producción</p>
          <p className="mt-1">
            «RentTrust Deposits» es el nombre comercial utilizado por la plataforma. La razón
            social, cédula jurídica, domicilio legal y los canales formales de contacto y de
            derechos ARCO están pendientes de confirmación. Este aviso no debe publicarse como
            definitivo hasta completar esa información y validarlo con asesoría legal.
          </p>
        </div>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">1. Responsable del tratamiento</h2>
          <p>
            El responsable del tratamiento es <strong>RentTrust Deposits</strong>, en su calidad de
            operador de la plataforma de depósitos de garantía para alojamientos temporales. Las
            consultas de privacidad se atenderán por el canal que se habilite una vez confirmados
            los datos legales del responsable.
          </p>
          <p className="rounded-lg bg-slate-50 p-3 text-slate-700">
            <strong>Canal de privacidad:</strong> pendiente de confirmación (correo electrónico,
            formulario ARCO y dirección física).
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">2. Datos personales que tratamos</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Identificación y contacto:</strong> nombre, correo electrónico, teléfono,
              número de documento de identidad cuando se solicite, rol dentro de la plataforma
              (huésped, anfitrión o administrador/mediador).
            </li>
            <li>
              <strong>Reservas y depósitos:</strong> fechas de ingreso y salida, propiedad, monto y
              moneda del depósito, código de reserva, enlace público del depósito y estado de la
              operación.
            </li>
            <li>
              <strong>Evidencia:</strong> fotografías, archivos, notas, huellas digitales (hash),
              fechas y demás metadatos asociados a la llegada, salida o una disputa.
            </li>
            <li>
              <strong>Operaciones y billetera:</strong> direcciones públicas de billetera,
              identificadores de escrow, hashes de transacción y datos técnicos necesarios para
              operar con Stellar y Trustless Work.
            </li>
            <li>
              <strong>Autenticación y seguridad:</strong> códigos de un solo uso, cookies de sesión,
              dirección IP, agente de usuario, registros de acceso y eventos de seguridad.
            </li>
            <li>
              <strong>Consentimientos y comunicaciones:</strong> versión de los términos aceptada,
              fecha y hora, evidencia de aceptación, notificaciones y mensajes de soporte.
            </li>
          </ul>
          <p>
            No solicitamos datos sensibles para prestar el servicio. Si una fotografía de evidencia
            incluye personas o datos de terceros, pedimos cargarla únicamente cuando sea necesaria
            para documentar la llegada, la salida o una disputa.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">3. Finalidades del tratamiento</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Crear y administrar cuentas, autenticar usuarios y enviar códigos de acceso.</li>
            <li>
              Gestionar reservas, depósitos de garantía, liberaciones, retenciones y devoluciones.
            </li>
            <li>Recibir, almacenar y revisar evidencia de llegada, salida y disputas.</li>
            <li>Enviar notificaciones operativas y responder solicitudes de soporte.</li>
            <li>Prevenir fraude, abuso, accesos no autorizados y ataques automatizados.</li>
            <li>
              Cumplir obligaciones legales, contables, contractuales y requerimientos de autoridades
              competentes.
            </li>
            <li>
              Mejorar la seguridad y el funcionamiento de la plataforma mediante registros técnicos
              agregados o disociados.
            </li>
          </ul>
          <p>No vendemos datos personales ni los usamos para publicidad de terceros.</p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">4. Base legal</h2>
          <p>
            Tratamos datos personales conforme a la Ley N.º 8968, Ley de Protección de la Persona
            frente al tratamiento de sus datos personales, su reglamento y demás normativa aplicable
            en Costa Rica. Según el caso, la base legal puede ser:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>tu consentimiento libre, informado, específico y revocable;</li>
            <li>
              la ejecución de la relación contractual o de las medidas previas solicitadas por ti;
            </li>
            <li>
              el cumplimiento de obligaciones legales o requerimientos de autoridades competentes;
            </li>
            <li>
              el interés legítimo en prevenir fraude, proteger la plataforma y garantizar la
              seguridad de las operaciones, cuando no prevalezcan tus derechos.
            </li>
          </ul>
          <p>
            Cuando la base sea el consentimiento, puedes revocarlo en cualquier momento sin afectar
            la licitud del tratamiento previo.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">5. Conservación</h2>
          <p>
            Conservamos los datos durante el tiempo necesario para las finalidades descritas y para
            cumplir los plazos legales, contractuales y de prescripción aplicables. En particular:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              los datos de cuenta se conservan mientras la cuenta esté activa y durante el plazo
              necesario para atender obligaciones pendientes;
            </li>
            <li>
              los datos del depósito y la evidencia se conservan mientras la operación esté activa,
              durante la ventana de revisión o disputa y durante los plazos legales de conservación
              o prescripción que correspondan;
            </li>
            <li>
              los registros de seguridad se conservan por un plazo limitado y se eliminan o
              anonimizan cuando dejan de ser necesarios.
            </li>
          </ul>
          <p>
            Cuando un plazo concreto no esté definido por ley, se fijará en la política interna de
            retención y no se conservará el dato por más tiempo del necesario.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">6. Derechos ARCO y otros derechos</h2>
          <p>
            Puedes solicitar el <strong>acceso</strong> a tus datos, su{" "}
            <strong>rectificación</strong>, su <strong>cancelación</strong> cuando corresponda y
            oponerte a determinados tratamientos. También puedes revocar tu consentimiento y
            presentar una consulta o reclamo ante la autoridad de protección de datos competente.
          </p>
          <p>
            Para atender tu solicitud podremos verificar tu identidad y pedir la información mínima
            necesaria para localizar tus datos. Responderemos dentro del plazo legal aplicable. El
            canal formal de solicitudes está pendiente de confirmación, según lo indicado en la
            sección 1.
          </p>
          <p>
            Si consideras que no atendimos correctamente tu solicitud, puedes acudir a la Agencia de
            Protección de Datos de los Habitantes (PRODHAB) o a la autoridad que la sustituya.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">
            7. Encargados, proveedores y transferencias
          </h2>
          <p>
            Podemos compartir datos con proveedores que nos ayudan a operar la plataforma, bajo
            obligaciones de confidencialidad y seguridad. Entre las categorías de encargados se
            incluyen:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>alojamiento en la nube, bases de datos, almacenamiento de archivos y respaldos;</li>
            <li>envío de correos y códigos de autenticación;</li>
            <li>
              observabilidad y monitoreo de errores, configurado para redactar datos personales y
              credenciales;
            </li>
            <li>
              infraestructura de pagos, escrow y servicios de la red Stellar o Trustless Work;
            </li>
            <li>soporte, comunicaciones y herramientas internas estrictamente necesarias.</li>
          </ul>
          <p>
            Algunos proveedores pueden estar ubicados fuera de Costa Rica. En esos casos aplicamos
            medidas contractuales, organizativas y técnicas razonables para proteger los datos,
            conforme a la normativa aplicable. También podemos divulgar información cuando exista
            una obligación legal, una orden de autoridad competente o sea necesario para ejercer o
            defender derechos.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">8. Seguridad</h2>
          <p>
            Aplicamos medidas técnicas y organizativas razonables, como cifrado en tránsito, control
            de acceso, principio de mínimo privilegio, enlaces temporales para archivos, límites de
            solicitudes, registro de eventos y redacción de datos sensibles en la observabilidad.
            Ningún sistema es completamente infalible; por eso mantenemos un procedimiento interno
            de respuesta a incidentes y revisamos periódicamente nuestras medidas.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">9. Brechas de seguridad</h2>
          <p>
            Si detectamos una brecha que afecte datos personales, activaremos el procedimiento
            interno de respuesta, contención y evaluación. Cuando corresponda, notificaremos a las
            personas afectadas y a la autoridad competente sin dilación indebida, con la información
            disponible sobre el incidente, sus posibles consecuencias y las medidas recomendadas
            para mitigar el riesgo.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">10. Menores de edad</h2>
          <p>
            La plataforma está dirigida a personas mayores de edad con capacidad legal para
            contratar. No recopilamos deliberadamente datos de menores. Si detectamos una cuenta o
            un dato de un menor sin base legal, lo eliminaremos o lo trataremos conforme a la ley
            aplicable.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">11. Cambios a este aviso</h2>
          <p>
            Podemos actualizar este aviso para reflejar cambios en el servicio, en los proveedores o
            en la ley. Publicaremos la versión vigente con su fecha de actualización y, cuando el
            cambio sea material, lo comunicaremos por un medio razonable antes de que entre en
            vigencia.
          </p>
        </section>

        <section id="contacto" className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-slate-900">12. Contacto</h2>
          <p>
            Para consultas, solicitudes ARCO o reportes de seguridad, utiliza el canal de privacidad
            que se habilitará una vez confirmados los datos del responsable. Mientras tanto, no
            envíes documentos de identidad ni información sensible por canales informales.
          </p>
          <p className="rounded-lg bg-slate-50 p-3 text-slate-700">
            <strong>Responsable:</strong> RentTrust Deposits (Razón social y cédula jurídica pendientes de confirmación) ·{" "}
            <strong>Correo de privacidad/DPO:</strong> pendiente de confirmación ·{" "}
            <strong>Domicilio físico en Costa Rica:</strong> pendiente de confirmación.
          </p>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500">
          <span>RentTrust Deposits · Aviso de Privacidad ({CURRENT_PRIVACY_VERSION})</span>
          <span className="flex gap-4">
            <Link
              href="/"
              className="font-semibold text-emerald-700 underline hover:text-emerald-800"
            >
              Inicio
            </Link>
            <Link
              href="/legal/terms"
              className="font-semibold text-emerald-700 underline hover:text-emerald-800"
            >
              Términos
            </Link>
            <Link
              href="/legal/accessibility"
              className="font-semibold text-emerald-700 underline hover:text-emerald-800"
            >
              Accesibilidad
            </Link>
          </span>
        </footer>
      </article>
      </main>
      <SiteFooter />
    </div>
  );
}
