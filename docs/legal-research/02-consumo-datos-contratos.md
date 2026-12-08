# 02 — Consumo, contratación electrónica, protección de datos, ciberseguridad y resolución de disputas

> **Nota sobre rutas (a la fecha de corte, 2026-12-06):** este memo cita `docs/escrow-roles.md`, `docs/payment-rails.md` y `docs/legal-compliance-cr.md`, que eran las rutas vigentes al redactarlo. Esos documentos se movieron y hoy están en [`docs/architecture/escrow-roles.md`](../architecture/escrow-roles.md), [`docs/payments/payment-rails.md`](../payments/payment-rails.md) y [`docs/legal/legal-compliance-cr.md`](../legal/legal-compliance-cr.md). Las citas del memo se conservan sin cambios porque describen el texto de esos documentos en la fecha del memo.

**Memo de investigación legal para revisión de abogado costarricense**

| Campo | Valor |
|---|---|
| Producto | RentTrust Deposits — depósitos de garantía para hospedaje de corta estancia, escrow no custodial en Stellar/Trustless Work, USDC, operación en Costa Rica |
| Fecha de corte | 2026-12-06 |
| Jurisdicción principal | Costa Rica |
| Alcance | Consumo y comercio electrónico; contratación electrónica y prueba; protección de datos; ciberseguridad; accesibilidad y publicidad; resolución de disputas; extraterritorialidad |
| Destinatario | Abogado/a costarricense para revisión, validación y opinión legal |
| Naturaleza | Investigación documental. **No es asesoría legal, no sustituye una opinión jurídica, no crea relación abogado-cliente.** |

> **Advertencia de uso.** Este memo identifica normas, obligaciones y riesgos, pero no concluye sobre hechos no verificados. Las afirmaciones marcadas **NO VERIFICADO** no deben usarse como base de decisión sin confirmación primaria o factual. Las normas y criterios cambian; la fecha de corte es 2026-12-06 y las URLs oficiales se listan en la sección 5.

---

## 0. Resumen ejecutivo

1. **El producto ya está dentro del perímetro de la Ley 7472 y su reglamento de comercio electrónico.** La información precontractual, el precio total, la confirmación, el perfeccionamiento, el comprobante y la claridad de las cláusulas son exigibles hoy, no solo cuando entre en vigor la Ley 10946. La página `/legal/terms` actual no cumple varios de esos mínimos. [L7472, arts. 32, 34, 37, 40, 42, 43, 46; R37899, arts. 181–191]
2. **La Ley 10946 es el cambio normativo más importante del período.** Fue publicada el 24-06-2026, pero su transitorio único la hace aplicable **12 meses después**, esto es, el **24-06-2027**. Como el paso a Mainnet puede ocurrir antes o después de esa fecha, el producto debe diseñarse ya para sus obligaciones de transparencia, precio, patrones oscuros, comprobante, seguridad de pagos, sistema de reclamaciones y responsabilidad de intermediarios. [L10946, arts. 1–56 y transitorio único]
3. **La premisa “Ley 10023 de ciberseguridad” es incorrecta.** La Ley 10023 (2021) es la ley que elimina las juntas directivas locales de los bancos del Estado; no regula ciberseguridad. Costa Rica **no tiene una ley general de ciberseguridad vigente** al 2026-12-06. El Decreto 45061-MICITT aplica a instituciones gubernamentales, no a una plataforma privada; la Ley 9048 tipifica delitos informáticos; la obligación de seguridad y de notificación de brechas relevante para RentTrust proviene de la Ley 8968 y su reglamento. [L10023; D45061; L9048; L8968, arts. 10–11; R37554, arts. 34–39]
4. **La Ley 8968 sigue siendo la Ley 8968 de 2011.** No se localizó una reforma integral vigente al corte. El expediente 25.826 (cifrado obligatorio y notificación de brechas en 72 horas) es un **proyecto en comisión**, no ley. Las notas que circulan sobre reformas aprobadas en septiembre de 2026 corresponden a El Salvador, no a Costa Rica. [L8968; R37554; La Gaceta, Alcance 139 del 16-10-2026; PRODHAB]
5. **El modelo actual de consentimiento es insuficiente.** Hay un solo checkbox de “términos” y un evento `TERMS_ACCEPTED`; no hay aviso de privacidad, consentimiento separado para datos, consentimiento de marketing, mecanismo ARCO, retención documentada ni contratos de encargado. La Ley 8968 exige consentimiento expreso, informado, específico, inequívoco e individualizado, y el reglamento impone la carga de probarlo al responsable. [L8968, art. 5; R37554, arts. 4–6]
6. **Hay una fuga de datos personales en el endpoint público de depósitos.** `GET /api/public/deposits/[slug]` devuelve nombre y correo del huésped, código de reserva, monto/motivo del último reclamo y metadatos de evidencia a cualquiera que tenga o adivine el slug. El slug usa solo 3 bytes aleatorios (24 bits) y no se observó rate limiting. Esto combina riesgo Ley 8968, riesgo de difamación por publicación de acusaciones no probadas y riesgo de seguridad física por dirección de propiedad. [Código: `app/api/public/deposits/[slug]/route.ts`; L8968, arts. 5–7, 9.3; CC, arts. 47–48; CP, arts. 146, 152]
7. **La evidencia no es defendible tal como está.** El hash SHA-256 lo aporta el cliente y el servidor no verifica que coincida con el archivo; `getEvidenceActor` acepta `x-actor-id`/`x-actor-role` como autenticación, de modo que un tercero puede invocar el rol `ADMIN_MEDIATOR`; el `AuditEvent` es mutable y no tiene cadena de hashes ni sello de tiempo. En juicio o ante la CNC, la plataforma no puede demostrar autoría, integridad y conservación con el estándar del CPC art. 45.1. [Código: `server/storage/presigned-s3.ts`, `server/auth/session.ts`, `prisma/schema.prisma`; CPC, art. 45.1; L8454, arts. 4, 6, 10]
8. **La “mediación” interna puede ser una decisión unilateral disfrazada.** `resolveDisputeSplit` permite que un `ADMIN_MEDIATOR` fije el split y ejecute la liberación on-chain sin constancia de consentimiento de ambas partes. Si se presenta como mediación, debe cumplir imparcialidad, conflicto de interés, confidencialidad y explicación de efectos (Ley 7727, arts. 13–14); si se presenta como arbitraje, requiere acuerdo arbitral y no puede imponerse en un contrato de adhesión (Ley 7472, art. 58; R37899, art. 104). [L7727; L7472; R37899, art. 104; L8937, art. 7]
9. **La cláusula arbitral preconfeccionada es un riesgo alto.** El reglamento de consumo califica como abusiva la imposición obligatoria del arbitraje en contratos de adhesión. La vía recomendable es arbitraje **opt-in posterior al conflicto**, con explicación de costos, sede, idioma y derechos, o mediación voluntaria sin renuncia a CNC/tribunales. [R37899, art. 104; L7472, arts. 42(g), 58]
10. **El régimen de datos de Costa Rica no es el GDPR.** No hay “interés legítimo” ni “ejecución del contrato” como bases generales; la regla es consentimiento expreso, salvo las excepciones tasadas. Tampoco hay adecuación europea para Costa Rica. Si hay huéspedes UE/Reino Unido o California, se activan capas adicionales (GDPR/UK GDPR/CCPA-CPRA), con SCCs, representante y avisos específicos. [L8968, art. 5; R37554, art. 4; GDPR, arts. 3, 6, 27, 44–46; Comisión Europea, lista de adecuación; CCPA, §1798.100 et seq.]
11. **La accesibilidad ya es exigible, aunque no haya norma técnica específica para web privada.** La Ley 7600, art. 50, obliga a instituciones públicas y privadas a que la información dirigida al público sea accesible; el CONAPDIS fiscaliza a entidades privadas que brindan servicios al público. WCAG 2.2 AA es el parámetro técnico razonable, no una ley. Además, la Ley 9742, art. 9(e), obliga a indicar si el hospedaje cumple la Ley 7600. [L7600, arts. 2, 50; L9303, art. 3(b); L9742, art. 9(e); L10946, arts. 2–3]
12. **La afirmación “Garantía en custodia (exenta de IVA)” no está verificada y no debe mantenerse como conclusión legal.** Es una calificación tributaria que requiere análisis de la Ley 9635, del tratamiento de depósitos reembolsables, de la retención por daños y de la factura electrónica. El memo no opina sobre IVA; solo advierte que el texto actual de los términos y de `buildFiscalReceiptBreakdown` afirma una consecuencia fiscal sin fuente. [Código: `lib/legal-cr.ts`; `app/legal/terms/page.tsx`; NO VERIFICADO]

---

## 1. Supuestos, alcance y método

### 1.1 Supuestos de producto

Se asume, con base en los archivos leídos:

- RentTrust es una persona jurídica costarricense (o una plataforma operada desde Costa Rica) que contrata con hosts y huéspedes.
- El servicio es un depósito de garantía reembolsable para una estadía de corta estancia; el principal no es precio del hospedaje ni ingreso de la plataforma.
- Los fondos se depositan en un escrow no custodial de Trustless Work sobre Stellar; la plataforma no toma custodia de fiat ni de USDC, y los rails de fondeo/pago son proveedores regulados independientes.
- El fee de plataforma es 100 bps (`platformFeeBps = 100`), configurable por Trustless Work.
- El huésped entrega nombre, email, teléfono y, opcionalmente, documento de identidad; se autentica con OTP por email o Google; recibe una wallet embebida (Privy o determinística en Testnet).
- La evidencia son fotos/PDF subidos a S3/R2 con un hash SHA-256 declarado por el cliente.
- Hay reclamos, mediación interna, liberación automática por cron y emails transaccionales vía Resend.
- La UI es en español; la operación es Costa Rica; el piloto es Testnet y el paso a Mainnet está previsto.
- Al corte, no se observaron cookies analíticas, píxeles de marketing ni campañas de email marketing.

### 1.2 Fuera de alcance

No se analizan en profundidad, y requieren opinión separada:

- **Regulación financiera y SUGEF/Ley 7786:** caracterización del escrow no custodial, del USDC, de los rails de fondeo/payout, y de si alguna actividad constituye intermediación financiera, captación o servicio de pago. La etiqueta “non-custodial” no resuelve por sí sola la calificación legal.
- **AML/KYC/OFAC y prevención de fraude:** obligaciones de los proveedores de pago, sanciones, PEP, beneficiario final.
- **Tributación:** IVA, renta, factura electrónica, retenciones, tratamiento de depósitos reembolsables y de montos retenidos por daños.
- **Licencias municipales, ICT, patente y hospedaje no tradicional:** solo se menciona la Ley 9742 en lo que toca a información al consumidor y accesibilidad.
- **Propiedad intelectual, marcas, derechos de autor sobre fotos.**
- **Contratos de trabajo, seguridad social y protección de datos de empleados.**
- **Publicidad electoral, servicios financieros, seguros y productos regulados.**

### 1.3 Método y convenciones

- Se priorizan fuentes primarias oficiales: Sistema Costarricense de Información Jurídica (SCIJ/PGR), Diario Oficial La Gaceta (Imprenta Nacional), PRODHAB, MICITT, MEIC, CONAPDIS, ICT, EUR-Lex, Comisión Europea, ICO y CPPA.
- Se usan fuentes secundarias solo para contexto o para identificar una norma; cuando la afirmación es jurídica, se cita la norma.
- **Vigente** = aplicable al corte. **Publicada, vigencia diferida** = publicada pero con entrada en vigor futura (Ley 10946). **Proyecto** = no es ley; no genera obligaciones exigibles.
- **NO VERIFICADO** = no se localizó fuente primaria suficiente, o la conclusión depende de hechos de despliegue no visibles en el repositorio.
- Las citas de la Ley 7472 usan la numeración vigente; cuando el texto consolidado conserva la numeración anterior entre paréntesis, se indica “antes”.
- Las citas de código se refieren a rutas del repositorio; no son fuentes legales.

---

## 2. Correcciones de premisa (leer primero)

### 2.1 La Ley 10023 no es de ciberseguridad

La Ley N.° 10023, del 26-10-2021, se titula **“Ley que elimina las juntas directivas locales de los bancos del Estado”**. Reforma los artículos 49 y 51 y deroga los artículos 50, 52 y 53 de la Ley 1644, Ley Orgánica del Sistema Bancario Nacional. No crea una autoridad de ciberseguridad, no impone deberes de incidentes y no regula plataformas digitales. [L10023; La Gaceta N.° 213 del 04-11-2021]

**Consecuencia:** cualquier checklist o memo que cite “Ley 10023” como marco de ciberseguridad debe corregirse. Para RentTrust, el marco relevante es:

- **Ley 9048** (delitos informáticos y conexos; reforma el Código Penal). [L9048]
- **Ley 8968 y Decreto 37554-JP** (deber de seguridad, confidencialidad y notificación de brechas). [L8968, arts. 10–11; R37554, arts. 34–39]
- **Decreto 45061-MICITT** (gobernanza y resiliencia cibernética de instituciones gubernamentales). **No aplica a una empresa privada**; puede servir como benchmark, pero no como obligación directa. [D45061, arts. 1–2]
- **Ley 10946** (desde 2027: seguridad en medios de pago, datos y principios de seguridad tecnológica). [L10946, arts. 3(d), 21, 28]
- **Proyecto 24.939** (ley marco de infraestructuras críticas y ciberseguridad): en trámite, no vigente. **NO VERIFICADO** su estado exacto al 2026-12-06; las fuentes legislativas lo ubican en comisión. [Expediente 24.939 — proyecto]

No se localizó una ley general de ciberseguridad costarricense vigente. La Estrategia Nacional de Ciberseguridad 2023–2027 y el CSIRT-CR son instrumentos de política y de coordinación, no una ley de deberes para el sector privado. [MICITT, Ciberseguridad; NO VERIFICADO en cuanto a obligatoriedad privada]

### 2.2 La Ley 10946 no está vigente todavía

La Ley N.° 10946, “Gobernanza de los Servicios Digitales y el Comercio Electrónico”, fue publicada en el Alcance N.° 80 a La Gaceta N.° 116 del **24-06-2026**. Su transitorio único dispone que entrará en vigor **12 meses después de su publicación** y que el Poder Ejecutivo debe reglamentarla en ese plazo. Por tanto:

- **Publicada:** 24-06-2026.
- **Aplicable:** 24-06-2027.
- **Reglamento:** pendiente al corte; **NO VERIFICADO** si se publicó después.
- **No confundir** con el régimen actual de comercio electrónico: hoy rigen la Ley 7472 y el Decreto 37899-MEIC, arts. 181–191; la Ley 10946 se sumará a ese marco y no lo deroga. [L10946, transitorio único; R37899, arts. 181–191]

**Consecuencia:** el producto no puede invocar la Ley 10946 como excusa para no cumplir hoy la Ley 7472. Pero debe incluir un plan de adecuación a la Ley 10946 antes de Mainnet si este ocurre después de junio de 2027.

### 2.3 La Ley 8968 sigue vigente; no confundir con reformas de El Salvador

La Ley N.° 8968, de 07-07-2011, y su reglamento (Decreto 37554-JP, reformado por 40008-JP de 2016 y 41582-JP de 2019) siguen siendo el marco costarricense. La página de normativa de PRODHAB, actualizada al 17-11-2026, sigue indicando que la Ley no ha sufrido reforma. [PRODHAB, Normativa; L8968; R37554]

Circulan notas de septiembre de 2026 sobre “reformas a la Ley para la Protección de Datos Personales” que eliminan el Delegado de Protección de Datos y crean un “Director de Protección de Datos” en la “Agencia de Ciberseguridad del Estado (ACE)”. Esas notas corresponden a **El Salvador**, no a Costa Rica. No deben importarse al memo ni al checklist. [ALTA, “Reformas a la Ley para la Protección de Datos Personales”, 29-09-2026; Mayora & Mayora, 18-09-2026; YSKL, 17-09-2026 — contexto El Salvador]

El expediente 25.826, publicado en el Alcance 139 a La Gaceta N.° 196 del 16-10-2026, propone reformar los artículos 10, 28, 30 y 31 y adicionar 10 bis/10 ter para exigir cifrado y notificación de brechas en 72 horas. Es un **proyecto en comisión**, no una ley vigente. [La Gaceta, Alcance 139 del 16-10-2026; PwC, 26-10-2026; BDO, 04-11-2026]

**Consecuencia:** no se debe afirmar que en Costa Rica ya hay cifrado obligatorio, notificación de brechas en 72 horas o un DPO obligatorio para el sector privado. El estándar actual es el de la Ley 8968 y su reglamento; el proyecto 25.826 es una señal de dirección regulatoria, no una obligación.

