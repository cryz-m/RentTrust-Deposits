# Auditoría estática WCAG 2.2 AA: flujos públicos y de huésped

Issue de referencia: #88. Alcance de esta revisión: lectura de código de `/`, `/login`, `/d/[slug]`,
`/mis-solicitudes`, el flujo de pago del huésped y las páginas legales. No incluye pruebas con
lector de pantalla, zoom al 200 % ni dispositivos reales (ver "Pendiente").

Método: revisión manual de componentes, cálculo de contraste de los tokens de `globals.css`
y verificación de la baseline ya existente (commit `244fa61`: skip link, `lang="es"`, foco global
`:focus-visible`, `prefers-reduced-motion`, etiquetas, `aria-pressed`, `role="alert"` en login).

Severidad: **Alta** bloquea o confunde a usuarios de tecnología de asistencia; **Media** degrada la
experiencia; **Baja** mejora menor.

## Verificado sin hallazgos

| Criterio | Evidencia |
| --- | --- |
| 1.4.3 Contraste (texto) | Blanco sobre `emerald-600` 6.10:1; `emerald-700` sobre blanco 8.07:1; `slate-500` sobre blanco 5.38:1 y sobre `slate-50` 4.86:1; `emerald-200` sobre `emerald-900` 7.53:1; `rose-700` sobre `rose-50` 5.72:1. Todos >= 4.5:1. `slate-400` (3.06:1) no se usa para texto en flujos públicos. |
| 2.4.1 Saltar bloques | `app/layout.tsx:24` enlace a `#main-content`; cada página expone `<main id="main-content" tabIndex={-1}>`. |
| 2.4.7 / 2.4.11 Foco visible | `app/globals.css` `:focus-visible` con contorno de 3 px, fuera de capas, no anulado por `outline-none`. |
| 3.1.1 Idioma | `app/layout.tsx:21` `lang="es"`. |
| 2.3.3 / 2.2.2 Movimiento | `@media (prefers-reduced-motion: reduce)` en `globals.css`. |
| 1.1.1 Imágenes | `property-card.tsx:23`, `guest-deposit-portal.tsx` (foto con alt descriptivo); decorativas con `alt=""`/`aria-hidden`. |
| 1.3.1 Jerarquía | Una `h1` por página; tarjetas con nivel configurable (`headingLevel`) para no saltar niveles en `/`. |
| 4.1.2 Controles | Selección de método de pago con `aria-pressed` (`guest-payment-flow.tsx:279`); disclosure con `aria-expanded`/`aria-controls` (`guest-claim-response-card.tsx:140`); galería con `<dialog>` modal y etiquetas por botón. |
| 2.5.8 Tamaño de objetivo | Botones y campos con `min-h-[44px]`/`48px`. |

## Hallazgos