### 2.4 La Ley 7527 no excluye automáticamente todo alquiler de corta estancia

La Ley 7527 excluye de su ámbito, entre otros:

- los hoteles, pensiones, hospederías, internados y establecimientos similares, en cuanto a los usuarios de sus servicios (art. 7(a)); y
- las viviendas y locales con fines turísticos, **ubicados en zonas aptas para ese destino, según las califique el ICT mediante resolución motivada, y siempre que se alquilen por temporadas** (art. 7(b)).

Por tanto, no es correcto afirmar sin más que toda “estadía de hospedaje turístico o alojamiento temporal con fecha fija” está excluida de la Ley 7527. La exclusión del art. 7(b) requiere la calificación del ICT y el alquiler por temporadas; la exclusión del art. 7(a) cubre hoteles y establecimientos similares, no necesariamente un apartamento operado por un anfitrión individual. La Ley 9742 regula el hospedaje no tradicional (estancias entre 24 horas y un año) y es el marco específico más probable para el producto. [L7527, art. 7; L9742, arts. 2–3]

**Consecuencia:** los términos deben describir el producto como hospedaje no tradicional bajo Ley 9742 y, cuando aplique, invocar la exclusión del art. 7 de la Ley 7527 con la calificación del ICT; no deben afirmar una exclusión automática. Además, la Ley 9742 impone obligaciones propias a las plataformas intermediarias (art. 9), incluida la de indicar si el hospedaje cumple la Ley 7600.

### 2.5 “Garantía en custodia (exenta de IVA)” no está verificada

La frase aparece en `lib/legal-cr.ts` (`custodyLabel`) y en los términos (`app/legal/terms/page.tsx`, sección 3). Es una conclusión tributaria. Para sostenerla habría que analizar, al menos:

- si el depósito reembolsable es contraprestación por un servicio o un depósito de garantía;
- si la retención por daños es indemnización, precio de un servicio o venta de un bien;
- el tratamiento de USDC y del tipo de cambio;
- la obligación de factura electrónica y el sujeto que la emite;
- el IVA sobre el fee de plataforma.

El memo no opina sobre IVA. **NO VERIFICADO.** Recomendación: sustituir “exenta de IVA” por una descripción neutral (“monto reembolsable en custodia; el tratamiento fiscal se rige por la normativa aplicable y se confirma con el asesor fiscal”) y no usar la etiqueta como argumento de marketing.

### 2.6 No se exige un DPO en Costa Rica

La Ley 8968 no crea la figura del Delegado de Protección de Datos. El reglamento exige un “responsable de la base de datos” y protocolos de actuación, pero no un DPO. La designación de un privacy lead es buena práctica, no obligación legal. [L8968, arts. 3(h), 12, 21; R37554, arts. 30–32]

**Consecuencia:** no importar la figura del DPO del GDPR/El Salvador como si fuera obligación costarricense. Si se designa, que sea por gobernanza y no por cumplimiento ficticio.

---

## 3. Matriz norma–autoridad–estado–aplicabilidad–riesgo

**Escala de riesgo:** Alto = sanción administrativa, responsabilidad civil/penal o bloqueo operativo probable; Medio = brecha que exige corrección; Bajo = monitoreo.
**Aplicabilidad:** Alta = núcleo del producto; Media = condicional o parcial; Baja = referencia; No aplica = descartada.

| # | Norma / instrumento | Autoridad / fuente | Estado al 2026-12-06 | Aplicabilidad | Riesgo |
|---:|---|---|---|---|---|
| 1 | Ley 7472, Promoción de la Competencia y Defensa Efectiva del Consumidor | MEIC / CNC | Vigente | Alta | Alto |
| 2 | Decreto 37899-MEIC, Reglamento a la Ley 7472 (reformas 40703 y 44400) | MEIC | Vigente | Alta | Alto |
| 3 | Ley 10360, Acceso a la Justicia para las Personas Consumidoras | MEIC / CNC | Vigente | Alta | Medio |
| 4 | Ley 10946, Gobernanza de los Servicios Digitales y el Comercio Electrónico | MEIC / CNC | Publicada 24-06-2026; aplicable 24-06-2027 | Alta (roadmap) | Alto |
| 5 | Ley 8454, Certificados, Firmas Digitales y Documentos Electrónicos | MICITT | Vigente | Alta | Medio |
| 6 | Código Civil (Ley 63) | Poder Judicial | Vigente | Alta | Medio |
| 7 | Código de Comercio (Ley 3284) | Poder Judicial | Vigente | Media | Bajo |
| 8 | Código Procesal Civil (Ley 9342) | Poder Judicial | Vigente | Alta | Alto |
| 9 | Ley 8968, Protección de la Persona frente al Tratamiento de sus Datos Personales | PRODHAB | Vigente | Alta | Alto |
| 10 | Decreto 37554-JP, Reglamento a la Ley 8968 | PRODHAB | Vigente (reformas 40008 y 41582) | Alta | Alto |
| 11 | Ley 9048, Delitos Informáticos y Conexos | Ministerio Público / OIJ | Vigente | Media | Medio |
| 12 | Decreto 45061-MICITT, Gobernanza en Ciberseguridad | MICITT | Vigente; solo sector público | Baja / No aplica | Bajo |
| 13 | Ley 7600, Igualdad de Oportunidades para las Personas con Discapacidad | CONAPDIS | Vigente | Media | Medio |
| 14 | Decreto 26831-MP, Reglamento a la Ley 7600 | CONAPDIS | Vigente | Media | Bajo |
| 15 | Ley 9303, Creación del CONAPDIS | CONAPDIS | Vigente | Media | Bajo |
| 16 | Ley 7727, Resolución Alterna de Conflictos y Promoción de la Paz Social | Ministerio de Justicia / DINARAC; Poder Judicial | Vigente en mediación; capítulo de arbitraje derogado | Alta | Alto |
| 17 | Ley 10535, Armonización del Arbitraje Costarricense | Poder Judicial | Vigente desde 02-04-2025 | Alta | Medio |
| 18 | Ley 8937, Ley de Arbitraje (reformada por Ley 10535) | Poder Judicial | Vigente | Alta | Medio |
| 19 | Ley 7527, Arrendamientos Urbanos y Suburbanos | MIVAH / Poder Judicial | Vigente | Media | Bajo |
| 20 | Ley 9742, Hospedaje No Tradicional y Plataformas Digitales | ICT / Hacienda | Vigente | Alta | Medio |
| 21 | Código Penal (Ley 4573), arts. 145–152 y 230–234 | Poder Judicial | Vigente | Media | Medio |
| 22 | Ley 10023, juntas directivas locales de bancos del Estado | Asamblea Legislativa | Vigente; no es ciberseguridad | No aplica | Bajo |
| 23 | Expediente 25.826, reforma a Ley 8968 (cifrado y brechas 72 h) | Asamblea Legislativa | Proyecto en comisión | Futuro | Medio |
| 24 | Expediente 24.939, ley marco de infraestructuras críticas y ciberseguridad | Asamblea Legislativa | Proyecto en comisión; **NO VERIFICADO** estado exacto | Futuro | Bajo |
| 25 | GDPR (Reglamento UE 2016/679) | Comisión Europea / EDPB | Vigente | Condicional (UE) | Alto |
| 26 | UK GDPR y Data Protection Act 2018 | ICO | Vigente | Condicional (Reino Unido) | Alto |
| 27 | CCPA/CPRA (Cal. Civ. Code §1798.100 et seq.) | CPPA / Fiscalía de California | Vigente | Condicional (umbrales California) | Medio/Alto |
| 28 | Directiva 2011/83/UE, derechos de los consumidores | Unión Europea | Vigente | Condicional (consumidores UE) | Medio |
| 29 | Reglamento Roma I (593/2008) y Reglamento Bruselas I bis (1215/2012) | Unión Europea | Vigente | Condicional (consumidores UE) | Medio |
| 30 | Decisiones de adecuación UE y EU-US Data Privacy Framework | Comisión Europea | Vigente | Condicional (transferencias) | Medio |

**Total revisado:** 30 instrumentos. De ellos, 22 son normas costarricenses (incluida una no aplicable, Ley 10023), 2 son proyectos, y 6 son instrumentos internacionales/UE. La Ley 10946 se cuenta entre las 22 por estar publicada, aunque su vigencia sea diferida.

---

## 4. Análisis detallado

### 4.1 Consumo y comercio electrónico

#### 4.1.1 Ley 7472: núcleo de obligaciones ya exigibles

La Ley 7472 define como consumidor a toda persona física o entidad que, como destinatario final, adquiere, disfruta o utiliza bienes o servicios, o recibe información o propuestas para ello (art. 2). El huésped que paga un depósito de garantía para una estadía es consumidor; el host que usa la plataforma para gestionar el depósito también puede serlo respecto del servicio de escrow, aunque su actividad sea comercial. [L7472, art. 2]

**Derechos del consumidor (art. 32).** Son irrenunciables, entre otros: protección contra riesgos, protección de intereses económicos, información veraz y oportuna con cantidad/características/calidad/precio, protección contra publicidad engañosa y cláusulas abusivas, y mecanismos efectivos de tutela administrativa y judicial. El artículo 32 no permite que los términos “renuncien” a estos derechos; una cláusula en contrario es abusiva (art. 42(f)-(g)). [L7472, arts. 32, 42]

**Obligaciones del comerciante (art. 34).** Debe respetar las condiciones de contratación; informar suficientemente, en español y de manera clara y veraz, los elementos que inciden en la decisión de consumo; ofrecer/publicitar conforme al artículo 37; garantizar el bien o servicio conforme al artículo 43; fijar plazos prudenciales para reclamos; y extender factura o comprobante con identificación del servicio y precio. La última parte del artículo 34 dispone que toda información, publicidad u oferta al público vincula al productor y forma parte del contrato. [L7472, art. 34]

**Publicidad (art. 37).** La oferta, promoción o publicidad debe corresponder a la naturaleza, características, condiciones, contenido, utilidad o finalidad del servicio, sin inducir a error u omisión; deben prevalecer las cláusulas contractuales más beneficiosas que la publicidad; y el incumplimiento obliga a rectificar la publicidad. [L7472, art. 37]

**Cláusulas abusivas (art. 42).** La eficacia de las condiciones generales en contratos de adhesión está sujeta al conocimiento efectivo del adherente o a la posibilidad cierta de conocerlas con diligencia ordinaria. Son **absolutamente nulas** las cláusulas que, entre otras:

- restrinjan derechos del adherente sin que se desprenda claramente del texto (a);
- limiten o extingan la obligación del predisponente (b);
- favorezcan excesiva o desproporcionadamente al predisponente, o importen renuncia/restricción de derechos (c);
- exoneren o limiten la responsabilidad del predisponente por daños corporales, cumplimiento defectuoso o mora (d);
- faculten al predisponente para rescindir unilateralmente, modificar condiciones, suspender la ejecución o revocar/limitar derechos, salvo incumplimiento imputable al adherente (e);
- obliguen al adherente a renunciar anticipadamente a cualquier derecho contractual (f);
- impliquen renuncia a derechos procesales del Código Procesal Civil o leyes conexas (g);
- sean ilegibles (h) o estén en idioma distinto del español (i).

También son abusivas y relativamente nulas las que confieran plazos desproporcionados, mora desproporcionada, obliguen a presumir el conocimiento de normas no incorporadas, o establezcan indemnizaciones/cláusulas penales/intereses desproporcionados. Las condiciones ambiguas se interpretan en favor del adherente. [L7472, art. 42]

**Aplicación al producto.** Deben revisarse y, si existen, eliminarse o reescribirse:

- “El anfitrión puede retener el depósito a su sola discreción” → abusiva por falta de causa, proporcionalidad y debido proceso (art. 42(c)-(e)).
- “La decisión del mediador es final e inapelable” → renuncia a derechos procesales (art. 42(g)); además, un mediador no decide, media (Ley 7727, art. 13).
- “La plataforma no responde por ningún daño” → exoneración de responsabilidad propia (art. 42(d)); no altera las obligaciones legales ni la responsabilidad por dolo o culpa grave.
- “Los términos pueden cambiar en cualquier momento sin aviso” → modificación unilateral (art. 42(e)).
- “El huésped renuncia a reclamar ante el MEIC” → renuncia a tutela administrativa (art. 42(f)-(g)).
- “Penalidad del 100% del depósito por cualquier incumplimiento” → pena desproporcionada (art. 42, segundo grupo, d).
- Términos solo en inglés o con texto ilegible → art. 42(h)-(i).
- Condiciones generales no accesibles antes de aceptar → falta de conocimiento efectivo (art. 42, primer párrafo).

**Acceso a la vía judicial (art. 46).** El consumidor puede acudir a la vía administrativa o judicial, sin que se excluyan, salvo que opte por la judicial. El proceso judicial es el que corresponda y el juez debe intentar conciliación. Una cláusula de arbitraje obligatorio o de foro exclusivo no puede privar al consumidor de esta vía; el reglamento de consumo lo refuerza (ver 4.6). [L7472, art. 46]

**CNC y sanciones.** La Comisión Nacional del Consumidor (CNC) conoce y sanciona infracciones; puede declarar la nulidad de cláusulas abusivas (art. 53(i), adicionado por Ley 10360) y sus resoluciones son ejecutables (art. 64 bis). El procedimiento se inicia por denuncia, sin formalidades ni autenticación, y la acción caduca en seis meses (art. 56, reformado por Ley 10360). Las multas se gradúan conforme al artículo 57, con la base salarial de referencia que fija la Ley 10360 (salario base de oficinista 1): de una a diez veces para infracciones leves y de diez a cuarenta veces para graves, con posibilidad de máximo si hay daño a salud, seguridad o ambiente. [L7472, arts. 53(i), 56, 57, 64 bis; L10360]

**Riesgo para RentTrust:** Alto. La CNC puede anular cláusulas, ordenar devoluciones y multar; el consumidor puede demandar daños. La plataforma no necesita ser la contraparte del hospedaje para ser responsable de su propio servicio de escrow, información o publicidad.

#### 4.1.2 Reglamento 37899-MEIC: comercio electrónico ya exigible

El Capítulo IX del Reglamento (arts. 181–191), adicionado por el Decreto 40703 y renumerado por el 44400, regula la protección al consumidor en comercio electrónico. Su incumplimiento se considera infracción al artículo 34 de la Ley 7472. [R37899, arts. 181–191]

**Obligaciones principales:**

- **Información sobre el comerciante (art. 183):** identidad verdadera, ubicación geográfica principal, nombre o razón social, documento de identidad o cédula jurídica, domicilio social, teléfono, correo electrónico y demás contactos; información del registro del dominio y licencias pertinentes.
- **Información sobre bienes/servicios (art. 185):** clara, precisa, accesible, en lenguaje sencillo; funcionalidad, interoperabilidad, requisitos técnicos y limitaciones.
- **Información sobre la transacción (art. 186):** términos y condiciones, sistema de reclamos y datos de contacto, procedimientos de pago/entrega/ejecución, fechas, términos en español, condiciones/plazo/procedimiento del derecho de retracto, recordatorio de garantía legal, asistencia posventa, duración y condiciones de terminación.
- **Precio total (art. 187):** precio y costos adicionales (tributos, transporte, entrega, servicios postales, comisiones, cargos); desglose de rubros; si no puede calcularse, indicar la forma de determinación. Cuando se ofrezca en moneda extranjera, informar que el tipo de cambio aplicable es el de referencia de venta del Banco Central de Costa Rica (art. 36).
- **Opciones preseleccionadas (art. 188):** prohibido preseleccionar prestaciones o contratación automática de prestaciones sucesivas/recurrentes; prohibido obtener consentimiento para comunicaciones comerciales mediante mecanismos automáticos o engañosos; se exige consentimiento expreso y constatable.
- **Proceso de confirmación (art. 189):** el consumidor debe conocer de previa, suficiente, clara e inequívoca el momento de confirmar y los pasos; debe ver un resumen de la transacción con bienes/servicios, tiempo de entrega, precio, costos adicionales y monto total, y poder corregir errores; no se puede procesar la transacción sin consentimiento expreso e inequívoco de todos los términos.
- **Perfeccionamiento (art. 190):** el contrato se perfecciona cuando se recibe la aceptación; la simple visita al sitio no obliga. El consentimiento solo se entiende formado si el consumidor (a) tuvo acceso previo a las condiciones generales, claras, comprensibles e inequívocas; (b) aceptó expresamente; y (c) pudo almacenarlas digitalmente y/o imprimirlas. Los contratos se tienen por celebrados en el domicilio del consumidor; si el consumidor no reside permanentemente en Costa Rica pero celebra el contrato estando en el país, puede decidir que los diferendos se conozcan en Costa Rica con derecho costarricense.
- **Comprobante (art. 191):** después del perfeccionamiento, el comerciante debe enviar un comprobante íntegro, preciso y duradero de la transacción.

**Brechas actuales del producto:**

| Requisito | Estado actual | Brecha |
|---|---|---|
| Identidad del comerciante y contacto | La página de términos no incluye razón social, cédula jurídica, domicilio, teléfono ni correo de contacto | Alta |
| Información precontractual completa | Los términos tienen 4 secciones; no describen fee, moneda, red, plazos, reclamos, retracto, garantía, mediación | Alta |
| Precio total y desglose | No se muestra el fee de 100 bps ni costos de on-ramp/off-ramp; no hay ejemplo numérico | Alta |
| Confirmación con resumen | No hay pantalla de resumen de la transacción antes del funding; el checkbox solo acepta “reglas” | Alta |
| Consentimiento expreso de todos los términos | Hay checkbox required, pero no se registra hash ni versión del texto aceptado; el servidor usa la versión actual | Media/Alta |
| Posibilidad de almacenar/imprimir | No hay botón de descarga/print de términos en el flujo; el enlace abre otra pestaña | Media |
| Comprobante duradero | No se envía comprobante de aceptación ni recibo del depósito con desglose | Alta |
| Idioma español | Términos en español; email OTP en inglés | Media |
| Moneda extranjera | No se informa tipo de cambio BCCR ni equivalencia CRC/USD | Media |

**Riesgo:** Alto. La CNC puede sancionar por infracción al art. 34 de la Ley 7472; el consumidor puede alegar falta de información o consentimiento.

#### 4.1.3 Ley 10946: el marco que viene (24-06-2027)

La Ley 10946 regula los servicios de la sociedad de la información, el comercio electrónico, la publicidad, la contratación electrónica y la responsabilidad de los prestadores de servicios intermediarios. Se aplica a personas físicas o jurídicas, públicas o privadas, que presten esos servicios o realicen esas actividades, incluidas plataformas extranjeras que ofrezcan servicios consumidos en Costa Rica. No se aplica a la contratación pública. [L10946, arts. 1, 4(dd)]

**Obligaciones relevantes para RentTrust:**

- **Principios:** equivalencia funcional, neutralidad tecnológica, inalterabilidad del derecho preexistente, buena fe, accesibilidad, usabilidad, seguridad tecnológica e interoperabilidad. [L10946, arts. 2–3]
- **Comunicaciones comerciales (art. 9):** deben ser identificables como tales; el nombre del iniciador debe ser identificable; en correo electrónico deben incluir al inicio la palabra “publicidad”, “invitación” u “oferta”, según corresponda; prohibido ocultar la identidad del remitente.
- **Regla general de protección (art. 11):** la protección al consumidor en comercio electrónico no puede ser inferior a la del comercio no electrónico; toda plataforma que posibilite comercio electrónico debe cumplir la información relevante y respetar la normativa de datos personales.
- **Información del comerciante (art. 12):** identidad, ubicación geográfica principal, domicilio social, teléfono, correo, contactos, registro de dominio, licencias.
- **Información de bienes/servicios (art. 14):** claridad, precisión, accesibilidad, lenguaje sencillo; funcionalidad, interoperabilidad, requisitos técnicos y limitaciones.
- **Información de la transacción (art. 15):** términos y condiciones, reclamos, pagos, entrega/ejecución, fechas, términos en español (salvo comerciante con establecimiento fuera de Costa Rica), retracto, garantía legal, posventa, duración y terminación.
- **Precio (art. 16):** precio total, impuestos, costos adicionales, desglose; si no puede calcularse, forma de determinación; contratos de suscripción, costo por período.
- **Patrones oscuros (art. 17):** prohibidos; prohibido preseleccionar prestaciones; prohibido inducir a error para obtener consentimiento de cobros automáticos; se exige consentimiento expreso y constatable.
- **Confirmación (art. 18):** resumen de la transacción, precio, costos, monto total; posibilidad de verificar, modificar y corregir errores; no procesar sin consentimiento expreso e inequívoco.
- **Perfeccionamiento (art. 19):** contrato perfeccionado con la aceptación; la simple visita no obliga; consentimiento solo si (a) acceso previo a condiciones claras y comprensibles y (b) posibilidad de almacenarlas/imprimirlas; contratos se tienen por celebrados en el domicilio del consumidor.
- **Comprobante (art. 20):** comprobante íntegro, preciso y duradero; la factura electrónica es suficiente.
- **Seguridad de pagos (art. 21):** sistemas efectivos, confiables, estándares mínimos; informar nivel de protección de datos, seguridad de medios de pago y tecnología, y entidad certificadora si existe.
- **Plazo de entrega/prestación (art. 23):** si no se cumple, se entiende incumplido y debe devolverse lo pagado sin deducción; si no se informa plazo, se aplica el Código de Comercio, art. 465.
- **Reclamaciones (art. 24):** mecanismo gratuito, transparente y eficaz, por el mismo medio electrónico usado para la transacción; informar cómo dar seguimiento.
- **Evaluaciones (art. 25):** si se usan sistemas de recomendación, mecanismo gratuito y transparente para recibir y publicar evaluaciones positivas y negativas.
- **Publicidad y marketing (art. 26):** identificables, veraces, con precio final y sin tergiversar el costo total; recomendaciones veraces y con revelación de conexión material; publicidad de juegos de azar con operador autorizado.
- **Menores y consumidores vulnerables (art. 27):** cuidado especial; identificar contenido para adultos; prevenir acceso a bienes no aptos; no presentar niños en situaciones peligrosas; no incentivar conductas impropias.
- **Datos personales (art. 28):** medidas de seguridad eficaces; informar a los consumidores sobre las medidas de seguridad; incluir cláusulas de confidencialidad en contratos con otros comerciantes; sin perjuicio de la Ley 8968.
- **Comunicaciones no consentidas (art. 29):** abstenerse de enviar comunicaciones comerciales no solicitadas o no consentidas, salvo relación contractual o precontractual existente; procedimientos efectivos y fáciles para optar; no supeditar la transacción a aceptar marketing; excepción para plataformas a las que el usuario ingresa voluntariamente, con información en los términos de servicio.
- **Términos y condiciones (art. 38):** justos, no discriminatorios, transparentes, en lenguaje claro y sencillo, de acceso público, en formato accesible, en español; información sobre restricciones, derecho a interrumpir el servicio, políticas de moderación; cambios significativos notificados; resumen legible por máquina.
- **Patrones oscuros en interfaces (art. 39):** prohibido distorsionar, perjudicar o limitar la capacidad de decisión libre, autónoma e informada; prohibido dar más protagonismo visual a una opción de consentimiento; prohibido hacer la terminación del servicio más engorrosa que la suscripción.
- **Responsabilidad de intermediarios (arts. 30–37):** safe harbor para mera transmisión, caché y alojamiento; no hay obligación general de monitoreo; órdenes judiciales de retiro/entrega de información; tutela judicial.
- **Notificación y acción (art. 40):** mecanismo para que cualquier persona con derecho legítimo notifique contenido violatorio; aviso con explicación, pruebas, URL, nombre/email y declaración de buena fe; el prestador evalúa discrecionalmente; acuse de recibo; notificación de decisión y vías de recurso; decisiones motivadas.
- **Motivación de remociones (art. 41):** declaración de motivos clara y específica para restricciones de visibilidad, pagos, servicio o cuenta; razones, fundamento contractual, vías de apelación.
- **Exclusión de pymes (art. 42):** el capítulo de diligencia debida de alojamiento no se aplica a mipymes registradas ante el MEIC mientras mantengan el registro; tampoco al pequeño industrial del art. 2 de la Ley 7472. **No exime del capítulo de consumo.**
- **Sistema interno de reclamaciones (art. 43):** acceso por al menos seis meses desde la decisión; reclamaciones electrónicas y gratuitas contra retiro/relegación, suspensión/cese, eliminación de cuenta o restricción de monetización; tramitación oportuna, diligente y objetiva; reversión si hay motivos; intervención humana significativa cuando el contexto lo requiera; decisión final de suspensión indefinida/eliminación excepcional y precedida de análisis de impacto en derechos fundamentales.
- **Uso abusivo de mecanismos (art. 44):** suspensión de notificantes/reclamantes abusivos, con advertencia y evaluación caso por caso; política en términos y condiciones.
- **Productos/servicios ilícitos (art. 45):** retiro rápido tras orden judicial; informar a compradores cuando sea posible.
- **Debida diligencia sobre comerciantes (art. 46):** esfuerzos para que el consumidor identifique al comerciante y sus contactos; productos seguros; suspensión si hay dudas razonables sobre identidad o legalidad; derecho del comerciante a reclamar.
- **Publicidad en línea (art. 47):** informar que es anuncio, quién lo presenta, parámetros de segmentación y cómo cambiarlos; prohibido usar datos de menores de 13 años para marketing directo o publicidad personalizada basada en comportamiento.
- **Sistemas de recomendación (art. 48):** transparencia de parámetros principales y opción de modificarlos.
- **Sanciones (arts. 49–56):** CNC competente; infracciones leves y graves; multas referidas al art. 57 de la Ley 7472; apercibimiento y órdenes de hacer/no hacer; prescripción de 2 años (leves) y 3 años (graves). [L10946, arts. 49–56]

**Nota de técnica legislativa:** los artículos 53–54 contienen referencias cruzadas que no coinciden exactamente con la numeración de los artículos 39–48 (por ejemplo, remiten a “artículo 43” para órdenes de información o “artículo 44” para patrones oscuros). Es un defecto de redacción que un abogado debe resolver antes de litigar; no cambia el sentido de las obligaciones, pero sí la defensa. [L10946, arts. 51–54]

**Consecuencia para el producto:** la Ley 10946 no solo agrega un régimen sancionatorio; cambia el estándar de la interfaz. El checkbox actual, el enlace a términos y la ausencia de resumen de transacción no alcanzan el estándar de los artículos 18–19. La plataforma debe implementar:

- pantalla de resumen con monto, fee, moneda, red, plazo, política de reclamo y botón “confirmar”;
- descarga/print de términos y aviso de privacidad;
- comprobante por email con desglose y versión de términos;
- mecanismo de reclamaciones y estado de la reclamación;
- política de moderación y motivación de decisiones si elimina contenido/cuentas;
- transparencia de publicidad/recomendaciones si se usan;
- opt-in de marketing separado y no preseleccionado.

#### 4.1.4 La plataforma como intermediaria: responsabilidad actual y futura

**Hoy (Ley 7472).** No hay un safe harbor general para plataformas. El artículo 35 (antes 32) establece que el productor, proveedor y comerciante responden concurrente e independientemente de la existencia de culpa si el consumidor resulta perjudicado por el bien o servicio, por informaciones inadecuadas o insuficientes, o por su utilización y riesgos; solo se libera quien demuestre que fue ajeno al daño. [L7472, art. 35]

RentTrust no es un marketplace neutral de hospedaje: organiza el depósito, define el flujo, selecciona el escrow, designa al mediador y ejecuta la liberación. Respecto de **ese servicio**, es proveedor. Puede argumentar que no responde por el daño causado por el huésped al inmueble (hecho de un tercero), pero no puede desligarse de:

- la exactitud de su información sobre el depósito, el fee, la cobertura y los plazos;
- la falla de su proceso de funding, liberación o mediación;
- la pérdida o alteración de evidencia bajo su control;
- la divulgación indebida de datos;
- la discriminación o denegación arbitraria del servicio.

Una cláusula que exonere “toda responsabilidad” de la plataforma es abusiva en cuanto a su propio servicio: el artículo 42(d) prohíbe exoneraciones o limitaciones de responsabilidad por daños corporales, cumplimiento defectuoso o mora en contratos de adhesión.

**Desde 2027 (Ley 10946).** La plataforma puede ser:

- **Prestador de servicios de la sociedad de la información** (art. 4(w)).
- **Servicio de alojamiento de datos/plataforma en línea** si almacena y difunde información de hosts/huéspedes (propiedades, evidencia, reclamos) (art. 4(u), 4(z)(c)).
- **Comerciante** respecto de su propio fee/servicio (art. 4(a), remisión a Ley 7472).

El safe harbor del artículo 32 exige: no tener conocimiento efectivo de la actividad/contenido ilícito y, al tenerlo, actuar con prontitud para retirar o inhabilitar. El “conocimiento efectivo” se define en el artículo 4(c) como el que se genera cuando la autoridad judicial competente notifica al prestador; esto es un estándar más estrecho que el de un simple aviso de usuario. El artículo 32(4) protege la remoción de buena fe; el artículo 32(5) aclara que el intermediario no es el proveedor del contenido, salvo en la medida en que lo haya creado o desarrollado. [L10946, arts. 4(c), 32]

**Pero** las decisiones de la plataforma sobre el reclamo, el split y la liberación son contenido/actos propios, no contenido alojado. El safe harbor no cubre:

- la decisión del mediador;
- la información que la plataforma redacta sobre el depósito;
- la publicidad de la plataforma;
- el diseño de la interfaz;
- el tratamiento de datos;
- la seguridad de los pagos.

Por tanto, la estrategia de “somos solo intermediarios” no es suficiente. Hay que separar:

1. **Contenido de usuarios** (fotos, descripciones, reclamos): posible safe harbor, con notice/action y statement of reasons.
2. **Servicio propio de escrow/mediación**: responsabilidad de proveedor; no safe harbor.
3. **Datos personales**: responsabilidad de responsable de base de datos; no safe harbor.

#### 4.1.5 Clickwrap: lo que sí y lo que no prueba

**Validez formal.** El Código Civil exige consentimiento y solemnidades legales (art. 1007); el consentimiento puede manifestarse de palabra, por escrito o por hechos de que necesariamente se deduzca (art. 1008); el contrato queda perfecto desde que se acepta la estipulación, salvo formalidad legal (art. 1009). El Código de Comercio dispone que los contratos mercantiles no están sujetos a formalidades especiales (art. 411), que la forma escrita puede constar en cartas/telegramas/facsímiles (art. 413) y que el contrato se perfecciona cuando el proponente recibe la aceptación (art. 444). La Ley 8454 reconoce equivalencia funcional de documentos electrónicos (art. 3), validez para formación/formalización/ejecución de contratos (art. 5(a)) y fuerza probatoria en las mismas condiciones que los documentos físicos (art. 4). [CC, arts. 1007–1009; CCom, arts. 411, 413, 444; L8454, arts. 3–5]

**Requisitos de consumo.** El reglamento exige que el consumidor:

- haya tenido acceso previo a las condiciones generales, claras, comprensibles e inequívocas;
- haya aceptado expresamente las condiciones;
- haya podido almacenarlas digitalmente y/o imprimirlas;
- haya visto un resumen de la transacción y podido corregir errores;
- no sea procesado sin consentimiento expreso e inequívoco de todos los términos.

[R37899, arts. 189–190; L10946, arts. 18–19 (desde 2027)]

**Lo que el checkbox actual prueba:** que el navegador envió `acceptedTerms: true` y que el servidor creó un evento `TERMS_ACCEPTED` con versión, fecha, IP y user agent. **Lo que no prueba:** que el texto exacto aceptado sea el que se muestra hoy; que el usuario haya leído; que el usuario sea el titular del email; que el consentimiento de datos sea válido; que el usuario haya podido descargar; que el resumen de la transacción incluyera fee, moneda y plazos.

**Recomendación técnica-jurídica:**

- Guardar un **snapshot inmutable** del texto de términos y del aviso de privacidad, con hash SHA-256 y versión.
- Registrar `termsVersion`, `termsHash`, `privacyVersion`, `privacyHash`, `acceptedAt` del servidor, `ipAddress` de confianza, `userAgent`, `userId` (si existe), `sessionId`, `otpVerifiedAt`, `locale`, `method` (“checkbox”), `checkboxText`.
- Separar el consentimiento contractual del consentimiento de datos y del marketing.
- Ofrecer descarga PDF/print antes y después de aceptar.
- Enviar un comprobante de aceptación con el hash y el enlace al snapshot.
- No confiar en `x-forwarded-for` sin validar el proxy; usar la IP que el proveedor de infraestructura garantice.

#### 4.1.6 Precio, fee y moneda