| ID | Ubicación | Criterio WCAG | Severidad | Descripción | Estado |
| --- | --- | --- | --- | --- | --- |
| A-01 | `components/stay-request-form.tsx` (campos nombre, correo, teléfono) y `components/guest-deposit-portal.tsx` (lista `fields`) | 1.3.5 Identificar el propósito de la entrada (AA) | Alta | Campos de datos personales sin `autocomplete`; los usuarios con discapacidad cognitiva o motriz no pueden autocompletar. | Corregido (`name`, `email`, `tel`; documento `off`) |
| A-02 | `components/stay-request-form.tsx` (mensaje de error en pasos `form` y `verify`) | 4.1.3 Mensajes de estado (AA) | Alta | Errores insertados dinámicamente sin `role="alert"`; un lector de pantalla no los anuncia. | Corregido |
| A-03 | `components/stay-request-form.tsx` (paso `sent`) | 4.1.3 | Alta | La confirmación "Solicitud enviada" reemplaza el formulario sin anuncio. | Corregido (`role="status"`) |
| A-04 | `components/guest-deposit-portal.tsx` (estado de carga) y `components/guest-stay-requests.tsx` (carga y error) | 4.1.3 | Alta | Textos de carga y de error de `fetch` sin región viva. | Corregido (`role="status"` / `role="alert"`) |
| A-05 | `components/guest-claim-response-card.tsx` (adjuntar foto) | 2.4.7 Foco visible; 4.1.3 | Alta | El `<input type="file">` es `sr-only` dentro de una etiqueta sin indicador de foco propio, y el contador de fotos subidas no se anuncia. | Corregido (`focus-within` en la etiqueta y `role="status"` en el texto) |
| A-06 | `components/otp-login-card.tsx` (correo y código) | 3.3.1 Identificación de errores (A) | Media | El error está asociado con `aria-describedby` pero el campo no expone `aria-invalid`. | Corregido |
| A-07 | `components/stay-request-form.tsx` ("Volver a la solicitud") | 2.5.8 Tamaño de objetivo mínimo (AA) | Media | Botón de texto sin altura mínima. | Corregido (`min-h-[44px]`) |
| A-08 | `app/legal/accessibility/page.tsx` sección 5 | Transparencia / sin afirmaciones no verificables | Alta | La declaración publicaba `accesibilidad@renttrust.app` y un plazo de cinco días hábiles; el correo no existe en ninguna otra parte del código ni de la documentación (el aviso de privacidad declara su correo como "pendiente de confirmación"). | Corregido: se retiró el correo y el plazo; la página indica canal pendiente de confirmación y deriva al anfitrión o al soporte habitual. Requiere decisión del responsable del servicio |
| A-09 | `app/legal/privacy/page.tsx` (pie) | 3.2.3 Navegación coherente | Baja | La página de privacidad no enlazaba la declaración de accesibilidad. | Corregido |
| A-10 | `components/site-footer.tsx`, `components/public-footer.tsx` (enlaces `text-xs`) | 2.5.8 | Baja | Enlaces de pie de página con área menor a 24 px de alto; cumplen por espaciado entre objetivos pero con margen estrecho. | Pendiente |
| A-11 | `components/guest-deposit-portal.tsx:269` y formularios (errores de servidor) | 3.3.1 / 3.3.3 | Media | Un único mensaje global de error; no se asocia a cada campo ni se mueve el foco al error al enviar. | Pendiente |
| A-12 | `components/photo-gallery.tsx` (franja móvil con `overflow-x-auto`) | 2.1.1 Teclado; 1.4.10 Reflow | Media | La región desplazable no declara rol/nombre; el acceso por teclado depende de los botones internos. Requiere prueba real. | Pendiente |
| A-13 | `components/guest-deposit-portal.tsx` (pasos 1-3) | 2.4.3 Orden del foco; 3.2.2 | Media | El paso 1 no mueve el foco al encabezado tras errores de envío; pasos 2 y 3 sí lo hacen. | Pendiente |
| A-14 | Descarga de comprobante (`guest-payment-flow.tsx:129`) | 1.1.1 / 1.3.1 | Baja | Se entrega `.txt` sin estructura; es accesible como texto plano pero no hay alternativa en HTML. | Pendiente |
| A-15 | Todas las rutas | 1.4.4 Cambio de tamaño del texto, 1.4.10 Reflow, 2.5.7 Movimientos de arrastre | Media | No verificables por lectura estática. | Pendiente de prueba manual |

## Conteo

| Severidad | Total | Corregidos | Pendientes |
| --- | --- | --- | --- |
| Alta | 6 | 6 | 0 |
| Media | 6 | 2 | 4 |
| Baja | 3 | 1 | 2 |

Nota: A-15 agrupa tres criterios y cuenta como un hallazgo.

## Pendiente fuera de este PR

- **Campo de accesibilidad del hospedaje.** El esquema actual ya incluye `accessibilityFeatures` y
  `accessibilityNotes` (visibles en `/d/[slug]`), pero el requisito del issue #88 de un campo
  estructurado y obligatorio requiere cambio de esquema y migración; se difiere a un PR propio.
- **Correo o canal dedicado de accesibilidad.** Debe confirmarlo el responsable del servicio antes de
  publicarlo en la declaración (ver A-08).
- **Revisión de claims y consentimiento de imagen** (requisito del issue): análisis legal, no código.
- **Pruebas manuales:** lector de pantalla (VoiceOver/NVDA), zoom al 200 %, teclado completo en
  `/d/[slug]` y la galería, y verificación en móvil.
- Superficies no cubiertas: panel de anfitrión (`/dashboard`), administración (`/admin`).