La Ley 7472 exige información veraz y oportuna sobre precio y condiciones (arts. 32(c), 34(b)); el reglamento exige precio total con impuestos, cargas y comisiones, desglose y, si se ofrece en moneda extranjera, indicación del tipo de cambio de referencia de venta del BCCR (arts. 36, 187). La Ley 10946 reitera el precio total, costos adicionales y desglose (art. 16). [L7472, arts. 32, 34; R37899, arts. 36, 187; L10946, art. 16]

**Brechas del producto:**

- El fee de 100 bps no se muestra en los términos ni en el flujo de depósito.
- No se indica si el fee lo paga el host, el huésped o la plataforma; `FeeAbsorptionPolicy` permite tres políticas, pero la UI no la explica.
- No se muestran los costos del on-ramp/off-ramp (MoonPay, Ramp, anchor, SINPE, tarjeta) ni quién los cobra.
- No se muestra la equivalencia en CRC ni el tipo de cambio BCCR cuando se paga en USDC/USD.
- No se explica que USDC no es moneda de curso legal y que su valor puede depender del emisor/red.
- No se explica el tratamiento del remanente si el depósito se libera parcialmente.

**Recomendación:** mostrar una tabla de ejemplo:

| Concepto | Monto | Quién lo cobra | Cuándo |
|---|---:|---|---|
| Depósito de garantía | 100.00 USDC | Escrow | Al fondear |
| Fee de plataforma (100 bps) | 1.00 USDC | RentTrust | Al liberar/resolver |
| Costo on-ramp (si aplica) | Variable | Proveedor regulado | Al comprar USDC |
| Costo off-ramp (si aplica) | Variable | Proveedor regulado | Al retirar |
| Total a pagar | 101.00 USDC + costos del rail | — | — |

No usar “sin cargos ocultos” si hay costos de terceros; decir “sin cargos de RentTrust distintos de los indicados; los costos del proveedor de pago se muestran antes de confirmar”.

#### 4.1.7 Derecho de retracto

La Ley 7472, art. 40 (antes 37), reconoce el derecho de retracto en ventas a domicilio o fuera del establecimiento, dentro de los **ocho días** contados desde el perfeccionamiento, si la naturaleza del bien lo permite. La ley no califica si son naturales o hábiles; el reglamento sí. El reglamento:

- define ventas a domicilio (art. 70);
- regula el plazo y modo de ejercicio en **ocho días hábiles** (art. 72);
- limita el retracto de servicios a la parte no prestada efectivamente (art. 73);
- obliga al vendedor a restituir todos los importes en **ocho días naturales** (art. 75);
- extiende expresamente el régimen del art. 40 de la Ley y del reglamento a las transacciones de comercio electrónico, con ejercicio por el mismo medio y reintegro por el mismo medio de pago (art. 75, párrafo adicionado por 40703).

[R37899, arts. 70–75; L7472, art. 40]

**Conflicto normativo:** la ley dice ocho días sin calificar y el reglamento dice ocho días hábiles. Es una discrepancia que un abogado debe resolver; la interpretación pro consumidor sugiere aplicar el plazo más favorable (ocho días hábiles) o el de la ley si se considera que el reglamento no puede ampliar una norma de orden público. **NO VERIFICADO** cuál prevalece en la práctica de la CNC.

**Aplicación al depósito:**

- Si el depósito es un servicio de escrow que se ejecuta al fondear, podría argumentarse que el servicio ya se prestó y que el retracto no procede (art. 73). Pero el huésped podría retractar antes del check-in o antes de que el servicio de hospedaje se ejecute.
- Si el depósito es una garantía reembolsable y no un precio, el retracto del contrato de hospedaje no necesariamente afecta el depósito; pero la plataforma no puede quedarse con el dinero sin causa.
- En la UE, la Directiva 2011/83/UE excluye el derecho de desistimiento de 14 días para el alojamiento no residencial, transporte, alquiler de coches, catering y actividades de ocio con fecha o período específico (art. 16(l)). Esto reduce el riesgo de “desistimiento” europeo sobre la estadía, pero no resuelve el tratamiento del servicio accesorio de escrow. [CRD, art. 16(l)]

**Recomendación:** incluir una sección de “Cancelación y retracto” que:

- reconozca el derecho legal cuando aplique;
- explique cómo ejercerlo (correo electrónico, formulario, mismo medio);
- indique el plazo y la forma de reintegro;
- distinga cancelación de la estadía (política del host) de liberación del depósito;
- no renuncie a derechos irrenunciables;
- sea revisada por abogado por el conflicto entre los 8 días de la ley y los 8 días hábiles del reglamento.

#### 4.1.8 Garantías y promesas

La Ley 7472, art. 43 (antes 40), establece una garantía implícita de cumplimiento de estándares de calidad y requerimientos técnicos de salud, ambiente y seguridad; para bienes muebles duraderos y servicios de reparación/instalación, exige indicar alcance, duración, condiciones y responsables. El depósito no es un bien duradero; el servicio de escrow sí es un servicio. [L7472, art. 43]

**Cuidado con el lenguaje:**

- “Depósito protegido” o “garantizado” puede leerse como garantía legal o seguro; no lo es. La plataforma no es una aseguradora ni un fondo de garantía.
- “100% seguro” es una promesa absoluta imposible; puede ser publicidad engañosa (art. 37) y generar responsabilidad (art. 35).
- “Sin riesgo” ignora el riesgo de contraparte, de red, de emisor de USDC, de fraude y de error humano.
- “Exento de IVA” es una conclusión fiscal no verificada (ver 2.5).

**Recomendación:** usar lenguaje descriptivo: “depósito reembolsable en escrow no custodial”; “los fondos se liberan según las reglas y la evidencia”; “la plataforma no asegura el inmueble ni garantiza la conducta del host/huésped”; “el USDC es un activo digital, no moneda de curso legal”.

### 4.2 Contratación electrónica y evidencia

#### 4.2.1 Ley 8454: equivalencia, fuerza probatoria y conservación

La Ley 8454:

- reconoce equivalencia funcional entre documentos electrónicos y físicos (art. 3);
- califica los documentos electrónicos como públicos o privados y les reconoce fuerza probatoria en las mismas condiciones que los físicos (art. 4);
- valida su uso para formación, formalización y ejecución de contratos, y para prueba judicial (art. 5);
- exige, cuando un documento deba conservarse, medidas de seguridad para garantizar inalterabilidad, acceso posterior y preservación del origen y características básicas (art. 6);
- define firma digital como datos adjuntos/asociados que permiten verificar integridad e identificar unívocamente al autor (art. 8);
- da valor equivalente a la firma manuscrita a los documentos suscritos con firma digital (art. 9);
- presume autoría y responsabilidad del titular de un certificado digital vigente para documentos asociados a firma digital certificada (art. 10).

[L8454, arts. 3–10]

**Lo que esto significa para el clickwrap:**

- El contrato puede formarse electrónicamente y el documento electrónico puede probarse; no se requiere firma manuscrita ni escritura pública para un depósito de garantía.
- Pero la **presunción de autoría** del art. 10 está atada a una firma digital **certificada** por un certificador registrado. Un checkbox no es una firma digital certificada. La autoría del clickwrap se prueba con otros medios: OTP al email, sesión, logs, IP, user agent, hash del texto, testigos, pericial informática.
- Si el producto quisiera usar “firma digital” en el sentido legal, necesitaría certificado y certificador registrado; no es necesario para este caso, pero no debe llamar “firma digital” al checkbox.

#### 4.2.2 Código Civil y Código de Comercio

- **Consentimiento y perfeccionamiento:** CC arts. 1007–1009; CCom arts. 411, 413, 444. El contrato se perfecciona con la aceptación; la aceptación puede ser por hechos. [CC, arts. 1007–1009; CCom, arts. 411, 413, 444]
- **Distancia:** el CC art. 1012 fija plazos de aceptación para partes no reunidas (3 días misma provincia, 10 días en la República, 60 días fuera). En comercio electrónico, estos plazos pueden ser desplazados por la voluntad de las partes y por el reglamento de consumo; el flujo de aceptación inmediata es válido si el consumidor consiente. [CC, art. 1012; R37899, art. 190]
- **Forma:** el CCom art. 413 menciona cartas, telegramas y facsímiles; la Ley 8454 extiende la equivalencia a documentos electrónicos. No hay una exigencia de forma escrita para el depósito, salvo que otra ley lo imponga. [CCom, art. 413; L8454, art. 3]

#### 4.2.3 Código Procesal Civil: prueba electrónica y carga de la prueba

El CPC:

- admite como medios de prueba los documentos e informes y los medios científicos y tecnológicos (art. 41.2.4 y 41.2.6);
- establece que los documentos recibidos o conservados por medios tecnológicos y las copias emitidas por los despachos judiciales gozan de la validez y eficacia del original, **siempre que quede garantizada su autenticidad, integridad y conservación**, y se cumplan los requisitos legales (art. 45.1);
- introduce una inversión de la carga de la prueba en favor de consumidores en casos de defensa al consumidor, ambiente, fraudes electrónicos personales o entidades financieras, tanto administrativa como judicialmente (art. 41.1.3, reforma de la Ley 10889 de 2026). [CPC, arts. 41.1.3, 41.2, 45.1]

**Consecuencia:** si el huésped alega que no aceptó, que el monto era otro o que la evidencia fue alterada, la plataforma debe probar la autenticidad, integridad y conservación. Con la inversión de carga en materia de consumo, el juez/CNC puede exigir a la plataforma esa prueba y no al consumidor. El diseño actual no alcanza ese estándar.

#### 4.2.4 Hash SHA-256: qué prueba y qué no

Un hash SHA-256 bien calculado prueba que un archivo, en un momento dado, produjo ese valor. No prueba:

- que el archivo sea la foto original de la escena;
- que el uploader sea quien dice ser;
- que el archivo no haya sido alterado antes de calcular el hash;
- que el hash almacenado corresponda al archivo realmente subido;
- que el momento del hash sea el momento del hecho.

**Problema actual:** `validateEvidenceUploadInput` acepta un `sha256Hash` de 64 hex del cliente y lo guarda; `upload-url` crea el registro y la URL presignada, pero no verifica el archivo subido ni recalcula el hash. Un cliente malicioso puede declarar el hash de un archivo distinto. [Código: `server/storage/presigned-s3.ts`, `app/api/evidence/upload-url/route.ts`]

**Estándar mínimo para que el hash sea útil:**

1. El servidor genera la URL de subida con content-type y tamaño máximo firmados (condiciones de la presigned URL).
2. Al completarse la subida, el servidor descarga el objeto (o usa un evento de storage) y recalcula SHA-256.
3. Compara con el hash declarado; si no coincide, rechaza y elimina.
4. Guarda el hash calculado por el servidor, `verifiedAt`, `verifiedBy`, `storageVersionId`, `contentLength`, `contentType`.
5. Activa Object Lock/immutability o versionado; prohíbe sobrescritura.
6. Registra cada acceso/lectura en un log append-only.
7. Exporta un paquete de evidencia con hash, metadatos, log y certificado de integridad.

**Sello de tiempo:** la Ley 8454 no regula expresamente el sello de tiempo; **NO VERIFICADO** que exista una presunción legal específica en Costa Rica. Un sello RFC 3161 de un proveedor confiable es útil como evidencia técnica, pero no sustituye la prueba de autoría. [L8454; NO VERIFICADO]

#### 4.2.5 Fotos, EXIF y cadena de custodia

Las fotos pueden contener:

- rostros de huéspedes, menores, trabajadores;
- interiores de la propiedad, objetos personales, documentos;
- metadatos EXIF con GPS, fecha, dispositivo;
- información de salud/discapacidad (sensible bajo Ley 8968, art. 9.1).

**Recomendación:**

- Política de evidencia: solo propiedad, no personas; blur de rostros; no documentos de identidad; no datos de salud.
- Conservar el original y una versión derivada; no re-encodear el original.
- Extraer y almacenar metadatos mínimos; no publicar EXIF.
- Registrar uploader, rol, etapa, timestamp, hash, tamaño, MIME, dispositivo (si disponible).
- Restringir acceso por rol/etapa; registrar lecturas.
- Retener solo hasta que termine la disputa/plazo legal; luego eliminar/anonymizar.

#### 4.2.6 Logs y auditoría

El `AuditEvent` actual guarda `actorId`, `actorRole`, `eventType`, `fromStatus`, `toStatus`, `metadata`, `createdAt`. Es una buena base funcional, pero no es un registro de evidencia:

- no tiene hash ni cadena de hashes;
- no tiene firma/HMAC del servidor;
- no tiene IP/UA para todos los eventos;
- no tiene request ID ni correlation ID;
- no es append-only a nivel de base de datos (un administrador puede actualizar/borrar);
- `metadata` puede contener PII (nombre, email, teléfono, IP, UA) sin retención/minimización;
- no hay exportación certificada.

**Recomendación:** crear una tabla `AuditEventImmutable` o un ledger append-only con `prevHash`, `eventHash`, `payloadHash`, `serverSignature`, `requestId`, `ipHash`, `userAgentHash`; prohibir UPDATE/DELETE por permisos; replicar a un almacenamiento WORM; y ofrecer exportación con verificación.

#### 4.2.7 Valor probatorio de la aceptación clickwrap

Para que la aceptación sea defendible, la plataforma debe poder probar:

1. **Identidad:** el email fue verificado por OTP o Google; el usuario controla la cuenta.
2. **Acceso:** el usuario vio los términos y el aviso de privacidad antes de aceptar; el enlace estaba visible y funcional.
3. **Contenido:** el texto exacto aceptado está identificado por versión y hash.
4. **Manifestación:** el usuario marcó el checkbox y envió el formulario; el servidor recibió `acceptedTerms: true`.
5. **Momento:** timestamp del servidor, no del cliente.
6. **Integridad:** el registro de consentimiento no fue alterado; hash/cadena.
7. **Capacidad:** el usuario es mayor de edad y tiene capacidad; age gate/representación.
8. **Ausencia de vicios:** no hubo prechecked, dark patterns, presión ni vinculación forzada de marketing.

Hoy se prueban parcialmente 1, 4 y 5; faltan 2, 3, 6, 7 y 8.

### 4.3 Protección de datos

#### 4.3.1 Ley 8968: principios y obligaciones

La Ley 8968 se aplica a datos personales en bases automatizadas o manuales, públicas o privadas, y a toda modalidad de uso posterior; excluye bases exclusivamente internas, personales o domésticas no comercializadas (art. 2). Define dato personal como cualquier dato relativo a persona física identificada o identificable; dato sensible como información del fuero íntimo (origen racial, opiniones políticas, convicciones religiosas, condición socioeconómica, información biomédica/genética, vida y orientación sexual, entre otros); y tratamiento como cualquier operación sobre datos (art. 3). [L8968, arts. 2–3]

**Consentimiento (art. 5).** Antes de solicitar datos, el responsable debe informar de modo expreso, preciso e inequívoco:

- existencia de la base de datos;
- fines de la recolección;
- destinatarios y quiénes pueden consultarla;
- carácter obligatorio o facultativo de las respuestas;
- tratamiento que se dará;
- consecuencias de la negativa;
- posibilidad de ejercer derechos;
- identidad y dirección del responsable.

El consentimiento debe ser **expreso**, constar por escrito (físico o electrónico) y puede revocarse de la misma forma, sin efecto retroactivo. Solo no se requiere consentimiento en los casos tasados: orden judicial, datos de acceso irrestricto de fuentes públicas, o datos que deban entregarse por disposición constitucional/legal. Se prohíbe el acopio sin consentimiento informado o por medios fraudulentos, desleales o ilícitos. [L8968, art. 5]

**Calidad y retención (art. 6).** Los datos deben ser actuales, veraces, exactos y adecuados al fin; deben eliminarse cuando dejen de ser pertinentes o necesarios; no se conservan datos que puedan afectar al titular más allá de **diez años** desde la ocurrencia de los hechos, salvo disposición especial; si se conservan más, deben desasociarse. [L8968, art. 6.1]

**Derechos (art. 7).** Acceso, rectificación, supresión y consentimiento de cesión; el responsable debe responder de forma gratuita en **cinco días hábiles**. [L8968, art. 7]

**Datos sensibles (art. 9.1).** Se prohíbe el tratamiento de datos que revelen origen racial/étnico, opiniones políticas, convicciones religiosas/espirituales/filosóficas, salud, vida y orientación sexual, entre otros. La prohibición no se aplica cuando: interés vital, actividades de fundaciones/asociaciones con garantías, datos hechos públicos voluntariamente o necesarios para defensa de un derecho en procedimiento judicial, o fines sanitarios con profesional sujeto a secreto. **El consentimiento ordinario no es una excepción general.** [L8968, art. 9.1]

**Datos de acceso restringido (art. 9.2).** La fotografía, el teléfono privado y la dirección exacta de residencia no se consideran de acceso irrestricto; su tratamiento requiere consentimiento expreso o fines públicos. [L8968, art. 9.2–9.3]

**Seguridad y confidencialidad (arts. 10–11).** El responsable debe adoptar medidas técnicas y organizativas para evitar alteración, destrucción, pérdida, tratamiento o acceso no autorizado; el deber de secreto profesional/funcional subsiste después de terminada la relación. [L8968, arts. 10–11]

**Transferencia (art. 14).** Solo se pueden transferir datos si el titular autorizó expresa y válidamente y no se vulneran principios/derechos. [L8968, art. 14]

**Registro (art. 21).** Toda base de datos, pública o privada, administrada con fines de distribución, difusión o comercialización debe inscribirse ante PRODHAB; la inscripción no implica transferencia. [L8968, art. 21]

**Sanciones (arts. 28–31).** Multas según faltas leves, graves y gravísimas; entre las gravísimas: tratar datos sensibles, obtener datos por engaño/violencia/amenaza, revelar información confidencial, dar información falsa, tratar datos sin inscripción cuando corresponda, o transferir a bases de terceros países datos de costarricenses/extranjeros radicados sin consentimiento. [L8968, arts. 28–31]

#### 4.3.2 Reglamento 37554-JP: consentimiento, encargados, seguridad y brechas

**Consentimiento (arts. 4–6).** Debe ser libre, específico, informado, inequívoco e individualizado. En línea, el responsable debe poner a disposición un procedimiento para otorgarlo; el documento debe ser fácil de comprender, gratuito e identificado. La carga de probar el consentimiento recae en el responsable. [R37554, arts. 4–6]

**Revocación (arts. 7–9).** El titular puede revocar en cualquier momento; el responsable debe tener mecanismos expeditos, sencillos y gratuitos, y tramitar en cinco días hábiles, notificando a quienes recibieron los datos; la revocación no es retroactiva. [R37554, arts. 7–9]

**Retención (art. 11).** La conservación de datos que puedan afectar al titular no debe exceder diez años desde la terminación del objeto de tratamiento, salvo norma especial, acuerdo de partes, relación continuada o interés público. [R37554, art. 11]

**Encargado (arts. 30–31).** El encargado solo interviene según el contrato y las instrucciones del responsable; debe tratar solo para las finalidades instruidas, implementar medidas de seguridad, guardar confidencialidad, no transferir/difundir sin instrucción y suprimir los datos al terminar la relación, salvo previsión legal. [R37554, arts. 30–31]

**Protocolos mínimos (art. 32).** Políticas y manuales de privacidad, capacitación, control interno, procedimientos de derechos, historial de datos, mecanismo de comunicación de condiciones al receptor. Deben inscribirse ante PRODHAB. [R37554, art. 32]

**Seguridad (arts. 34–37).** Medidas administrativas, físicas y lógicas; factores de sensibilidad, tecnología, consecuencias, número de titulares, vulnerabilidades previas, valor de los datos; acciones mínimas: descripción de datos, inventario de infraestructura, tipo de sistema/programa, análisis de riesgos, medidas implementadas, riesgo residual, plan de trabajo; actualización ante cambios/vulneraciones. [R37554, arts. 34–37]

**Brechas (arts. 38–39).** El responsable debe informar al titular sobre cualquier irregularidad en el tratamiento/almacenamiento (pérdida, destrucción, extravío, etc.) dentro de **cinco días hábiles** desde que ocurrió o tuvo conocimiento, e iniciar revisión exhaustiva; debe informar también a PRODHAB con naturaleza del incidente, datos comprometidos, acciones correctivas y medios de información. [R37554, arts. 38–39]

**Transferencia (arts. 40–43).** La transferencia requiere consentimiento inequívoco del titular, salvo disposición legal; **no se considera transferencia** el traslado del responsable a un encargado, proveedor de servicios o intermediario tecnológico, o a empresas del mismo grupo de interés económico. La transferencia a un responsable receptor exige contrato con obligaciones equivalentes. [R37554, arts. 40–43]

#### 4.3.3 Mapa de datos del producto

| Dato | Origen | Finalidad | Base legal CR | Destinatarios | Retención propuesta | Riesgo |
|---|---|---|---|---|---|---|
| Email | Host, OTP, Google | Cuenta, avisos, comprobantes, reclamos | Consentimiento expreso (art. 5) | Resend, DB, Google/Privy | Cuenta activa + 24 meses; reclamos 5 años | Alto |
| Nombre | Host, Google, formulario | Identificar partes, términos, evidencia | Consentimiento | Host/mediador/DB | Igual que email | Alto |
| Teléfono | Formulario | Contacto/WhatsApp | Consentimiento | DB, host | Estadía + 12 meses | Medio (posible sobrecolección) |
| Documento de identidad | Formulario opcional | Verificación/disputa | Consentimiento específico | DB/admin/mediador | Hasta verificación + disputa; cifrado | Alto |
| IP y user agent | Request | Prueba de consentimiento/seguridad | Consentimiento + deber de seguridad | DB/logs | 2 años | Medio |
| Wallet pública | Generada | Escrow, payout | Consentimiento (con disclosure on-chain) | Trustless Work/Stellar (público) | On-chain permanente; DB cuenta | Alto (irreversible) |
| Fotos/PDF | Guest/host | Llegada, checkout, disputa | Consentimiento | R2/S3, host/guest/mediador | Disputa + 2 años; legal hold | Muy alto |
| Reclamo (motivo/monto) | Host/guest | Disputa | Consentimiento | Plataforma/mediador/otra parte | Disputa + 5 años | Alto (difamación si público) |
| Pagos/tx | Rails/Stellar | Funding/payout | Consentimiento/obligación legal | Rails/Stellar | 5–10 años | Alto |
| OTP/código | Auth | Seguridad | Consentimiento/seguridad | DB/cookie/logs | Minutos; no logs | Alto si se registra |
| Consentimiento/auditoría | Sistema | Prueba | Obligación legal/consentimiento | DB | 5–10 años | Alto |
| Dirección de propiedad | Host | Estadía/evidencia | Consentimiento | Público/DB | Cuenta + 2 años | Alto (seguridad física) |
| Código de reserva | Host | Vincular reserva | Consentimiento | Público/DB | Estadía + 2 años | Medio |
| Correos de soporte | Usuarios | Soporte | Consentimiento | Resend/DB | 2 años | Medio |

**Nota:** “consentimiento” no es una base universal para todo; cada finalidad requiere información y, cuando aplique, consentimiento separado. La seguridad se apoya en el deber del art. 10, pero la recolección sigue necesitando base legal.

#### 4.3.4 Base legal: la diferencia clave con el GDPR

En Costa Rica:

- **No hay “interés legítimo”** como base general.
- **La ejecución del contrato no está listada** como excepción al consentimiento en el art. 5.2.
- Las excepciones son tasadas: orden judicial, datos de acceso irrestricto de fuentes públicas, obligación constitucional/legal.
- El consentimiento debe ser expreso, informado, específico, inequívoco, individualizado y constar por escrito/electrónico.

Por tanto, el checkbox de términos no debe ser el único fundamento para:

- documento de identidad;
- teléfono;
- fotos;
- publicación de reclamos;
- transferencias a terceros;
- marketing.

**Recomendación:** consentimientos separados y granulares:

1. **Términos del depósito** (contractual, obligatorio).
2. **Aviso de privacidad y consentimiento de datos** para operar el depósito, escrow, reclamos y evidencia (obligatorio).
3. **Documento de identidad** (solo si es necesario; obligatorio si se exige, con finalidad y retención).
4. **Marketing** (opcional, no preseleccionado).
5. **Uso de imagen/testimonio** (opcional, separado).

Cada uno con versión, hash, timestamp, IP, UA y posibilidad de revocación.

#### 4.3.5 Aviso de privacidad: contenido mínimo

El aviso debe incluir, como mínimo recomendado (con los extremos exigidos por el artículo 5.1 de la Ley 8968):

- identidad, domicilio y contacto del responsable;
- existencia de la base de datos;
- finalidades y bases legales;
- datos obligatorios vs. facultativos y consecuencias de no darlos;
- destinatarios y encargados (R2/S3, Resend, Google, Privy, Trustless Work, Vercel, Sentry, DB);
- transferencias internacionales y mecanismo;
- plazo de conservación;
- derechos ARCO y cómo ejercerlos (canal, formulario, plazo);
- derecho a revocar el consentimiento;
- medidas de seguridad;
- cookies y tecnologías similares;
- menores;
- autoridad de control (PRODHAB) y vía de reclamo;
- cambios y versiones.

El aviso debe estar en español, ser accesible, y estar disponible **antes** de la recolección. La página `/legal/terms` actual no lo contiene. [L8968, art. 5.1; R37554, arts. 4–5]

#### 4.3.6 Cookies y marketing

- **Cookies esenciales:** sesión `rt_session`, OTP `rt_otp_challenge`, OAuth state. No requieren consentimiento de cookies en el sentido GDPR/ePrivacy si son estrictamente necesarias; sí deben explicarse en el aviso.
- **Analítica/marketing:** no se observaron cookies de analítica/píxeles. Si se agregan, requieren consentimiento previo para usuarios UE/UK (ePrivacy) y, en CR, información/consentimiento bajo Ley 8968 si recogen datos personales.
- **Marketing por email:** el reglamento de comercio electrónico prohíbe mecanismos automáticos o preseleccionados para obtener consentimiento y exige consentimiento expreso y constatable (art. 188). La Ley 10946, art. 29, refuerza la prohibición de comunicaciones no solicitadas y exige procedimientos efectivos de opt-out. [R37899, art. 188; L10946, art. 29]
- **Emails transaccionales:** no son marketing; se envían para ejecutar el servicio (OTP, confirmación, reclamo, liberación). El tratamiento de datos se cubre con el consentimiento/aviso, no con una base autónoma de “ejecución del contrato”. Deben ser claros, en español y con contacto.
- **CAN-SPAM (EE.UU.):** si se envía marketing a residentes de EE.UU., aplican requisitos de opt-out, dirección física y encabezados veraces (15 U.S.C. §7701 et seq.). [CAN-SPAM; condicional]

#### 4.3.7 Derechos ARCO, supresión y blockchain

- **Plazo:** cinco días hábiles para responder (Ley 8968, art. 7); cinco días para revocación (Reglamento, art. 8); tres días para confirmar cese (art. 9).
- **Gratuidad:** sí.
- **Canal:** debe ser claro, accesible y electrónico; no exigir condiciones imposibles.
- **Supresión vs. evidencia:** si el dato está vinculado a una disputa, la plataforma puede conservarlo bajo legal hold, pero debe informar la base y el plazo; no puede negar el derecho de forma indefinida.
- **Blockchain:** la wallet pública y las transacciones son inmutables y públicas. La supresión no puede borrar la cadena. El aviso debe explicarlo antes del consentimiento; el derecho de supresión se limita a los datos off-chain que la plataforma controla. **NO VERIFICADO** cómo resolvería PRODHAB un reclamo de supresión sobre datos on-chain; es un área gris.
- **Menores:** no hay régimen específico en la Ley 8968; se aplican capacidad/representación del Código Civil y el interés superior. Política recomendada: 18+ para contratar y no recolectar datos de menores sin representante. [CC, arts. 41 y ss.; L8968; NO VERIFICADO en detalle]

#### 4.3.8 Retención y eliminación

La Ley 8968 fija un límite de 10 años para los datos que puedan afectar al titular, no un mandato de conservar 10 años. El principio de calidad exige eliminar cuando el dato deja de ser necesario (art. 6.1). El reglamento permite 10 años desde la terminación del objeto, salvo norma especial, acuerdo, relación continuada o interés público (art. 11). [L8968, art. 6.1; R37554, art. 11]

**Política propuesta (a validar):**

| Categoría | Retención | Disparador | Excepción |
|---|---|---|---|
| Cuenta de usuario | Activa + 24 meses | Última interacción | Obligación legal |
| Depósito/escrow | 5 años | Resolución/liberación | Disputa/legal hold |
| Reclamos/evidencia | 5 años | Resolución | Disputa/legal hold |
| Documento de identidad | Hasta verificación + 1 año | Verificación | Disputa |
| Consentimiento/auditoría | 5 años | Última aceptación | 10 años máximo |
| OTP | 10 minutos | Emisión | — |
| Logs de seguridad | 12 meses | Evento | Investigación |
| Marketing | Hasta revocación + 2 años | Revocación | — |
| Soporte | 2 años | Ticket cerrado | Disputa |

**Implementación:** job de retención, campos `retentionUntil`, `deletedAt`, `anonymizedAt`; borrado en cascada controlado; anonimización de evidencia; bloqueo de backups; documentación de legal hold.

#### 4.3.9 Encargados y transferencias internacionales

**Costa Rica.** El régimen distingue:

- **Transferencia a otro responsable:** requiere consentimiento inequívoco del titular (Ley 8968, art. 14; Reglamento, art. 40).
- **Traslado a encargado/proveedor/intermediario tecnológico:** **no es transferencia** (Reglamento, art. 40), pero exige contrato/instrucciones (arts. 30–31, 43), seguridad (art. 34) y confidencialidad (art. 31(d)).
- **Venta/comercialización:** requiere consentimiento y, si aplica, inscripción/protocolo (arts. 21, 40–41).

**Proveedores probables:**

| Proveedor | Función | Datos | Rol CR | Instrumento | Estado |
|---|---|---|---|---|---|
| Cloudflare R2 | Evidencia | Fotos/PDF, metadatos | Encargado | DPA/SCC; verificar | **NO VERIFICADO** |
| AWS S3 (si se usa) | Evidencia | Fotos/PDF | Encargado | DPA/SCC; verificar | **NO VERIFICADO** |
| Privy | Wallet embebida | User ID, email, wallet | Encargado | DPA; verificar | **NO VERIFICADO** |
| Google | OAuth | Email, nombre, perfil | Encargado/controlador | DPA/SCC; verificar | **NO VERIFICADO** |
| Resend | Email | Email, contenido, metadata | Encargado | DPA/SCC; verificar | **NO VERIFICADO** |
| Vercel | Hosting/logs | IP, requests, logs | Encargado | DPA/SCC; verificar | **NO VERIFICADO** |
| Sentry | Errores | Stack traces, posible PII | Encargado | DPA; scrubbing | **NO VERIFICADO** |
| Trustless Work | Escrow API | Wallet, monto, property name | Encargado | DPA; verificar | **NO VERIFICADO** |
| DB gestionada (Neon/Supabase/RDS) | Base de datos | Todos los datos | Encargado | DPA/SCC; región | **NO VERIFICADO** |
| MoonPay/Ramp/anchor | On/off-ramp, KYC | KYC, pago | Controlador independiente | Contrato del usuario con el rail | **NO VERIFICADO** |

**Regla práctica:** no enviar documento de identidad al rail si el rail ya hace KYC; no recibir del rail datos de KYC que la plataforma no necesita; si se reciben, tratarlos como datos de alto riesgo con retención mínima.

#### 4.3.10 Brechas de datos

**Costa Rica:** cinco días hábiles para informar al titular y a PRODHAB, con naturaleza, datos comprometidos, acciones y contacto (Reglamento, arts. 38–39). No hay plazo de 72 horas vigente; el proyecto 25.826 lo propone, pero no es ley. [R37554, arts. 38–39; Expediente 25.826 — proyecto]

**GDPR:** 72 horas al supervisor, salvo probabilidad baja de riesgo; notificación a titulares si alto riesgo; documentar todas las brechas (arts. 33–34). **UK GDPR:** 72 horas a la ICO. **California:** notificación sin demora indebida a residentes afectados; notificación al Fiscal General si afecta a más de 500 residentes de California (Cal. Civ. Code §1798.82). [GDPR, arts. 33–34; ICO; Cal. Civ. Code §1798.82]

**Plan mínimo:**

- runbook con roles, contactos, plazos y plantillas;
- detección/contención/erradicación/recuperación;
- preservación de evidencia forense;
- evaluación de riesgo para titulares;
- notificación a PRODHAB/titulares/ICO/AG según aplique;
- comunicación con proveedores (SLA 24 h);
- post-mortem y acciones correctivas;
- seguro de ciberriesgo (recomendado, no obligatorio).

#### 4.3.11 DPIA y evaluación de impacto

La Ley 8968 no exige formalmente una DPIA. El reglamento exige un análisis de riesgos y un plan de medidas (arts. 34–37), que funcionalmente se aproxima. El GDPR exige DPIA cuando el tratamiento probablemente entrañe alto riesgo, en particular por evaluación sistemática y exhaustiva de aspectos personales, tratamiento a gran escala de categorías especiales o observación sistemática a gran escala (art. 35). [L8968; R37554, arts. 34–37; GDPR, art. 35]

**Recomendación:** hacer una DPIA interna aunque no sea obligatoria en CR, por:

- documento de identidad;
- fotos de personas/propiedad;
- datos financieros;
- wallets y trazabilidad on-chain;
- mediación de disputas;
- transferencias a EE.UU.;
- menores potenciales.

### 4.4 Ciberseguridad

#### 4.4.1 Marco aplicable

| Capa | Norma | Aplicación a RentTrust |
|---|---|---|
| Deber de seguridad | Ley 8968, art. 10; Reglamento 37554, arts. 34–37 | Sí; medidas técnicas/organizativas, análisis de riesgo, actualización |
| Confidencialidad | Ley 8968, art. 11; Reglamento, arts. 30–31 | Sí; empleados, mediadores, encargados |
| Brechas | Reglamento 37554, arts. 38–39 | Sí; 5 días hábiles |
| Delitos informáticos | Ley 9048; Código Penal, arts. 230–234 | Sí; acceso no autorizado, daño, suplantación, phishing |
| Sector público | Decreto 45061-MICITT | No; solo instituciones gubernamentales |
| Comercio electrónico | Ley 10946, arts. 3(d), 21, 28 (desde 2027) | Sí; seguridad de pagos y datos |
| Proyecto de ley | Expediente 25.826 | No vigente; monitorear cifrado/72 h |
| Proyecto de ciberseguridad | Expediente 24.939 | No vigente; monitorear |

#### 4.4.2 Hallazgos técnicos con impacto legal

1. **Bypass de autenticación por headers.** `getEvidenceActor` acepta `x-actor-id`, `x-actor-role` y `x-actor-email` si no hay sesión; `canActorAccessDeposit` deja pasar a cualquier `ADMIN_MEDIATOR`. Un atacante que conozca un `depositRequestId` (el endpoint público lo devuelve) puede **subir** evidencia a cualquier depósito y, con un ID de evidencia, **leerla**. Esto viola el deber de seguridad (Ley 8968, art. 10), el deber de confidencialidad (art. 11) y puede constituir acceso no autorizado/delito informático (Ley 9048). [Código: `server/storage/presigned-s3.ts`; L8968, arts. 10–11; L9048]
2. **Hash de evidencia no verificado.** Ver 4.2.4. Impacto: la evidencia no es confiable; la plataforma puede perder disputas y no puede probar integridad (CPC, art. 45.1).
3. **Exposición pública de PII.** Ver 0.6 y 4.1.4. Impacto: Ley 8968, difamación, seguridad física.
4. **Slug de baja entropía.** `randomBytes(3)` = 24 bits; sin rate limiting, enumeración factible. Impacto: acceso a datos, fraude, denegación.
5. **OTP en logs.** `sendOtpEmail` registra `email` y `code` en consola si no hay proveedor; en producción mal configurada, los códigos quedan en logs. Impacto: takeover de cuentas. [Código: `server/auth/otp.ts`]
6. **Presigned URL sin condiciones.** La URL PUT no firma content-type/tamaño; el cliente puede subir otro contenido. Impacto: malware, XSS en dominio de storage, evidencia falsa. [Código: `server/storage/presigned-s3.ts`]
7. **`notes` como JSON con documento de identidad.** El documento se guarda en un campo de texto libre, sin cifrado dedicado, y se mezcla con notas. Impacto: sobrecolección, acceso indebido, retención indefinida. [Código: `app/api/public/deposits/[slug]/route.ts`]
8. **Actualización de depósito sin estado.** El POST público puede cambiar `guestName`, `guestEmail` y `notes` en cualquier estado, incluido `FUNDED`; un atacante con slug puede redirigir comunicaciones. Impacto: fraude, integridad, Ley 8968. [Código: `app/api/public/deposits/[slug]/route.ts`]
9. **Roles de etapa no aplicados.** Host puede subir `ARRIVAL_2H` y guest puede subir `CHECKOUT_CLAIM`; no hay regla de rol/etapa. Impacto: evidencia fabricada, disputa injusta. [Código: `app/api/evidence/upload-url/route.ts`]
10. **Sin rate limiting/WAF visible.** Aplica a OTP, GET público, upload y login. Impacto: brute force, enumeración, abuso. **NO VERIFICADO** en despliegue.
11. **Sentry/logs sin scrubbing visible.** `captureServerError` puede enviar PII a Sentry. Impacto: transferencia adicional, retención. **NO VERIFICADO**.
12. **Backups/objeto inmutable no visibles.** No se observa Object Lock, versionado o cifrado de backups. **NO VERIFICADO**.

#### 4.4.3 Seguridad razonable: controles mínimos

- Cifrado en tránsito (TLS 1.2+) y en reposo (Postgres, R2/S3, backups).
- Cifrado a nivel de campo para documento de identidad/teléfono; claves gestionadas (KMS/secret manager).
- MFA para admins/mediadores; mínimo privilegio; cuentas separadas; revisión trimestral.
- Rotación de secretos (`SESSION_SECRET`, API keys); prohibido fallback en producción.
- Rate limiting/WAF/bot protection; slugs de 128 bits; expiración de links.
- Validación de MIME/tamaño; AV scanning; content-disposition attachment; dominio separado para storage.
- Verificación server-side de hash; Object Lock; logs de acceso.
- Auditoría append-only; exportación firmada; monitoreo de integridad.
- Backups cifrados; pruebas de restauración; plan de continuidad.
- Gestión de vulnerabilidades; pentest antes de Mainnet; parcheo.
- Vendor risk: DPAs, cuestionarios, SLA de brecha, subprocesadores.
- Incident response: runbook, tabletop, contacto con abogado/forense, seguro.
- Capacitación; background checks para admins; confidencialidad.

#### 4.4.4 Continuidad y notificación

No se localizó una obligación legal general de continuidad para una plataforma privada en Costa Rica; el deber de seguridad y la diligencia contractual exigen un plan razonable. El Decreto 45061 es un benchmark para sector público, no una obligación directa. [D45061; L8968, art. 10]

El Decreto 45061 establece un sistema de reporte para instituciones gubernamentales (con un plazo de 24 horas según análisis públicos del decreto); no se localizó que obligue a una plataforma privada como RentTrust. La plataforma puede reportar voluntariamente, pero no debe confundir ese canal con la obligación de brecha de datos ante PRODHAB/titulares (5 días hábiles). [D45061; R37554, arts. 38–39; NO VERIFICADO el plazo exacto para privados]

### 4.5 Accesibilidad y publicidad

#### 4.5.1 Ley 7600 y CONAPDIS

La Ley 7600 define accesibilidad como las medidas para asegurar que las personas con discapacidad tengan acceso, en igualdad de condiciones, al entorno físico, transporte, información y comunicaciones, **incluidos los sistemas y tecnologías de la información y las comunicaciones** (art. 2). El artículo 50 obliga a instituciones públicas y privadas a garantizar que la información dirigida al público sea accesible a todas las personas, según sus necesidades particulares. [L7600, arts. 2, 50]

El CONAPDIS es el órgano rector; entre sus funciones está fiscalizar y evaluar el cumplimiento de la normativa nacional e internacional por parte de entidades públicas y privadas, y sus criterios son vinculantes en su ámbito (Ley 9303, art. 3(b)). El reglamento de la Ley 7600 (Decreto 26831-MP) desarrolla accesibilidad; **no se localizó en él una norma técnica obligatoria específica para sitios web privados**. [L9303, art. 3(b); D26831]

**Conclusión razonable:** la obligación de accesibilidad de la información pública alcanza a la plataforma; no hay una norma técnica específica para web privada, pero WCAG 2.2 AA es el estándar técnico de referencia y el CONAPDIS puede fiscalizar. La falta de sanción específica no elimina el riesgo de amparo, reclamo administrativo y reputación. **NO VERIFICADO** el criterio técnico exacto que aplicaría CONAPDIS a una web privada.

**Ley 9742:** las plataformas intermediarias deben especificar en sus plataformas si los servicios de hospedaje ofrecidos cumplen o no con la Ley 7600 (art. 9(e)). El modelo `Property` no tiene campo de accesibilidad; falta. [L9742, art. 9(e); `prisma/schema.prisma`]

**Ley 10946:** la accesibilidad es principio (arts. 2–3(e)) y la información de la interfaz debe ser clara/accesible (art. 14). Desde 2027, refuerza la obligación. [L10946, arts. 2–3, 14]

#### 4.5.2 Acciones de accesibilidad

- Auditoría WCAG 2.2 AA de las páginas públicas, portal de depósito, dashboard y emails.
- HTML semántico, `lang="es"`, títulos jerárquicos, labels, `alt`, `aria-describedby` para errores, foco visible, navegación por teclado, contraste 4.5:1, texto redimensionable, targets 44×44, sin autoplay.
- Formularios con identificación de campos obligatorios, mensajes de error textuales y resumen de errores.
- Términos y aviso de privacidad en HTML accesible y PDF etiquetado; no solo imagen/PDF escaneado.
- Declaración de accesibilidad, canal de contacto y mecanismo de ajustes razonables.
- Pruebas con lectores de pantalla (NVDA, VoiceOver, TalkBack) y usuarios con discapacidad.
- Indicador de accesibilidad del hospedaje (Ley 9742, art. 9(e)) con opción “no verificada”, “parcial”, “certificada” y enlace a evidencia.

#### 4.5.3 Publicidad, imagen y reputación

**Publicidad.** La Ley 7472, art. 37, prohíbe la publicidad engañosa y obliga a rectificar; la Ley 10946, arts. 9, 26–27, agrega identificación, precio final, recomendaciones veraces, revelación de conexión material y protección de menores. [L7472, art. 37; L10946, arts. 9, 26–27]

**Claims de riesgo:**

- “Depósito 100% protegido” → absoluto; no hay seguro ni garantía de recuperación.
- “Sin riesgo” → falso; hay riesgo de contraparte, red, emisor, fraude.
- “Garantizado” → puede confundirse con garantía legal/seguro.
- “Exento de IVA” → no verificado.
- “Testnet” presentado como real → engañoso; debe etiquetarse “entorno de prueba, sin dinero real” mientras aplique.

**Imagen/derechos de imagen.** El Código Civil, arts. 47–48, prohíbe publicar, reproducir, exponer o vender la fotografía o imagen de una persona sin su consentimiento, salvo las excepciones legales (notoriedad, función pública, justicia/policía, hechos/acontecimientos de interés público o en público). Si se publica sin consentimiento, el afectado puede pedir medida cautelar de suspensión. [CC, arts. 47–48]

**Aplicación:**

- No usar fotos de huéspedes/hosts en marketing sin consentimiento escrito y separado.
- No usar evidencia de disputas en redes sociales.
- Si se usan testimonios, obtener release y revelar incentivos.
- Si se publican reclamos, anonimizar y no publicar acusaciones no probadas.

**Reputación/descargos.** El Código Penal tipifica injuria (art. 145), difamación (art. 146), calumnia (art. 147) y publicación/reproducción de ofensas (art. 152). Publicar el motivo de un reclamo no probado en un endpoint público puede exponer a la plataforma a responsabilidad por difamación si el contenido es falso y lesivo, además de la responsabilidad civil. [CP, arts. 145–147, 152]

**Recomendación:** el endpoint público no debe devolver `latestClaim.reason`; solo estado, monto y, si acaso, categoría. El motivo completo debe ser visible solo a las partes autenticadas y al mediador. Si se crea un muro/reputación, implementar notice/action, derecho de réplica, moderación y motivación (Ley 10946, arts. 40–41).

### 4.6 Resolución de disputas

#### 4.6.1 Ley 7727: mediación y conciliación

La Ley 7727:

- reconoce el derecho a la mediación/conciliación para diferencias patrimoniales disponibles (art. 2);
- permite practicarlas libremente y elegir al mediador de mutuo acuerdo (art. 5);
- da eficacia de cosa juzgada material a los acuerdos de conciliación judicial homologados y a los extrajudiciales (art. 9);
- exige requisitos formales del acuerdo: nombres/calidades, objeto, mediador, relación de acuerdos, proceso pendiente, advertencia de derechos y de consultar abogado, firmas y dirección de notificaciones (art. 12);
- impone deberes al mediador: imparcialidad, excusarse por conflicto de interés, informar el procedimiento y las implicaciones legales, confidencialidad (art. 13);
- impone secreto profesional sobre conversaciones/acuerdos parciales, sin valor probatorio salvo excepciones (art. 14);
- inhabilita al mediador para actuar como tercero neutral en un proceso posterior, salvo pacto (art. 16);
- responsabiliza por daños si se violan gravemente principios éticos o hay dolo (art. 17).

[L7727, arts. 2, 5, 9, 12–14, 16–17]

**Arbitraje:** el capítulo III de la Ley 7727 fue derogado por la Ley 10535 (art. 7), en vigor desde 02-04-2025. El arbitraje doméstico e internacional con sede en Costa Rica se rige por la Ley 8937 (reformada). El acuerdo arbitral debe constar por escrito; se cumple con comunicación electrónica si es accesible para consulta (Ley 8937, art. 7). El tribunal remite a arbitraje si se le solicita y no hay nulidad/ineficacia (art. 8). [L10535, art. 7; L8937, arts. 7–8]

#### 4.6.2 Arbitraje de consumo: la cláusula preconfeccionada es abusiva

La Ley 7472, art. 58, permite someter el diferendo a arbitraje **“en cualquier momento y de común acuerdo”**, cubriendo los gastos y eligiendo de la lista-registro de la CNC. El reglamento de consumo, art. 104, es explícito:

> “La imposición obligatoria del arbitraje, por parte del adherente en los contratos de adhesión se tendrá por no puesta por considerarse una cláusula abusiva de conformidad con el artículo 42 de la Ley N° 7472.”

[R37899, art. 104; L7472, arts. 42, 58]

**Conclusión:** una cláusula arbitral metida en el clickwrap, sin negociación y como condición para usar el servicio, es de alto riesgo de nulidad/abuso. No se debe usar como mecanismo principal. Si se quiere arbitraje:

- ofrecerlo **después** de que surja el conflicto, con consentimiento separado e informado;
- explicar costos, sede, idioma, número de árbitros, plazo y derechos;
- permitir al consumidor acudir a la CNC o a los tribunales sin renunciar;
- no condicionar la liberación del depósito a aceptar arbitraje;
- revisar si el arbitraje es administrado o ad hoc y si el laudo es ejecutable.

#### 4.6.3 La “mediación” interna de RentTrust

El código `resolveDisputeSplit` permite que un `ADMIN_MEDIATOR`:

- reciba el caso;
- fije `hostAmount` y `guestAmount`;
- ejecute `resolveDispute` en Trustless Work;
- registre `mediatorResolutionNote`;
- notifique a las partes.

No hay constancia de que ambas partes hayan aceptado el split, ni de que el mediador haya sido elegido de mutuo acuerdo, ni de que se hayan explicado los efectos legales, ni de que se haya permitido consultar abogado. [Código: `server/deposits/mediation.ts`]

**Riesgos:**

- **Si se llama “mediación”:** incumple los deberes de imparcialidad, conflicto de interés, información y confidencialidad de la Ley 7727, art. 13; el “acuerdo” no cumple los requisitos del art. 12; no tiene cosa juzgada; las partes pueden impugnarlo.
- **Si se llama “arbitraje”:** no hay acuerdo arbitral; la imposición es abusiva (R37899, art. 104); el laudo no existe.
- **Si se llama “decisión de la plataforma”:** es una decisión contractual/operativa; puede ser válida si los términos la prevén claramente y respetan el debido proceso, pero no es mediación ni arbitraje; el consumidor conserva CNC/tribunales.
- **Imparcialidad aparente:** el mediador es empleado/contratista de la plataforma, que cobra un fee y quiere cerrar casos; eso compromete la apariencia de imparcialidad. Si el mediador depende del mismo equipo que opera el escrow, hay conflicto estructural.

**Recomendación:**

1. Renombrar el proceso como **“resolución interna de disputas”** o **“revisión de reclamo”**, no “mediación”, salvo que se contrate un mediador independiente y se cumpla la Ley 7727.
2. Separar al mediador de las funciones comerciales; reporte a compliance/legal; conflicto de interés documentado; posibilidad de excusarse.
3. Requerir **consentimiento informado de ambas partes** para el split; si no hay acuerdo, mantener el estado `DISPUTE_OPEN` y remitir a CNC/tribunales o a un mediador independiente.
4. Registrar la aceptación/rechazo de cada parte, con timestamp, hash y texto.
5. Emitir una **decisión motivada** con hechos, evidencia, reglas aplicadas y vía de apelación.
6. No ejecutar la liberación on-chain sin consentimiento o sin una cláusula contractual clara que lo autorice y sea válida frente al consumidor.
7. Ofrecer una vía de apelación interna y preservar CNC/tribunales.
8. Si se usa Trustless Work `disputeResolver`, documentar que actúa como decisor contractual, no como árbitro.

#### 4.6.4 Jurisdicción y foro

- **Costa Rica:** la Ley 10946, art. 19, tiene por celebrados los contratos de consumo en el domicilio del consumidor; el consumidor no residente que celebra en Costa Rica puede elegir Costa Rica y derecho costarricense. Esto debilita cláusulas de foro exclusivo en el extranjero. [L10946, art. 19]
- **UE:** el Reglamento Bruselas I bis permite al consumidor demandar en su domicilio (arts. 17–19); una cláusula de foro solo es válida si se pacta después del conflicto, permite otros foros o no perjudica. El Reglamento Roma I, art. 6, impide privar al consumidor de las normas imperativas de su residencia habitual. [Bruselas I bis, arts. 17–19; Roma I, art. 6]
- **EE.UU.:** la validez de cláusulas de foro/arbitraje depende del estado y del derecho aplicable; no asumir que una cláusula de Costa Rica será oponible. **NO VERIFICADO** caso por caso.
- **Costa Rica/CNC:** la CNC puede conocer infracciones aunque exista arbitraje, salvo aspectos patrimoniales; el reglamento art. 104 lo confirma. [R37899, art. 104]

**Conclusión:** no usar una cláusula de foro exclusivo Costa Rica como si fuera oponible a consumidores UE. Para consumidores costarricenses, la CNC/tribunales son el foro natural; para UE, el foro del consumidor. La plataforma debe aceptar esta realidad y diseñar un mecanismo de resolución que no dependa de la exclusividad del foro.

#### 4.6.5 Mecanismos MEIC/CNC y PRODHAB

- **CNC:** denuncia gratuita, sin formalidades, por escrito o medios electrónicos; caducidad de seis meses; puede resolver, ordenar devolución, anular cláusulas y multar; sus resoluciones son ejecutables (Ley 7472, arts. 53, 56, 57, 64 bis; Ley 10360). [L7472; L10360]
- **PRODHAB:** reclamo por infracción a datos; procedimiento de protección de derechos; puede ordenar supresión/rectificación y sancionar (Ley 8968, arts. 13, 24–28). [L8968, arts. 13, 24–28]
- **CONAPDIS:** fiscalización de accesibilidad; criterios vinculantes (Ley 9303, art. 3(b)). [L9303, art. 3(b)]
- **ICT:** registro de hospedaje no tradicional y obligaciones de plataforma (Ley 9742, arts. 8–10). [L9742, arts. 8–10]

### 4.7 Extraterritorialidad

#### 4.7.1 GDPR / UK GDPR

**Cuándo aplica el GDPR:** cuando la plataforma ofrece bienes o servicios a personas en la UE o monitorea su comportamiento (art. 3(2)). La mera accesibilidad del sitio no basta; hay que valorar idioma, moneda, marketing, atención al cliente, términos y orientación al mercado. Si RentTrust recibe huéspedes UE y les ofrece el servicio, es probable que el GDPR aplique, aunque no tenga establecimiento en la UE. [GDPR, art. 3(2); EDPB Guidelines 3/2018]

**Obligaciones si aplica:**

- bases legales del art. 6 (consentimiento, contrato, obligación legal, interés legítimo, etc.);
- información del art. 13 (identidad, finalidades, bases, destinatarios, transferencias, plazos, derechos);
- derechos arts. 15–22 (acceso, rectificación, supresión, limitación, portabilidad, oposición, decisiones automatizadas);
- contrato de encargado del art. 28; registro de actividades del art. 30;
- seguridad del art. 32; brechas arts. 33–34 (72 h);
- DPIA del art. 35 si hay alto riesgo;
- representante en la UE del art. 27, salvo excepción;
- transferencias del Capítulo V (adecuación, SCCs, BCRs, excepciones);
- principios del art. 5 (minimización, limitación de finalidad, exactitud, limitación de conservación, integridad/confidencialidad, responsabilidad proactiva).

**UK GDPR:** régimen separado; si hay data subjects en Reino Unido, aplica el UK GDPR y la guía de la ICO; representante en el Reino Unido; transferencias con IDTA/Addendum. [ICO, UK GDPR]

#### 4.7.2 CCPA/CPRA

**Umbrales (2026):** la CCPA aplica a negocios con ánimo de lucro que hacen negocios en California, recogen datos de residentes y cumplen al menos uno de:

- ingresos brutos anuales superiores a **USD 26.625.000** (ajustado desde 2025);
- compran, venden o comparten datos de **100.000 o más** consumidores/hogares de California al año;
- derivan **50% o más** de sus ingresos de vender/compartir datos de residentes de California.

[CPPA, FAQ; CPPA, “Updated Monetary Thresholds”; Cal. Civ. Code §1798.140(d)(1)]

**Conclusión:** un piloto pequeño probablemente no alcanza los umbrales, pero si RentTrust escala a huéspedes de California o hace marketing dirigido, puede entrar. No asumir exclusión por estar fuera de EE.UU.

**Obligaciones si aplica:**

- aviso en la recolección (notice at collection) y política de privacidad;
- derechos de conocer, eliminar, corregir, opt-out de venta/compartición, limitar uso de datos sensibles, no discriminación;
- contratos de service provider/contractor con proveedores;
- divulgación de retención;
- evaluaciones de riesgo y auditorías de ciberseguridad (reglamentos 2026, según aplique);
- derecho de acción privado por brecha de datos (Cal. Civ. Code §1798.150), con daños de USD 107 a USD 799 por consumidor por incidente (ajustados 2025) o daños reales.

[CCPA, §§1798.100–1798.150; CPPA]

**California breach law:** notificación sin demora indebida a residentes afectados; al Fiscal General si afecta a más de 500 residentes de California (Cal. Civ. Code §1798.82). [Cal. Civ. Code §1798.82]

#### 4.7.3 Consumidores UE: retracto y foro

- **Retracto:** la Directiva 2011/83/UE excluye el desistimiento de 14 días para el alojamiento no residencial con fecha/período específico (art. 16(l)). La estadía de corta estancia con fechas fijas encaja en la exclusión. El servicio accesorio de escrow es discutible; no asumir que el depósito queda cubierto por la exclusión. [CRD, art. 16(l)]
- **Foro:** Bruselas I bis arts. 17–19; Roma I art. 6. El consumidor UE puede demandar en su domicilio y conserva las normas imperativas de su país. Una cláusula de foro Costa Rica no es oponible automáticamente. [Bruselas I bis; Roma I]
- **Ley aplicable:** Roma I art. 6; no se puede privar al consumidor de la protección de su residencia habitual. [Roma I, art. 6]

#### 4.7.4 Transferencias internacionales: matriz práctica

| Flujo | Ley CR | GDPR/UK | CCPA | Acción |
|---|---|---|---|---|
| CR → R2/S3 (EE.UU./global) | Encargado; no “transferencia” (R37554, art. 40); contrato/instrucciones | SCCs/TIA; DPF si certificado | Service provider contract | DPA + región + cifrado |
| CR → Privy (EE.UU.) | Encargado; contrato | SCCs/TIA; DPF si certificado | Service provider | DPA + minimización |
| CR → Google (EE.UU.) | Encargado/controlador según uso; consentimiento si controlador | SCCs/DPF | Service provider | DPA + revisar scopes |
| CR → Resend (EE.UU.) | Encargado; contrato | SCCs/TIA | Service provider | DPA + no marketing sin opt-in |
| CR → Vercel/Sentry (EE.UU.) | Encargado; contrato | SCCs/TIA | Service provider | DPA + scrubbing |
| CR → Trustless Work (EE.UU.) | Encargado; contrato | SCCs/TIA | Service provider | DPA + datos mínimos |
| UE → RentTrust (CR) | Responsable local | **No hay adecuación UE-CR**; SCCs/TIA | — | SCCs módulo 1/2 + TIA |
| UK → RentTrust (CR) | Responsable local | UK IDTA/Addendum | — | IDTA + TIA |
| CR → rail de pago (KYC) | Controlador independiente | Según rail | Según rail | No recibir KYC innecesario |

**Costa Rica no está en la lista de adecuación de la UE** al 2026-12-06. La Comisión Europea lista Andorra, Argentina, Brasil, Canadá (comercial), Faroe, Guernsey, Israel, Isle of Man, Japón, Jersey, Nueva Zelanda, Corea, Suiza, Reino Unido, EE.UU. (DPF), Uruguay y la Organización Europea de Patentes; Costa Rica no aparece. Por tanto, las transferencias UE→CR requieren SCCs/TIA u otra base del Capítulo V. [Comisión Europea, Adequacy decisions; EDPS Opinion 37/2026 confirma que Costa Rica no tiene decisión de adecuación]

**EE.UU.:** la decisión de adecuación UE-EE.UU. (DPF) solo cubre empresas certificadas; no cubre al gobierno ni a empresas no certificadas. Verificar cada proveedor. [Comisión Europea, EU-US DPF]

### 4.8 Obligaciones y acciones de producto/políticas

#### 4.8.1 P0 — antes de Mainnet / antes de escalar

| # | Acción | Fundamento | Evidencia de cierre |
|---:|---|---|---|
| 1 | Reescribir términos y aviso de privacidad en español, con identidad, fee, moneda, red, plazos, reclamos, retracto, mediación, datos, ARCO, contacto y versión | L7472 arts. 32, 34, 37, 42; R37899 arts. 183–191; L8968 art. 5 | Documento versionado + revisión legal |
| 2 | Implementar consentimientos separados: términos, datos, documento de identidad, marketing, imagen | L8968 art. 5; R37554 arts. 4–6; R37899 art. 188 | Registros independientes con hash |
| 3 | Guardar snapshot/hash de términos y aviso; versión, timestamp servidor, IP de confianza, UA, userId, OTP | L8454 arts. 6, 10; CPC art. 45.1 | `ConsentRecord` + export |
| 4 | Redactar PII del endpoint público: email, nombre, reservationCode, claim reason; exigir auth/OTP para detalles | L8968 arts. 5–7, 9; CP arts. 146, 152 | Endpoint probado con datos ficticios |
| 5 | Aumentar slug a 128 bits, expiración, rate limiting, no enumeración | L8968 art. 10 | Test de carga/seguridad |
| 6 | Eliminar auth por `x-actor-*`; solo sesión/Token firmado; rol servidor | L8968 arts. 10–11; L9048 | Revisión de código + pentest |
| 7 | Verificar hash server-side; Object Lock; content-type/tamaño; AV; acceso por rol/etapa | L8454 arts. 4, 6; CPC art. 45.1 | Flujo de evidencia end-to-end |
| 8 | Hacer `AuditEvent` append-only con hash chain y export | CPC art. 45.1; L8454 art. 6 | Prueba de manipulación falla |
| 9 | Separar mediador de operaciones; consentimiento de ambas partes; decisión motivada; apelación; no split vinculante sin acuerdo | L7727 arts. 13–14; L7472 art. 42(g) | Runbook de disputa |
| 10 | No imponer arbitraje en clickwrap; opt-in post-conflicto | R37899 art. 104; L7472 arts. 42(g), 58 | Términos revisados |
| 11 | DPAs/SCCs con R2/S3, Privy, Google, Resend, Vercel, Sentry, Trustless Work, DB; inventario de subprocesadores | R37554 arts. 30–31, 40–43; GDPR art. 28 | Contratos firmados |
| 12 | Plan de brecha con plazos CR 5 días, GDPR 72 h, California; plantillas | R37554 arts. 38–39; GDPR arts. 33–34 | Tabletop + runbook |
| 13 | Auditoría WCAG 2.2 AA y declaración de accesibilidad | L7600 arts. 2, 50; L9303 art. 3(b) | Informe + fixes |
| 14 | Campo de accesibilidad del hospedaje y disclosure Ley 7600 | L9742 art. 9(e) | UI + schema |
| 15 | Revisión fiscal de “exenta de IVA” y facturación | — | Opinión contable/tributaria |

#### 4.8.2 P1 — 0 a 6 meses

- Portal ARCO y revocación de consentimiento; flujo de borrado/anonymización con legal hold.
- Centro de privacidad: descarga de datos, historial de consentimientos, marketing opt-in/out.
- Aviso de cookies y consent management si se agregan analítica/píxeles.
- Retención automatizada (`retentionUntil`, job, backups).
- MFA para admins/mediadores; gestión de secretos; rotación.
- Rate limiting/WAF; monitoreo; alertas; pentest.
- Vendor risk: cuestionarios, SLA de brecha, subprocesadores, regiones.
- Política de imagen/testimonios; release; no uso de evidencia en marketing.
- Política de moderación/notice-action para contenido de usuarios (Ley 10946).
- Sistema de reclamaciones con estado y plazos (Ley 10946, art. 24/43).
- Comprobante de aceptación y de depósito con desglose.
- Email OTP en español; sin códigos en logs; footer de privacidad/contacto.
- Términos y aviso en formato descargable/print.

#### 4.8.3 P2 — 6 a 12 meses / pre-Mainnet

- DPIA formal; registro de actividades; mapa de datos actualizado.
- SOC 2/ISO 27001 roadmap; continuidad; backups; seguro ciber.
- Auditoría externa de términos, flujos y contratos.
- Plan de adecuación Ley 10946 (T&Cs, dark patterns, complaint system, ads/recommender, merchant due diligence, statement of reasons).
- Plan de transferencias UE/UK (SCCs, TIA, representante).
- Plan CCPA si se alcanzan umbrales.
- Formación de equipos (soporte, mediación, ingeniería) en consumo/datos/evidencia.
- Simulación de inspección CNC/PRODHAB y de brecha.

### 4.9 Correcciones a los documentos y al código actuales

| Documento / archivo | Texto o conducta actual | Problema | Corrección propuesta |
|---|---|---|---|
| `docs/legal-compliance-cr.md` | “Ley N.º 7527 exclusion” para todo hospedaje temporal | La exclusión del art. 7(b) exige calificación del ICT y alquiler por temporadas; no es automática | Describir Ley 9742 como marco principal; invocar art. 7 solo si se cumple; agregar registro ICT |
| `docs/legal-compliance-cr.md` | “Garantía en custodia (exenta de IVA)” | Conclusión fiscal no verificada | Sustituir por “monto reembolsable en custodia; tratamiento fiscal a confirmar” |
| `docs/legal-compliance-cr.md` | Checklist de consumo/datos limitado a términos y logs | Faltan aviso de privacidad, consentimientos separados, ARCO, retención, DPAs, brecha, accesibilidad, Ley 10946 | Ampliar checklist con secciones 4.3, 4.5 y 4.8 |
| `docs/legal-compliance-cr.md` | No menciona Ley 10023/ciber | Riesgo de premisa incorrecta | Agregar nota: Ley 10023 no es ciber; Decreto 45061 no aplica; Ley 9048/8968 sí |
| `frontend/app/legal/terms/page.tsx` | Sección 1 afirma exclusión de Ley 7527 | Sobregeneraliza | Reescribir con Ley 9742 y art. 7 condicionado |
| `frontend/app/legal/terms/page.tsx` | Sección 3 afirma “exenta de IVA” | No verificado | Neutralizar y remitir a asesor fiscal |
| `frontend/app/legal/terms/page.tsx` | No hay aviso de privacidad, fee, retracto, mediación, foro, contacto, versión/hash | Incumple información precontractual y datos | Agregar secciones y enlaces; versionar |
| `frontend/lib/legal-cr.ts` | `ConsentRecord` solo tiene version, acceptedAt, IP, UA | No prueba identidad, contenido, hash, alcance | Agregar `termsHash`, `privacyVersion`, `privacyHash`, `consentScope`, `serverTimestamp`, `ipSource`, `userId`, `sessionId`, `otpVerifiedAt`, `method` |
| `frontend/lib/legal-cr.ts` | `buildConsentRecord` toma el primer `x-forwarded-for` | IP puede ser spoofeada si el proxy no es confiable | Validar proxy; usar IP de confianza; registrar fuente |
| `frontend/app/api/public/deposits/[slug]/route.ts` | GET devuelve `guestName`, `guestEmail`, `reservationCode`, `latestClaim.reason` | PII y difamación | Redactar; auth/OTP para detalles; no motivo público |
| `frontend/app/api/public/deposits/[slug]/route.ts` | POST actualiza cualquier estado y crea `TERMS_ACCEPTED` sin versión/hash | Integridad/fraude | Restringir a `PENDING_FUND`; validar versión/hash; no cambiar email post-OTP |
| `frontend/server/storage/presigned-s3.ts` | `getEvidenceActor` acepta headers `x-actor-*` | Bypass de autenticación | Eliminar fallback; solo sesión/Token firmado |
| `frontend/server/storage/presigned-s3.ts` | Hash del cliente no se verifica | Evidencia no confiable | Verificación server-side; Object Lock; metadata |
| `frontend/server/auth/otp.ts` | Loggea email+código si no hay proveedor; subject en inglés | Fuga de OTP; idioma | No loggear en producción; email en español; rate limit |
| `frontend/server/deposits/mediation.ts` | Split vinculante sin consentimiento de partes | Mediación/arbitraje sin acuerdo; abuso | Consentimiento/independencia/apelación; o decisión contractual motivada |
| `frontend/prisma/schema.prisma` | `notes` guarda teléfono/documento; `AuditEvent` mutable; sin retención | PII/evidencia | Campos dedicados cifrados; `ConsentRecord`; `retentionUntil`; audit inmutable |
| `frontend/server/notifications/templates.ts` | Footer genérico; OTP inglés | Información/idioma | Footer con privacidad/contacto; OTP español; opt-in marketing |
| `docs/payment-rails.md` | Fee table sin disclosure al usuario | Precio total | Agregar ejemplo de fee/costos/on-ramp/off-ramp y FX |

### 4.10 Preguntas para el abogado

**Consumo y comercio electrónico**

1. ¿RentTrust es “comerciante/proveedor” bajo la Ley 7472 respecto del depósito, del escrow y de la mediación? ¿Puede serlo también respecto del hospedaje?
2. ¿El depósito es un “servicio” para el retracto del art. 40, o una garantía reembolsable fuera del ámbito? ¿Prevalece el plazo de 8 días naturales de la ley o los 8 días hábiles del reglamento?
3. ¿La plataforma responde solidariamente por el daño causado por el huésped al inmueble o por la conducta del host? ¿Cómo se distribuye la responsabilidad entre plataforma, host y guest?
4. ¿El fee de 100 bps debe mostrarse como parte del “precio total” del depósito? ¿Cómo se trata el fee cuando lo absorbe el host o la plataforma?
5. ¿La cláusula de “liberación automática” es oponible al consumidor si no hubo aviso efectivo? ¿Qué plazo y forma de aviso se requieren?
6. ¿Es válido el clickwrap actual con checkbox + enlace, o se requiere firma electrónica simple/certificada para el depósito? ¿Qué evidencia mínima exigiría la CNC/tribunal?
7. ¿La Ley 9742, art. 9, obliga a RentTrust a inscribirse en Hacienda, retener impuestos o suscribir convenios con ICT, aunque solo gestione el depósito y no el precio del hospedaje?

**Contratación electrónica y evidencia**

8. ¿Un hash SHA-256 calculado por el servidor y almacenado con Object Lock es suficiente para acreditar integridad bajo el CPC art. 45.1, o se requiere pericial/sello de tiempo?
9. ¿Qué valor probatorio tiene un `AuditEvent` en PostgreSQL sin firma/cadena? ¿Cómo se debe exportar para que sea admisible?
10. ¿La aceptación por OTP + checkbox cumple “consentimiento expreso” de la Ley 8968, o se requiere un documento separado firmado?
11. ¿Cómo se debe tratar la evidencia fotográfica con rostros/menores/datos de salud para no caer en datos sensibles?
12. ¿Qué cadena de custodia y retención debe tener la evidencia para no ser excluida o desestimada?

**Protección de datos**

13. ¿La base de datos de RentTrust es inscribible ante PRODHAB bajo el art. 21, o es una base interna excluida? ¿Se requiere protocolo de actuación/inscripción?
14. ¿El traslado a R2/S3, Privy, Google, Resend, Vercel, Sentry y Trustless Work califica como “encargado” (art. 40 del reglamento) o como “transferencia” (art. 14 de la ley)? ¿Qué contratos exige PRODHAB?
15. ¿El consentimiento por checkbox puede cubrir documento de identidad, teléfono y fotos, o se requieren consentimientos separados? ¿Cómo se prueba la identidad del titular?
16. ¿Cómo se concilia el derecho de supresión con la evidencia de disputas y con la inmutabilidad de la blockchain?
17. ¿La plataforma debe registrar/notificar una brecha a PRODHAB en 5 días hábiles aunque no haya certeza de daño? ¿Qué contenido mínimo exige?
18. ¿Es válido el consentimiento de un huésped que no crea cuenta y solo recibe un link del host? ¿Quién es el responsable: host, plataforma o ambos?
19. ¿Se requiere DPIA/aviso de cookies bajo Ley 8968 si no hay analítica? ¿Y si se agrega?
20. ¿Cómo se tratan datos de menores que se hospedan con sus familias?

**Ciberseguridad**

21. Sin ley general de ciberseguridad, ¿qué estándar de “seguridad razonable” aplicaría un tribunal/CNC/PRODHAB? ¿Bastaría ISO 27001/SOC 2 o hay que acreditar controles específicos?
22. ¿La plataforma tiene deber de reportar incidentes al CSIRT-CR aunque sea privada? ¿Voluntario o obligatorio?
23. ¿Qué responsabilidad civil/penal existe por el bypass de headers y por el hash no verificado?

**Accesibilidad y publicidad**

24. ¿La Ley 7600, art. 50, es directamente exigible a una web privada? ¿Qué criterio técnico aplicaría CONAPDIS? ¿WCAG 2.2 AA es suficiente?
25. ¿La Ley 9742, art. 9(e), obliga a mostrar accesibilidad de cada propiedad? ¿Qué evidencia se requiere?
26. ¿Qué claims de marketing (“protegido”, “seguro”, “garantizado”) son defendibles? ¿Cómo se sustancia la publicidad?
27. ¿Se requiere consentimiento escrito para usar fotos de huéspedes/hosts en marketing? ¿Qué pasa con menores?
28. ¿Publicar el motivo de un reclamo en un endpoint público genera riesgo de difamación para la plataforma? ¿Cómo se mitiga?

**Disputas y extraterritorialidad**

29. ¿El proceso interno puede llamarse “mediación” si el mediador es empleado de la plataforma? ¿Qué independencia/confidencialidad exige la Ley 7727?
30. ¿Puede la plataforma ejecutar un split sin consentimiento de ambas partes? ¿Qué cláusula sería válida y qué límites consumeristas tendría?
31. ¿Es válida una cláusula arbitral opt-in posterior al conflicto? ¿Qué requisitos de información/costos exige la CNC?
32. ¿Cómo se hace oponible una cláusula de foro Costa Rica a consumidores UE/EE.UU.? ¿Se debe renunciar a ella?
33. ¿El GDPR aplica si RentTrust solo opera en CR pero recibe huéspedes UE? ¿Se requiere representante art. 27?
34. ¿CCPA aplica al piloto? ¿Qué pasa si se alcanzan los umbrales?
35. ¿Qué SCCs/TIA se requieren para UE→CR y CR→EE.UU.? ¿El DPF de cada proveedor es suficiente?

**Fiscal/financiero (fuera de alcance, pero bloqueante)**

36. ¿El depósito es “exento de IVA”? ¿Cómo se factura el fee y la retención por daños?
37. ¿El escrow no custodial/USDC requiere autorización SUGEF/Ley 7786? ¿La estructura de Trustless Work cambia la calificación?

### 4.11 Fuentes oficiales

| ID | Fuente | URL | Fecha / consulta | Uso |
|---|---|---|---|---|
| L7472 | Ley 7472, Promoción de la Competencia y Defensa Efectiva del Consumidor (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=26481 | Consultada 2026-12-06 | Consumo, cláusulas, retracto, CNC |
| R37899 | Decreto 37899-MEIC, Reglamento a la Ley 7472 (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=75696 | Consultada 2026-12-06 | Comercio electrónico, precio, retracto, arbitraje |
| L10360 | Ley 10360, Acceso a la Justicia para las Personas Consumidoras (La Gaceta N.° 76 del 03-05-2023) | https://www.imprentanacional.go.cr/pub/2023/05/03/COMP_03_05_2023.pdf | Consultada 2026-12-06 | CNC, nulidad de cláusulas, ejecución |
| L10946 | Ley 10946, Gobernanza de los Servicios Digitales y el Comercio Electrónico (Alcance 80 a La Gaceta 116 del 24-06-2026) | https://www.imprentanacional.go.cr/pub/2026/06/24/ALCA80_24_06_2026.pdf | Consultada 2026-12-06 | Comercio electrónico, plataformas, sanciones |
| L8454 | Ley 8454, Certificados, Firmas Digitales y Documentos Electrónicos (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=55666 | Consultada 2026-12-06 | Documento electrónico, firma, conservación |
| CC | Código Civil (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=15437 | Consultada 2026-12-06 | Contratos, consentimiento, imagen |
| CCom | Código de Comercio (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=6239 | Consultada 2026-12-06 | Contratos mercantiles, forma, perfeccionamiento |
| CPC | Código Procesal Civil (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=81360 | Consultada 2026-12-06 | Prueba electrónica, carga de la prueba |
| L8968 | Ley 8968, Protección de la Persona frente al Tratamiento de sus Datos Personales (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=70975 | Consultada 2026-12-06 | Datos, consentimiento, derechos, sanciones |
| R37554 | Decreto 37554-JP, Reglamento a la Ley 8968 (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=74352 | Consultada 2026-12-06 | Consentimiento, encargados, seguridad, brechas, transferencias |
| PRODHAB | PRODHAB, Normativa y preguntas frecuentes | https://prodhab.go.cr/acercade/normativa/ | Consultada 2026-12-06 | Vigencia, registro, derechos, brechas |
| L9048 | Ley 9048, Delitos Informáticos y Conexos (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=73583 | Consultada 2026-12-06 | Delitos informáticos |
| CP | Código Penal (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=5027 | Consultada 2026-12-06 | Injuria, difamación, calumnia, delitos informáticos |
| D45061 | Decreto 45061-MICITT, Gobernanza en Ciberseguridad (MICITT) | https://micitt.go.cr/node/2309 | Consultada 2026-12-06 | Ciberseguridad sector público |
| L7600 | Ley 7600, Igualdad de Oportunidades (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=23261 | Consultada 2026-12-06 | Accesibilidad, información pública |
| D26831 | Decreto 26831-MP, Reglamento a la Ley 7600 (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=53160 | Consultada 2026-12-06 | Accesibilidad |
| L9303 | Ley 9303, Creación del CONAPDIS (MTSS) | https://www.mtss.go.cr/elministerio/marco-legal/documentos/ley_9303.pdf | Consultada 2026-12-06 | Fiscalización CONAPDIS |
| L7727 | Ley 7727, RAC (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=26393 | Consultada 2026-12-06 | Mediación, conciliación |
| L10535 | Ley 10535, Armonización del Arbitraje (La Gaceta N.° 182 del 01-10-2024) | https://www.imprentanacional.go.cr/pub/2024/10/01/COMP_01_10_2024.pdf | Consultada 2026-12-06 | Derogatoria del arbitraje de la Ley 7727 |
| L8937 | Ley 8937, Ley de Arbitraje (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=70344 | Consultada 2026-12-06 | Acuerdo arbitral, forma electrónica |
| L7527 | Ley 7527, Arrendamientos Urbanos y Suburbanos (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=23655 | Consultada 2026-12-06 | Exclusión de hospedaje/turismo |
| L9742 | Ley 9742, Hospedaje No Tradicional (SCIJ) | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=90073 | Consultada 2026-12-06 | Obligaciones de plataformas, accesibilidad |
| L10023 | Ley 10023, juntas directivas locales de bancos del Estado (La Gaceta N.° 213 del 04-11-2021) | https://www.imprentanacional.go.cr/pub/2021/11/04/COMP_04_11_2021.pdf | Consultada 2026-12-06 | Corrección de premisa |
| P25826 | Expediente 25.826, reforma a Ley 8968 (Alcance 139 a La Gaceta 196 del 16-10-2026) | https://www.imprentanacional.go.cr/pub/2026/10/16/ALCA139_16_10_2026.pdf | Consultada 2026-12-06 | Proyecto cifrado/72 h; no vigente |
| P24939 | Expediente 24.939, ley marco de infraestructuras críticas y ciberseguridad | https://delfino.cr/asamblea/proyecto/24939 | Consultada 2026-12-06; **NO VERIFICADO** estado exacto | Proyecto; no vigente |
| GDPR | Reglamento (UE) 2016/679 | https://eur-lex.europa.eu/eli/reg/2016/679/oj | Consultada 2026-12-06 | GDPR |
| EDPB | Guidelines 3/2018 on territorial scope (Article 3) | https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-32018-territorial-scope-gdpr-article-3-version_en | Consultada 2026-12-06 | Ámbito territorial |
| UK GDPR | ICO, UK GDPR guidance | https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/ | Consultada 2026-12-06 | UK GDPR |
| CCPA | California Civil Code §1798.100 et seq. | https://leginfo.legislature.ca.gov/faces/codes_displayText.xhtml?lawCode=CIV&division=3.&title=1.81.5.&part=4.&chapter=&article= | Consultada 2026-12-06 | CCPA/CPRA |
| CPPA | CPPA, FAQ y umbrales | https://cppa.ca.gov/faq ; https://cppa.ca.gov/regulations/cpi_adjustment.html | Consultada 2026-12-06 | Umbrales, derechos |
| CalBreach | Cal. Civ. Code §1798.82 | https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.82 | Consultada 2026-12-06 | Notificación de brecha California |
| CRD | Directiva 2011/83/UE | https://eur-lex.europa.eu/eli/dir/2011/83/oj | Consultada 2026-12-06 | Retracto UE, art. 16(l) |
| RomaI | Reglamento (CE) 593/2008 | https://eur-lex.europa.eu/eli/reg/2008/593/oj | Consultada 2026-12-06 | Ley aplicable, art. 6 |
| Bruselas | Reglamento (UE) 1215/2012 | https://eur-lex.europa.eu/eli/reg/2012/1215/oj | Consultada 2026-12-06 | Competencia judicial, arts. 17–19 |
| Adequacy | Comisión Europea, Adequacy decisions | https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en | Consultada 2026-12-06 | Costa Rica no adecuada |
| DPF | Comisión Europea, EU-US data transfers / Data Privacy Framework | https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en | Consultada 2026-12-06 | DPF solo certificados |
| CANSPAM | FTC, CAN-SPAM Act | https://www.ftc.gov/business-guidance/privacy-security/can-spam | Consultada 2026-12-06 | Marketing EE.UU. |

---

## 5. Cierre

### 5.1 Lo que este memo no puede concluir

- No concluye que el producto cumpla o no la Ley 7472, la Ley 8968, la Ley 7600, la Ley 9742 o la Ley 10946; identifica obligaciones y brechas.
- No concluye sobre la calificación financiera del escrow/USDC (SUGEF/Ley 7786), IVA/facturación, AML/KYC, licencias ICT/municipales ni seguros.
- No concluye sobre la validez final de una cláusula arbitral o de foro frente a consumidores UE/EE.UU.; depende del caso y del juez.
- No verifica los contratos, certificaciones, regiones ni prácticas de los proveedores (R2, Privy, Google, Resend, Vercel, Sentry, Trustless Work, DB, rails).
- No verifica el estado exacto del expediente 24.939 ni la publicación del reglamento de la Ley 10946.

### 5.2 Recomendación inmediata

Antes de cualquier campaña de Mainnet:

1. Congelar el flujo de consentimiento y evidencia; no seguir recogiendo documento de identidad/fotos sin aviso y base legal.
2. Redactar aviso de privacidad y términos con abogado; implementar consentimientos separados y snapshot/hash.
3. Cerrar el bypass de headers, la exposición pública de PII y la verificación de hash.
4. Separar la mediación interna de la decisión vinculante; documentar consentimiento y apelación.
5. Firmar DPAs/SCCs y definir retención/brecha.
6. Auditar accesibilidad y publicidad.

**Fin del memo.**
