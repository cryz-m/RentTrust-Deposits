# RentTrust Deposits — Memo legal consolidado (Costa Rica)

> **Nota sobre rutas (a la fecha de corte, 2026-12-06):** este memo cita `docs/escrow-roles.md`, `docs/payment-rails.md` y `docs/legal-compliance-cr.md`, que eran las rutas vigentes al redactarlo. Esos documentos se movieron y hoy están en [`docs/architecture/escrow-roles.md`](architecture/escrow-roles.md), [`docs/payments/payment-rails.md`](payments/payment-rails.md) y [`docs/legal/legal-compliance-cr.md`](legal/legal-compliance-cr.md). Las citas del memo se conservan sin cambios porque describen el texto de esos documentos en la fecha del memo.

**Documento de investigación para revisión de abogado costarricense**

## 1. Portada

| Campo | Valor |
|---|---|
| Producto | RentTrust Deposits — plataforma de depósitos de garantía para alquileres de corta estancia, con escrow en Stellar/Trustless Work, USDC, fee de plataforma de 100 bps y operación prevista en Costa Rica |
| Fecha de corte | **2026-12-06** |
| Jurisdicción principal | Costa Rica |
| Alcance | Financiero, criptoactivos, pagos, PSAV/VASP, escrow, stablecoins, SINPE, PSP/CAR, AML/CFT, consumo, comercio electrónico, contratación electrónica, prueba, protección de datos, ciberseguridad, accesibilidad, imagen, hospedaje/turismo, municipal, tributación, resolución de disputas y extraterritorialidad |
| Fuera de alcance | Opinión definitiva de licenciamiento; auditoría técnica; contratos reales con proveedores; ordenanzas municipales específicas; cuantificación de impuestos; derecho de familia, laboral, penal especial y propiedad intelectual sustantiva |
| Destinatario | Abogado/a costarricense con experiencia regulatoria, tributaria y de consumo, para validación y opinión legal |
| Naturaleza | Investigación documental consolidada. **No es asesoría legal, no sustituye una opinión jurídica y no crea relación abogado-cliente.** |
| Documentos base | `docs/legal-research/01-financiero-cripto-aml.md`, `02-consumo-datos-contratos.md`, `03-hospedaje-tributos-municipal.md` (no modificados) |

> **Advertencia de uso.** Este memo sintetiza tres investigaciones previas y verifica el estado del repositorio a la fecha de corte. Las afirmaciones marcadas **NO VERIFICADO** no deben usarse como base de decisión sin confirmación primaria o factual. Las marcadas **CONFLICTO** reflejan desacuerdos entre las fuentes o entre los tres documentos base y se explican en §7. Las normas y criterios pueden cambiar después del 2026-12-06.

---

## 2. Resumen ejecutivo

### 2.1 Lectura de una página

RentTrust puede lanzar un piloto en **Testnet** sin licencia financiera si no hay valor real, no se compra Testnet USDC con dinero real y los términos dicen exactamente eso. Ese piloto, sin embargo, **no puede presentarse como “non-custodial” en sentido jurídico** mientras el servidor pueda firmar por el host y el huésped: el contrato de Trustless Work es no custodial, pero la wallet y la firma están bajo control de la plataforma. Bajo la definición de PSAV de la Ley 10961 (art. 15 quater de la Ley 7786), “custodia, depósito, administración o control, por cualquier medio” es suficiente para discutir seriamente la calificación.

**Mainnet es un proyecto distinto.** Activa, como mínimo: (i) calificación PSAV y registro ante SUGEF; (ii) programa AML/CFT completo; (iii) screening de sanciones y hold previo al auto-release; (iv) pruebas de origen de fondos y travel rule cuando aplique; (v) contratos y DPAs con todos los proveedores; (vi) disclosures de riesgo cripto; (vii) una estructura de custodia o de firma que sea coherente con lo que se declara.

**Fiat es un tercer proyecto.** Si el dinero fiduciario entra en una cuenta de la plataforma —aunque sea por minutos— hay administración de recursos de terceros y régimen PSP/CAR del BCCR. El PSP debe ser persona jurídica nacional afiliada al SINPE, inscrita ante SUGEF por los artículos 15 y 15 bis de la Ley 7786. Un anchor extranjero no puede ser PSP costarricense. El código actual solo tiene un rail simulado (`TestnetMockRailProvider`); no hay integración real que analizar.

**Consumo y datos ya son exigibles.** La Ley 7472 y el Reglamento 37899-MEIC obligan hoy a información precontractual, precio total, confirmación, comprobante y cláusulas no abusivas. La Ley 10946 se suma desde el **24-06-2027**, no antes. La Ley 8968 exige consentimiento expreso, informado, específico e inequívoco, y el reglamento impone la carga de probarlo. El checkbox actual, sin aviso de privacidad ni hash del texto, no alcanza ese estándar.

**Hospedaje y tributos tienen una premisa que debe corregirse.** Las fechas fijas de check-in y check-out **no excluyen automáticamente** la Ley 7527: el artículo 7(b) exige calificación del ICT mediante resolución motivada y alquiler “por temporadas”; el 7(a) cubre hoteles y establecimientos similares, no cualquier apartamento. El marco específico es la Ley 9742 (estancias de 24 horas a un año). Y “Garantía en custodia (exenta de IVA)” es técnicamente incorrecta: un depósito reembolsable está **fuera del hecho generador**, no “exento”; si se aplica a renta, servicios o consumos, hay IVA del 13%; si se aplica a daños, la calificación es discutible y **NO VERIFICADO**.

### 2.2 Top 10 riesgos y bloqueos priorizados

| # | Riesgo / bloqueo | Prioridad | Impacto concreto | Acción mínima |
|---:|---|---|---|---|
| 1 | **Control de wallets y firma server-side.** `signUserTransactionXdr` firma cualquier XDR por `userId`; Privy usa app ID + app secret, no sesión del usuario; en Testnet la llave se deriva de un secreto del servidor (`EMBEDDED_WALLET_DEV_SECRET` o el secreto de sesión). | **Bloqueante Mainnet** | Activa el supuesto (iii) “custodia, depósito, administración o control” y el (ii) “transferencias” de la Ley 10961; desmiente el discurso no custodial; expone a responsabilidad por pérdida o firma no autorizada. | Migrar a wallet user-controlled/passkey; eliminar firma server-side en producción; separar `releaseSigner` y `disputeResolver`; prohibir el fallback determinístico en producción (fail closed). |
| 2 | **PSAV sin ruta de inscripción y sin programa AML/CFT.** La ley obliga desde el 19-09-2026, pero no se localizó formulario/procedimiento PSAV en SUGEF 11-18 ni en el portal de sujetos inscritos. | **Bloqueante Mainnet** | Operar sin inscripción es infracción; el registro no es licencia, pero es condición para operar y bancarizarse. Sin KYC, PEP, sanciones, monitoreo, STR y travel rule no hay defensa. | Consulta formal a SUGEF; designar oficial de cumplimiento; construir programa y gobernanza; presupuestar 6 meses de adecuación. |
| 3 | **Fiat sin PSP/CAR autorizado.** El rail actual es simulado; si se recibe fiat en cuenta propia o se agrega/retiene, se activa el régimen PSP. | **Bloqueante fiat** | PSP debe ser persona jurídica nacional afiliada al SINPE, con 100% de recursos de terceros en cuentas SINPE del BCCR y CAR individualizadas. Recibir fiat sin PSP es captación/servicio no autorizado. | Usar PSP/anchor costarricense autorizado; settlement directo; prohibir cuentas puente; verificar autorización BCCR e inscripción SUGEF. |
| 4 | **Fuga de PII y bypass de autenticación.** `GET /api/public/deposits/[slug]` devuelve nombre, email, código de reserva, motivo del último reclamo, dirección y metadatos de evidencia; el slug usa 3 bytes (24 bits); `getEvidenceActor` acepta `x-actor-id`/`x-actor-role`; cualquier `ADMIN_MEDIATOR` pasa `canActorAccessDeposit`. | **Bloqueante** | Enumeración factible; exposición de datos (Ley 8968), difamación por acusaciones no probadas (CP arts. 146, 152), seguridad física por dirección, fraude por cambio de email. | Redactar el GET; auth/OTP para detalle; slug ≥128 bits y expiración; rate limiting; eliminar `x-actor-*`; autorización por rol y etapa. |
| 5 | **Evidencia no defendible.** El SHA-256 lo aporta el cliente y solo se valida el formato; la presigned URL firma solo `host` y `UNSIGNED-PAYLOAD`; no se recalcula el hash; `AuditEvent` es mutable y sin cadena. | **Bloqueante disputas** | No se puede probar autoría, integridad ni conservación (CPC art. 45.1); se pierden reclamos y se expone a responsabilidad por evidencia alterada. | Verificación server-side del hash; condiciones de content-type/tamaño; Object Lock/versionado; audit append-only con hash chain; exportación firmada. |
| 6 | **Términos y consentimiento insuficientes.** Cuatro secciones; sin razón social, cédula, domicilio, fee, moneda, red, retención, retracto, reclamos, aviso de privacidad ni versión/hash descargable. | **Alto — ya exigible** | Infracción al art. 34 de la Ley 7472 y arts. 183–191 del R37899; cláusulas abusivas (art. 42); nulidad y multas CNC; consentimiento de datos no probado. | Reescribir términos y aviso; consentimientos separados; snapshot/hash; comprobante; canal de reclamos. |
| 7 | **Datos personales sin base legal completa.** No hay aviso de privacidad, DPAs/SCCs, retención documentada, portal ARCO ni runbook de brechas; documento de identidad y teléfono viven en `notes` (texto libre). | **Alto** | Ley 8968 arts. 5–7, 9–11, 14, 21, 28–31; reglamento arts. 4–9, 30–32, 34–43; sanciones y reclamos PRODHAB; transferencias internacionales sin instrumento. | Aviso + consentimientos granulares; tabla KYC separada y cifrada; DPAs/SCCs; retención y brecha en 5 días hábiles; DPIA interna. |
| 8 | **Onboarding de host sin habilitación.** No hay campos ni verificación de registro ICT (Ley 9742), DGT, patente municipal, uso de suelo, salud, bomberos o condominio; `Property` no tiene indicador de accesibilidad. | **Alto** | Funcionamiento ilegal del host (Ley 9742 art. 14); responsabilidad solidaria si la plataforma es intermediaria (art. 9.c); sanciones municipales; publicidad engañosa por capacidad. | Gate documental antes de generar link; verificar ICT; declaración jurada; bloquear estancias >30 días sin revisión. |
| 9 | **Etiqueta “exenta de IVA”, facturación y DPI.** `custodyLabel` y los términos afirman una consecuencia fiscal no verificada; `invoiceNotice` ordena factura por “cualquier monto retenido”. | **Alto** | Clasificación errónea del depósito; IVA no facturado sobre comisión (13%); factura indebida por indemnización; omisión de retención del art. 9.c y reporte DPI. | Sustituir por “no sujeto mientras reembolsable”; IVA 13% sobre comisión; clasificar reclamos; evaluar DPI y retención. |
| 10 | **Mediación unilateral y arbitraje preconfeccionado.** `resolveDisputeSplit` ejecuta split y payouts sin consentimiento de las partes; el “mediador” puede ser empleado de la plataforma; una cláusula arbitral en el clickwrap es abusiva. | **Alto** | Nulidad/impugnación; incumplimiento de Ley 7727 arts. 12–14; R37899 art. 104; pérdida de la vía CNC/tribunales. | Renombrar “resolución interna”; decisión motivada y apelación; consentimiento informado o mantener `DISPUTE_OPEN`; arbitraje solo opt-in post-conflicto. |

### 2.3 Qué se puede hacer y qué no

| Decisión | Testnet | Mainnet | Fiat |
|---|---|---|---|
| Operar con usuarios reales y datos reales | Solo con términos, aviso de privacidad, consentimiento y seguridad mínima | Sí, cumpliendo puertas de §9 | Sí, con PSP autorizado |
| Presentarse como “non-custodial” | No, mientras el servidor firme | No, salvo rediseño de firma | Irrelevante para el fiat |
| Cobrar fee en USDC | Simulado; no hay valor real | Sí, con IVA/factura y disclosure | Sí, con PSP y conciliación |
| Recibir fiat en cuenta propia | No | No | Solo PSP/CAR |
| Llamar “mediación” al proceso interno | No | No, salvo mediador independiente y Ley 7727 | No |
| Usar la etiqueta “exenta de IVA” | No | No | No |

---

## 3. Modelo operativo, supuestos y escenarios

### 3.1 Hechos verificados en el repositorio

| Elemento | Hecho | Implicación |
|---|---|---|
| Producto | Depósitos de garantía para hospedaje de corta estancia; hosts generan link/QR; guests aceptan términos, dan nombre/email/teléfono/documento, se autentican con OTP o Google y reciben wallet Stellar embebida. | Es un servicio de escrow de garantía, no un marketplace de hospedaje ni un producto de crédito. |
| Escrow | Trustless Work single-release en Stellar; roles `approver=HOST`, `serviceProvider=GUEST`, `releaseSigner=HOST/Platform`, `disputeResolver=ADMIN_MEDIATOR`, `platformAddress=Platform`, `receiver=GUEST`; `platformFeeBps=100`. | El contrato es no custodial; la configuración de roles y firmas puede convertir a la plataforma en controladora. |
| Firma | `server/wallet/embedded-wallet.ts` firma XDR por `userId`. Privy se autentica con app ID + app secret; el fallback Testnet deriva la llave de un secreto compartido. | Control de facto de la wallet; no es autocustodia pura. |
| Fiat | `server/payments/rail-provider.ts` solo implementa `TestnetMockRailProvider` (SINPE 0%, tarjeta 2.9% + USD 0.30, IDs determinísticos). | No hay rail real, KYC de PSP ni contrato de anchor que analizar. |
| Evidencia | Fotos/PDF a S3/R2 con `sha256Hash` declarado por el cliente; `EvidenceFile` con `storageKey`, `mimeType`, `sizeBytes`. | Hash no verificado; autoría no probada. |
| Datos | PostgreSQL/Prisma; `DepositRequest.notes` guarda `{ guestPhone, documentId }` como JSON. | PII en campo libre, sin cifrado dedicado ni retención. |
| Consentimiento | `ConsentRecord` con `termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`; evento `TERMS_ACCEPTED`. | No hay hash del texto, aviso de privacidad, alcance ni método. |
| Disputas | `resolveDisputeSplit` fija montos, ejecuta `resolveDispute`, paga y notifica; solo exige justificación del mediador. | No hay consentimiento de las partes ni decisión motivada con apelación. |
| Auto-release | Cron cada 15 minutos; libera si `reviewDeadlineAt <= now` y no hay claim `PROPOSED`/`DISPUTED`. | No consulta sanciones, hold ni congelamiento. |
| UI | Español; términos versión `2026-12-cr-v1`; OTP en inglés. | Inconsistencia de idioma y de información. |
| Red | `EscrowNetwork` TESTNET/MAINNET; hoy Testnet. | Testnet no tiene exención legal expresa, pero reduce el riesgo si no hay valor real. |

### 3.2 Supuestos de trabajo

- RentTrust operará mediante una sociedad costarricense o una sucursal de sociedad extranjera registrada en Costa Rica. **No verifiqué** la existencia de una entidad legal concreta en el repositorio.
- Los hosts están en Costa Rica; los guests pueden ser nacionales o extranjeros.
- La plataforma no pretende recibir fiat en cuentas propias; usará anchors/PSP y procesadores de tarjeta.
- El fee es 100 bps y puede recibirse en USDC.
- El escrow es single-release y la plataforma puede iniciar la firma por host y guest.
- La fecha de corte es 2026-12-06; normas posteriores no están cubiertas.

### 3.3 Escenarios de clasificación

| Escenario | Custodia / firma | Fiat | Activo | ¿PSAV? | ¿PSP/CAR? | Riesgo |
|---|---|---|---|---|---|---|
| **S0. Testnet puro** | Plataforma firma Testnet | Simulado | Testnet USDC sin valor | Probablemente no; no hay “valor o fondo” real, pero **no hay exención expresa** | No | Bajo, sin safe harbor |
| **S1. Mainnet, wallet user-controlled, sin firma de plataforma, sin conversión de fee** | Usuario | Tercero | USDC | Discutible; si solo provee software y no ejecuta transferencias, puede no ser PSAV | No, si el fiat va directo al PSP | Medio |
| **S2. Mainnet, plataforma firma por usuarios, fee en USDC** | Plataforma | Tercero | USDC | **Sí, probable**: control + transferencias | No, si no toca fiat | Alto / bloqueante |
| **S3. Mainnet, plataforma firma y convierte fee a CRC/USD** | Plataforma | Tercero/PSP | USDC | **Sí**: intercambio como negocio, además de control | Posible PSP si la conversión pasa por su cuenta | Muy alto |
| **S4. Mainnet, plataforma recibe fiat de guests y compra USDC** | Plataforma | Plataforma | USDC | **Sí** | **Sí**: PSP/CAR | Crítico |
| **S5. Sociedad extranjera sirviendo clientes CR** | Extranjera | Extranjero | USDC | SUGEF afirma territorialidad aunque el domicilio sea extranjero | PSP debe ser nacional | Crítico |
| **S6. Fiduciario/escrow agent costarricense; plataforma solo software** | Fiduciario | Fiduciario/PSP | USDC | Depende de quién controle la transferencia | El fiduciario/PSP lo asume | Medio, estructura compleja |

**Lectura práctica.** S2 ya exige registro PSAV. S3 y S4 combinan control, transferencias y fiat. S1 solo es defendible si la plataforma no puede firmar, no mueve fondos, no recibe fee en cripto y no convierte; aun así, podría ser “transferencia” si construye y transmite la transacción. S6 es una alternativa para counsel, no una conclusión.

### 3.4 Flujos que deben describirse por escrito antes de Mainnet

1. **Onboarding:** quién verifica identidad, quién es el cliente, quién es el beneficiario final, qué país, qué documento y con qué retención.
2. **Funding:** origen del USDC, wallet de origen, titularidad, KYC del anchor, travel rule y sanciones.
3. **Escrow:** quién despliega, quién fondea, quién aprueba, quién libera, quién resuelve, qué pasa si el contrato falla.
4. **Fee:** quién lo paga, en qué moneda, con qué IVA, a qué wallet y cómo se convierte.
5. **Claims:** categoría, evidencia, plazo, decisión, apelación, ejecución y documento fiscal.
6. **Payout:** on/off-ramp, beneficiario, cuenta, tipo de cambio, chargeback y conciliación.
7. **Salida:** qué pasa si Trustless Work, Privy, Circle, el anchor o la plataforma dejan de operar.

---

## 4. Metodología, fuentes, nivel de confianza y limitaciones

### 4.1 Método

Se consolidaron tres investigaciones documentales y se verificó el repositorio a la fecha de corte. Cada afirmación legal se atribuye a una norma y a una fuente del inventario de §12. Cuando el documento base no localizó fuente oficial suficiente, se conserva **NO VERIFICADO**. Cuando los documentos base discrepan, se marca **CONFLICTO** y se resuelve en §7 con la lectura mejor sustentada, sin ocultar el desacuerdo.

Se distingue:

- **Vigente:** publicada y en vigor al 2026-12-06.
- **Publicada, vigencia diferida:** publicada pero aplicable después (Ley 10946: 24-06-2027).
- **Derogado:** sin vigor (capítulo de arbitraje de la Ley 7727, derogado por Ley 10535; DGT-R-013-2020, derogada).
- **Proyecto:** iniciativa no publicada; no genera obligaciones (24.429, 25.826, 24.939, 23.766, 25.910).
- **No aplica:** conclusión preliminar de exclusión.
- **NO VERIFICADO:** no se localizó fuente oficial suficiente o depende de hechos no visibles.

### 4.2 Nivel de confianza

| Nivel | Criterio | Ejemplos |
|---|---|---|
| **Alto** | Texto oficial vigente leído directamente; artículo identificado | Ley 7472, Ley 8968, Ley 7527 art. 7, Ley 9742 arts. 8–9, Código Municipal art. 88, Ley 6826 |
| **Medio** | Texto verificado en espejo fiable o en Gaceta, con URL oficial identificada; o aplicación interpretativa directa | Ley 7786 consolidada, Ley 7558, SUGEF 13-19 |
| **Bajo** | Fuente secundaria, versión no consolidada, o inferencia sobre hechos no verificados | Proyecto 24.429, DPI aplicado a “solo depósito”, registro de huéspedes, validez de prohibiciones de condominio |
| **No concluyente** | Requiere interpretación de counsel o hecho contractual | Calificación PSAV de la configuración Privy; naturaleza del escrow; IVA de indemnización |

### 4.3 Limitaciones

- El dominio `pgrweb.go.cr` (SCIJ) no respondió de forma consistente desde el entorno de investigación. Varias leyes se verificaron en espejo (LANX Legal) y en La Gaceta; eso no convierte al espejo en fuente oficial. Counsel debe cerrar con SCIJ.
- No se revisaron contratos reales con Trustless Work, Privy, Circle, anchors, PSP, procesador de tarjetas, R2/S3, Resend, Vercel, Sentry ni base de datos.
- No se levantó muestra de ordenanzas municipales; las tasas varían por cantón.
- No se obtuvo consulta tributaria vinculante ni pronunciamiento de la DGT sobre un modelo de solo-depósito.
- No se verificó el estado exacto de los expedientes 24.429, 25.826, 24.939, 23.766 y 25.910 en el sistema de la Asamblea.
- No se verificó la versión consolidada 12 de la Ley 7527 ni reformas posteriores al artículo 7.
- No se auditó el despliegue real (WAF, rate limiting, backups, Object Lock, scrubbing de Sentry). El análisis de esas brechas se basa en el código visible y se marca **NO VERIFICADO** cuando depende de infraestructura.

---

## 5. Matriz consolidada de aplicabilidad

**Leyenda de riesgo:** Bloqueante = impide lanzar Mainnet/fiat o genera nulidad/sanción grave; Alto = exige corrección antes de escalar; Medio = corrección documental o de producto; Bajo = monitoreo; Informativo = contexto. **Aplica a:** P = plataforma, H = host, G = guest, PSP = proveedor de pagos/anchor/procesador. **Fuente:** código del inventario §12.

| # | Régimen | Norma / instrumento | Autoridad | Estado | Aplica a | Riesgo | Acción | Fuente |
|---:|---|---|---|---|---|---|---|---|
| 1 | Financiero | Ley 7558, Ley Orgánica del BCCR (arts. 44, 86, 116, 156, 157) | BCCR / Asamblea | Vigente | P, PSP | Alto | No intermediar, no captar, no cambiar divisas sin autorización | F-01 |
| 2 | Financiero | Ley 1644, Ley Orgánica del Sistema Bancario Nacional | SUGEF / BCCR | Vigente | Bancos; no P | Informativo | No es la “Ley General de Entidades Financieras” | F-02 |
| 3 | Financiero | Ley 5044, empresas financieras no bancarias | SUGEF | Vigente | P | Bajo | Verificar si encaja; preliminarmente no | F-03 |
| 4 | Financiero | Ley 7391, intermediación de cooperativas | SUGEF | Vigente | — | No aplica | Descartar | F-04 |
| 5 | Financiero | Ley 7732, mercado de valores (art. 2) | SUGEVAL | Vigente | P | Medio | No tokenizar el depósito ni prometer rendimiento | F-05 |
| 6 | Financiero | Ley 8653 y Ley 8956, seguros | SUGES | Vigente | P, H | Medio | No usar “seguro”, “garantizado”, “cobertura” | F-06, F-07 |
| 7 | Financiero | Código de Comercio, arts. 633 y ss. (fideicomiso) | PGR / notariado | Vigente | P | Medio | No hay transmisión de propiedad; no es fideicomiso | F-08 |
| 8 | AML/CFT | Ley 7786 (reformada por Ley 8204) | SUGEF / UIF-ICD | Vigente | P, PSP | **Bloqueante** | Determinar sujeción; programa AML/CFT | F-09, F-10 |
| 9 | AML/CFT | Ley 8719 y Ley 9449 | Asamblea | Vigente | P | Alto | Congelamiento y reporte; base de 15 bis/ter | F-11, F-12 |
| 10 | PSAV | Ley 10961, art. 15 quater | Asamblea / SUGEF | Vigente desde 19-09-2026 | P | **Bloqueante** | Registro SUGEF, KYC, travel rule, sanciones | F-13 |
| 11 | PSAV | Acuerdo SUGEF 13-19 (v7, 11-11-2026) | CONASSIF / SUGEF | Vigente | P, PSP | **Bloqueante** | Programa completo; umbral USD 1.000/mes; 6 meses | F-14 |
| 12 | PSAV | Acuerdo SUGEF 11-18 (v12, 02-11-2026) | CONASSIF / SUGEF | Vigente | P | Alto | No cubre 15 quater; consultar procedimiento | F-15 |
| 13 | Pagos | Reglamento del Sistema de Pagos (ed. 24, 12-12-2025) | BCCR | Vigente | PSP, P | **Bloqueante** | PSP nacional, CAR, 100% liquidez | F-16 |
| 14 | Pagos | Reglamento del Sistema de Tarjetas de Pago (ed. 6, 18-12-2025) | BCCR | Vigente | PSP, P | Alto | Registro BCCR si opera cadena; PCI DSS | F-17 |
| 15 | Pagos | Ley 9831, comisiones máximas de tarjetas | BCCR | Vigente | PSP | Medio | Revisar adquirencia y comisiones | F-18 |
| 16 | Pagos | Dinero electrónico no bancario | — | **NO VERIFICADO** | P | Medio | No emitir saldos fiat ni créditos internos | §6.1.8, F-19 |
| 17 | Fintech | Proyecto 24.429, Ley Marco Fintech | Asamblea | **Proyecto** | P | Informativo | Monitorear; no asumir licencia ni sandbox | F-20 |
| 18 | Sanciones | OFAC SDN / 31 CFR | OFAC (EE. UU.) | Vigente | P | Alto | Screening; evaluar nexo EE. UU. | F-21 |
| 19 | Sanciones | Lista Consolidada ONU | Consejo de Seguridad | Vigente | P | Alto | Congelamiento 24 h; reporte UIF | F-22 |
| 20 | AML/CFT | FATF Rec. 15 y 16 | FATF | Estándar | P | Alto | Base del régimen PSAV y travel rule | F-23 |
| 21 | AML/CFT | FinCEN FIN-2013-G001 | FinCEN | Guía | P | Medio | Evaluar MSB si hay nexo EE. UU. | F-24 |
| 22 | Stablecoin | Circle USDC Terms (15-10-2026) | Circle | Contractual | P, G, H | Alto | Disclosure de freeze, no seguro, irreversibilidad | F-25 |
| 23 | Custodia | Privy Enterprise ToS / Security Overview | Privy | Contractual | P | Alto | Revisar custodia, server wallets, ley NY, DPA | F-26 |
| 24 | Escrow | Trustless Work docs | Trustless Work | Contractual/técnico | P | Alto | Roles, releaseSigner, SLA, auditoría, ausencia de ToS | F-27 |
| 25 | Tarjetas | PCI DSS | PCI SSC | Estándar | P, PSP | Medio | SAQ A/A-EP; no almacenar PAN | F-28 |
| 26 | Fiat | SEP-24 / SEP-6 | Stellar | Estándar | PSP | Medio | KYC del anchor; asignar responsabilidades | F-29 |
| 27 | Consumo | Ley 7472 (arts. 2, 32, 34, 35, 37, 40, 42, 43, 46, 53, 56, 57, 58, 64 bis) | MEIC / CNC | Vigente | P, H | **Alto** | Información, precio, cláusulas, retracto, reclamos | C-01 |
| 28 | Consumo | Decreto 37899-MEIC (arts. 36, 70–75, 104, 181–191) | MEIC | Vigente | P, H | **Alto** | Comercio electrónico, precio, confirmación, comprobante | C-02 |
| 29 | Consumo | Ley 10360, acceso a la justicia | MEIC / CNC | Vigente | P | Medio | Nulidad de cláusulas, ejecución, salario base | C-03 |
| 30 | Consumo | Ley 10946 (arts. 1–56) | MEIC / CNC | **Publicada; aplicable 24-06-2027** | P | Alto (roadmap) | Dark patterns, resumen, reclamos, intermediarios | C-04 |
| 31 | Contratación | Ley 8454 (arts. 3–10) | MICITT | Vigente | P | Medio | Equivalencia funcional, conservación, firma | C-05 |
| 32 | Contratación | Código Civil (arts. 47–48, 1007–1012) | Poder Judicial | Vigente | P, H, G | Medio | Consentimiento, imagen, perfeccionamiento | C-06 |
| 33 | Prueba | Código Procesal Civil (arts. 41.1.3, 41.2, 45.1) | Poder Judicial | Vigente | P | **Alto** | Autenticidad, integridad, conservación; carga invertida | C-07 |
| 34 | Datos | Ley 8968 (arts. 2–11, 14, 21, 28–31) | PRODHAB | Vigente | P, H | **Alto** | Consentimiento expreso, derechos, seguridad, transferencia | C-08 |
| 35 | Datos | Decreto 37554-JP (arts. 4–11, 30–32, 34–43) | PRODHAB | Vigente | P | **Alto** | Consentimiento, encargados, brechas 5 días hábiles | C-09 |
| 36 | Ciber | Ley 9048, delitos informáticos | Ministerio Público / OIJ | Vigente | P | Medio | Acceso no autorizado, daño, suplantación | C-10 |
| 37 | Ciber | Decreto 45061-MICITT | MICITT | Vigente; solo sector público | P | **No aplica** | Benchmark, no obligación directa | C-11 |
| 38 | Ciber | Proyectos 25.826 y 24.939 | Asamblea | **Proyecto** | P | Futuro | Monitorear cifrado/72 h e infraestructuras críticas | C-19, C-20 |
| 39 | Accesibilidad | Ley 7600 (arts. 2, 50), Ley 9303 (art. 3(b)), Decreto 26831-MP | CONAPDIS | Vigente | P, H | Medio | WCAG 2.2 AA; información accesible | C-12, C-13, C-14 |
| 40 | Imagen | Código Penal (arts. 145–147, 152) | Poder Judicial | Vigente | P | Medio | No publicar acusaciones no probadas ni fotos sin consentimiento | C-29 |
| 41 | Hospedaje | Ley 7527 (arts. 4, 7, 59, 70–71) | MIVAH / tribunales | Vigente | H, G, P | **Alto** | No afirmar exclusión automática; riesgo de recalificación | H-01 |
| 42 | Hospedaje | Ley 9742 (arts. 2, 3, 5, 8–11, 13, 14, 16) | ICT / DGT | Vigente desde 01-06-2020 | H, P | **Alto** | Registro ICT, DGT, factura, avisos, retención | H-02 |
| 43 | Hospedaje | Decreto 43154-H-TUR | ICT / Hacienda | Vigente desde 21-10-2021 | H, P | Alto | Registro y actualización; remisión a DGT | H-03 |
| 44 | Turismo | Ley 6990 y Decreto 44256-MEIC-TUR | ICT | Vigente | H | Bajo/Medio | Declaratoria voluntaria; no es licencia | H-04, H-05 |
| 45 | Salud | Ley 5395, art. 317 | Ministerio de Salud | Vigente | H | **Alto** | Permiso sanitario antes de patente | H-10 |
| 46 | Bomberos | Ley 8228, art. 15; Decreto 37615-MP | Cuerpo de Bomberos | Vigente | H | Medio/Alto | Revisión de prevención de incendios | H-11, H-12 |
| 47 | Condominio | Ley 7933 (arts. 15, 23, 33–34) | Administración / tribunales | Vigente | H, P | Medio | Verificar reglamento y autorización | H-13 |
| 48 | Migración | Ley 8764, arts. 181–182; Decreto 36769-G | DGME / Policía de Migración | Vigente; detalle **NO VERIFICADO** | H | Medio | Registro de huéspedes; no sustituible por la plataforma | H-14, H-15 |
| 49 | Municipal | Código Municipal (arts. 77, 82, 88, 90, 90 bis, 92) | Municipalidades | Vigente | H, P | **Alto** | Patente en art. 88 (no 79); uso de suelo; suspensión | H-06 |
| 50 | Municipal | Ley 9542 y Ley 10594 | Asamblea | Vigente | H | Medio | Renumeración; excepción 30 m² | H-07, H-08 |
| 51 | Municipal | Ley 4240, planificación urbana | Municipalidades / INVU | Vigente | H | Medio | Plan regulador y zonificación | H-09 |
| 52 | IVA | Ley 6826 (arts. 1, 2, 3, 8.5, 8.6, 8.9, 10, 15) | DGT / Hacienda | Vigente | H, P | **Alto** | Hospedaje <1 mes 13%; comisión 13%; tipo de cambio BCCR | H-16 |
| 53 | IVA | Ley 9635, Títulos I y II | DGT / Hacienda | Vigente | H, P | Alto | Marco del IVA y renta | H-17 |
| 54 | IVA | Ley 9416, arts. 2 y 3 | DGT / Hacienda | Vigente | H, P | **Alto** | Hospedaje <1 mes = servicio gravado; factura electrónica | H-18 |
| 55 | Renta | Ley 7092 (arts. 15, 23, 27 ter, 29, 31 ter, 59, 81 bis) | DGT / Hacienda | Vigente | H, P | **Alto** | Capital inmobiliario 15% vs actividad 30%/escala; retenciones | H-19 |
| 56 | Tributario | Código Tributario (arts. 51, 109) | DGT / Hacienda | Vigente | H, P | Medio | Conservación 5 años; prescripción 4 años | H-20 |
| 57 | Facturación | Decreto 44739-H, comprobantes electrónicos | DGT / Hacienda | Vigente | H, P | **Alto** | Factura electrónica por servicios y comisión | H-21 |
| 58 | DPI | MH-DGT-RES-0025-2024 | DGT / Hacienda | Vigente | P | **Alto** | Evaluar operador de plataforma; reporte 30 abril | H-22 |
| 59 | IVA transfronterizo | MH-DGT-RES-0036-2025 | DGT / Hacienda | Vigente | P | Medio | Formularios; DGT-R-013-2020 derogada | H-23 |
| 60 | Tributos | Proyectos 23.766 y 25.910 | Asamblea | **Proyecto** | P, H | Informativo | No citar como derecho vigente | H-24, H-25 |
| 61 | Disputas | Ley 7727 (arts. 2, 5, 9, 12–14, 16–17) | Ministerio de Justicia / DINARAC | Vigente en mediación; arbitraje derogado | P | **Alto** | Mediación real o decisión contractual motivada | C-15 |
| 62 | Arbitraje | Ley 10535 y Ley 8937 (arts. 7–8) | Poder Judicial | Vigente | P | Medio | Acuerdo escrito; opt-in post-conflicto | C-16, C-17 |
| 63 | Extraterritorial | GDPR / UK GDPR / CCPA-CPRA / Roma I / Bruselas I bis | UE / ICO / CPPA | Vigente, condicional | P | Alto | SCCs/TIA, representante, avisos, foro del consumidor | C-21 a C-27 |

**Nota de lectura.** “No aplica” significa exclusión preliminar documentada, no ausencia de riesgo reputacional o contractual. “NO VERIFICADO” significa que falta fuente o hecho, no que la obligación no exista.

---

## 6. Análisis por régimen

### 6.1 Financiero, criptoactivos, pagos, PSAV/VASP, escrow, stablecoins, SINPE, PSP/CAR, seguros, fideicomiso y crédito

**6.1.1 Marco.** La Ley 7786 es la ley de estupefacientes y AML/CFT (30-04-1998), reformada integralmente por la Ley 8204 (26-12-2001); su Título IV es el régimen LC/FT/FPADM [F-09, F-10]. No es la ley orgánica de SUGEF. Ese marco es la Ley 7558 (BCCR), la Ley 1644 (sistema bancario), la Ley 5044 (empresas financieras no bancarias), la Ley 7391 (cooperativas) y la Ley 7732 (mercado de valores) [F-01 a F-05]. No existe una ley vigente titulada “Ley General de Entidades Financieras”; la referencia debe entenderse como ese bloque.

**6.1.2 Intermediación financiera.** El artículo 116 de la Ley 7558 reserva la intermediación a entidades autorizadas y la define como captación de recursos del público, en forma habitual, para destinarlos, por cuenta y riesgo del intermediario, a crédito o inversión en valores [F-01]. El test tiene tres elementos; un escrow de garantía que solo custodia y devuelve no cumple el tercero. **No es intermediación financiera por diseño.** Dos matices: el artículo 156 faculta a SUGEF a velar porque no operen quienes hagan “captación de recursos de terceros” u operaciones cambiarias sin autorización; y el artículo 86 reserva la negociación de divisas al BCCR y entidades autorizadas. Si la plataforma mezcla, usa o invierte fondos, o convierte CRC/USD fuera de un PSP, el riesgo cambia. El artículo 157 sanciona la intermediación no autorizada con **tres a seis años de prisión**; el 156 permite clausura con orden judicial. Es riesgo penal, no solo administrativo.

**6.1.3 PSAV.** La Ley 10961 (09-06-2026, publicada en el Alcance 78 a La Gaceta 113 del 19-06-2026, vigente desde el **19-09-2026**) adicionó el artículo 15 quater a la Ley 7786 [F-13]. No creó licencia general ni prohibió criptoactivos: incorporó a los PSAV al régimen AML/CFT. La UIF lo confirma en UIF-018-2026 [F-32].

El artículo 15 quater define activo virtual como representación digital de valor o fondo, comercializable o transferible, usable para pagos o inversiones, no reconocida como moneda de curso legal ni divisa por el BCCR. Define PSAV como quien, **como negocio**, realiza para sí o para terceros: (i) intercambio entre activos virtuales y monedas de curso legal, o entre activos virtuales; (ii) transferencias de activos virtuales; (iii) custodia, depósito, administración o **control, por cualquier medio**; (iv) participación y provisión de servicios financieros relacionados con emisión, comercialización, oferta o venta.

Cuatro notas: “para sí o para terceros” también atrapa la conversión de fees propios; “como negocio” excluye uso personal, no un piloto; “control por cualquier medio” no exige llave completa, puede bastar firmar o instruir; “transferencias” alcanza a quien ejecuta o transmite por cuenta del usuario.

**Inscripción, no licencia.** El artículo 15 quater exige inscripción ante SUGEF y aclara que “la inscripción ante la Superintendencia no representa una autorización de operación” [F-13]. Solo habilita supervisión AML/CFT; no autoriza captar, prestar, invertir, emitir valores, operar como banco ni ofrecer seguros. **Territorialidad:** la norma alcanza a personas físicas o jurídicas “cualquiera que sea su domicilio legal o lugar de operación”; una sociedad offshore que sirve habitualmente a clientes en Costa Rica no queda fuera.

| Actividad de RentTrust | Supuesto PSAV | Evidencia | Conclusión |
|---|---|---|---|
| Guest fondea el escrow | (ii) transferencias | `fundEscrow`; la plataforma construye y patrocina | Alta probabilidad |
| Escrow libera al guest/host | (ii) y (iii) | `releaseFunds`; firma server-side por host | Alta probabilidad |
| Plataforma controla wallets | (iii) control | Privy server-side; fallback determinístico | **Muy alta** si firma sin el usuario |
| Fee en USDC | (i) solo si convierte; (ii) si mueve | `platformAddress`; 100 bps | Media; alta si convierte habitualmente |
| Mediación y split | (iii) y (ii) | `resolveDispute`; disputeResolver | Alta si mueve fondos |
| Token de depósito | (iv) emisión/venta | No existe hoy | No aplica; se activaría si tokeniza |
| Solo software, usuario firma | Posible exclusión | No existe: el servidor firma | No defendible hoy |

**6.1.4 “Non-custodial” a nivel de contrato, custodial a nivel de firma.** Trustless Work afirma “We don’t hold your money—we hold the logic” [F-27], cierto para el contrato Soroban. Pero su Release Signer puede ser un “platform-controlled signer”. En RentTrust el control es mayor: `ensureUserEmbeddedWallet` crea la wallet; `signUserTransactionXdr` firma cualquier XDR por `userId` sin segunda autenticación; Privy se autentica con app ID + app secret, no con sesión; el fallback Testnet deriva la llave de un secreto del servidor; `approveAndReleaseDeposit` firma por el host; `resolveDisputeSplit` usa el resolver configurado. Privy advierte que sus wallets son self-custodial pero que el cliente puede configurar Server Wallets con el root-of-trust en él y que no garantiza que sean tratadas como self-custodial [F-26].

**Conclusión:** la plataforma no es no custodial en el sentido jurídico relevante. Es no custodial respecto del contrato, controladora respecto de la wallet y la firma. Eso basta para discutir seriamente el artículo 15 quater (iii). Remediación mínima: wallet/passkey bajo control del usuario; `releaseSigner` host, multisig o tercero; `disputeResolver` independiente; fee convertido por PSP/VASP autorizado, no por la plataforma; fallback determinístico prohibido en producción y fail closed.

**6.1.5 SUGEF 13-19.** El Acuerdo SUGEF 13-19, versión 7 del 11-11-2026, aplica a los sujetos de los artículos 15, 15 bis y 15 quater [F-14]. Exige factores de riesgo PSAV, incluidas wallets autoalojadas y mecanismos que dificulten la trazabilidad (art. 5); evaluación previa de nuevos productos y tecnologías (art. 6); KYC de clientes habituales y ocasionales cuando una operación o conjunto iguale o supere **USD 1.000/mes** (art. 7); prohibición de clientes anónimos (art. 9); asociación wallet-identidad (art. 10); registros completos de operaciones (art. 20 bis); travel rule (art. 21 bis); congelamiento inmediato de listas ONU y reporte a la UIF en **24 horas** (art. 43); y un transitorio de **seis meses** para adecuarse.

**CONFLICTO / NO VERIFICADO:** la Ley 10961 entró en vigor el 19-09-2026; la versión 7 del acuerdo está fechada el 11-11-2026. Si el plazo corre desde la ley, vence ~19-03-2027; si corre desde el acuerdo, ~12-05-2027. El PDF no indica La Gaceta. Confirmar con SUGEF.

**6.1.6 SUGEF 11-18.** La versión 12 (02-11-2026) regula la inscripción de los sujetos de los artículos 15 y 15 bis, no del 15 quater [F-15]. Su artículo 4(d) incluye la administración de recursos por fideicomisos u otra forma, pero excluye a los fiduciarios de fideicomisos de garantía, testamentarios, custodia o tenencia. **No se localizó formulario ni procedimiento PSAV** en SUGEF 11-18 ni en el portal de “Sujetos Inscritos”. La ley obliga; la ventanilla no está documentada públicamente. Es bloqueante de implementación y pregunta obligatoria para counsel/SUGEF.

**6.1.7 PSP y CAR.** El Reglamento del Sistema de Pagos (ed. 24, vigencia 12-12-2025) define PSP como “persona jurídica nacional afiliada al SINPE” que realiza pagos, transferencias y remesas a nombre de terceros (art. 7) [F-16]. Debe estar inscrito ante SUGEF por los artículos 15 y 15 bis; no puede servir a sujetos no inscritos; debe mantener en cuentas SINPE del BCCR, a las 18:00 de cada día, el **100%** de los recursos de terceros; y debe advertir que su participación en SINPE no implica autorización de SUGEF, que los recursos de las CAR no son depósitos y que no están cubiertos por garantías de depósitos.

La CAR (art. 445) es la cuenta donde se registran los recursos recibidos de un cliente para ejecutar pagos. **Solo los PSP** pueden emitirla (art. 446). Los dineros son propiedad del cliente; no pueden usarse para gastos, inversiones o créditos; deben registrarse como pasivos en CAR individualizadas, estar 100% disponibles, no pagar intereses, registrarse en el PUC antes de activarse y cerrarse tras 90 días sin actividad (art. 447).

**Aplicación:** si la plataforma recibe fiat en cuenta propia, aunque sea por minutos, administra recursos de terceros y necesita PSP/CAR. Si el anchor recibe directo y entrega USDC a la wallet del guest, el PSP es el anchor. Si el procesador liquida en la cuenta de la plataforma, hay fiat y se necesita PSP/CAR o un merchant of record que desplace titularidad y custodia. El PSP debe ser nacional; un anchor extranjero no puede operar SINPE ni CAR.

**6.1.8 Tarjetas, dinero electrónico y USDC.** El RSTP (ed. 6, vigencia 18-12-2025) define “proveedor de servicio” como quien participa en la cadena (emisor, adquirente, marca, procesador, pasarela) y obliga a los que operan en el mercado nacional a registrarse ante el BCCR (arts. 2 y 39) [F-17]. Un merchant que solo acepta tarjetas vía adquirente no es proveedor de servicio; quien opera pasarela, autorizaciones o chargebacks sí. La Ley 9831 regula comisiones máximas [F-18]. PCI DSS aplica si se almacena, procesa o transmite datos de tarjetahabiente; con checkout hospedado y sin PAN puede calificar para un SAQ simple, a confirmar con el adquirente [F-28].

**Dinero electrónico: NO VERIFICADO.** No se localizó ley o reglamento autónomo que autorice a una plataforma no bancaria a emitir saldos prefundidos. Recomendación: no emitir saldos fiat, vales ni créditos internos.

**USDC:** Circle lo describe como token regulado en EE. UU. como stored value/prepaid access, puede bloquear direcciones y congelar USDC, no hay seguro de depósitos, las transacciones son irreversibles y no garantiza paridad en plataformas de terceros (Terms 15-10-2026) [F-25]. Debe revelarse riesgo de emisor, bloqueo, red, mercado e irreversibilidad. Emitir un token propio activaría el supuesto (iv) y posiblemente el artículo 44 de la Ley 7558.

**6.1.9 Fideicomiso, seguro, valores y crédito.** El artículo 633 del Código de Comercio exige transmisión de propiedad al fiduciario [F-08]; en RentTrust los fondos van a un contrato inteligente, no hay transmisión, no es fideicomiso. La Ley 8653, artículo 2, define seguro como transferencia de riesgo a cambio de prima [F-06]; no hay prima ni colectivo, no es seguro, pero el marketing de “protección” o “garantía de devolución” puede parecerlo. La Ley 7732, artículo 2, define valor como derecho patrimonial transable con el objeto o efecto de obtener recursos del público [F-05]; un depósito reembolsable no es valor, salvo tokenización, rendimiento o mercado secundario. No hay crédito; financiar el depósito o permitir cuotas puede activar el régimen de crédito e intermediación.

**6.1.10 Proyecto 24.429.** La “Ley Marco Fintech” está en trámite según trackers, **NO VERIFICADO** en fuente oficial; no es ley vigente ni crea sandbox [F-20]. Monitorear, no diseñar asumiendo que existirá.

### 6.2 AML/CFT, KYC, PEP, sujetos obligados, reporte y conservación

**Sujeción.** La Ley 7786, artículo 14, sujeta a las entidades reguladas por SUGEF, SUGEVAL, SUPEN y SUGESE; los artículos 15, 15 bis y 15 quater extienden obligaciones a actividades no financieras y PSAV [F-09, F-13]. Si RentTrust es PSAV, es sujeto obligado por el 15 quater. Si no, podría caer en el 15(d) si “administra recursos”; la exclusión de SUGEF 11-18 para fiduciarios de garantía no cubre automáticamente a una plataforma tecnológica (**NO VERIFICADO**).

| Obligación | Base | Aplicación |
|---|---|---|
| Inscripción SUGEF | Ley 7786 art. 15 quater; SUGEF 13-19 art. 2 | Registro PSAV; no licencia |
| Oficial de cumplimiento | Ley 7786; SUGEF 13-19 arts. 24–27 | Funciones, requisitos e incompatibilidades; no rol informal |
| Evaluación de riesgo | SUGEF 13-19 arts. 5–6 | Documento con factores de activos virtuales |
| KYC | SUGEF 13-19 arts. 7–13 | Habituales; ocasionales > USD 1.000/mes; beneficiario final; fuente de fondos |
| PEP | SUGEF 13-19 art. 15 | Debida diligencia reforzada y aprobación de alta administración |
| Sanciones | Ley 7786 art. 33 bis; SUGEF 13-19 arts. 17, 43 | Screening inicial y permanente; congelamiento ONU; reporte 24 h |
| Monitoreo | SUGEF 13-19 arts. 23, 36–37 | Reglas de riesgo, señales de alerta, inusuales |
| STR | Ley 7786 art. 25; SUGEF 13-19 art. 23 | Reporte inmediato y confidencial a la UIF; incluir intentos |
| Registros | SUGEF 13-19 arts. 20 bis, 21 bis | Trazabilidad y travel rule |
| Conservación | Ley 7786 art. 22; SUGEF 13-19 art. 13 | **Cinco años** desde la transacción |
| Efectivo | Ley 7786 arts. 20–21 | Formulario ≥ USD 10.000 |
| Capacitación, auditoría, manual, personal | SUGEF 13-19 arts. 28–35 | Programa anual, auditoría interna/externa, manual, debida diligencia de empleados |

**Sanciones y congelamiento.** El artículo 33 bis de la Ley 7786 obliga a recibir las listas ONU (resoluciones 1267, 1989, 1988, 2253, 1718, 1737 y 1373), congelar de inmediato sin audiencia, comunicar a la UIF en 24 horas y monitorear permanentemente [F-09]. SUGEF 13-19, artículo 43, lo reproduce para activos virtuales [F-14]. **Esto choca con el auto-release**, que libera cada 15 minutos sin lista, hold ni congelamiento. Se necesita `LEGAL_HOLD`/`SANCTIONS_HOLD`, screening pre-release y doble control.

**Sanciones administrativas.** El artículo 81 de la Ley 7786 prevé multa del 5% al 50% del monto por no registrar operaciones ≥ USD 10.000 o múltiples; 2 a 100 salarios base por fallas de identificación, debida diligencia, registros, PEP, nuevas tecnologías, dependencia de terceros, controles, países de riesgo, STR, confidencialidad o programas, o por negarse a inscribirse; y 0,5% a 2% del patrimonio para entidades del artículo 14 en varios supuestos [F-09].

**PEP y beneficiario final.** SUGEF 13-19, artículo 3(f), define beneficiario final como la persona física que posee o controla al cliente o en cuyo nombre se realiza la transacción. El artículo 15 exige identificar PEP y aplicar debida diligencia reforzada con aprobación de la alta administración [F-14]. Si el host es sociedad, hay que identificar al beneficiario final; si paga un tercero, hay que entender quién es el titular real. Hoy no hay campos.

**Travel rule.** El artículo 21 bis exige obtener, registrar, conservar, intercambiar y transmitir datos del originador y beneficiario; para transferencias < USD 1.000, al menos nombre y dirección/cuenta/wallet o número único de referencia; para ≥ USD 1.000, información completa, incluida fecha y lugar de nacimiento para personas físicas y cédula jurídica para personas jurídicas; y procedimientos para wallets autoalojadas [F-14]. El escrow no es una transferencia directa entre VASPs, pero las contrapartes del guest/host pueden requerir datos. Hoy no hay integración.

**Sanciones internacionales.** La lista ONU es vinculante [F-22]. OFAC aplica a “U.S. persons” y a transacciones con nexo estadounidense; si se usan dólares, bancos corresponsales, proveedores estadounidenses o clientes en EE. UU., debe evaluarse [F-21]. FATF Rec. 15/16 es el estándar que implementa la Ley 10961 [F-23]. Que OFAC no sea ley costarricense no significa que no importe: un banco corresponsal puede cerrar cuentas, un PSP puede rechazar la relación y Circle puede congelar USDC.

**Retención y evidencia.** La Ley 7786, artículo 22, exige conservar documentos, comunicaciones electrónicas y medios de prueba por cinco años desde la finalización de la transacción; SUGEF 13-19, artículo 13, remite a ese plazo y exige confidencialidad conforme a la Ley 8968 [F-09, F-14]. En el repo, `DepositRequest` borra en cascada `EvidenceFile`, `ClaimDispute`, `AuditEvent` y `EscrowRecord`, y `AuditEvent` es mutable. Es incompatible con legal hold y retención AML. Remediación: tablas de retención separadas, borrado lógico, `legalHold`, `retentionUntil`, `deletionReason`, hash chain, backups probados y acceso por rol.

### 6.3 Consumo, comercio electrónico, publicidad, cláusulas abusivas y responsabilidad de plataforma

**6.3.1 Ley 7472: obligaciones ya exigibles.** El huésped que paga un depósito es consumidor; el host que usa el escrow también puede serlo respecto de ese servicio (art. 2) [C-01].

- **Derechos (art. 32):** protección contra riesgos, intereses económicos, información veraz y oportuna, protección contra publicidad engañosa y cláusulas abusivas, tutela administrativa y judicial. Son irrenunciables.
- **Comerciante (art. 34):** respetar condiciones; informar en español, clara y verazmente; publicitar conforme al art. 37; garantizar conforme al art. 43; fijar plazos prudenciales de reclamo; extender factura o comprobante. Toda información o publicidad vincula y forma parte del contrato.
- **Publicidad (art. 37):** debe corresponder a la naturaleza, características y finalidad del servicio, sin error u omisión; el incumplimiento obliga a rectificar.
- **Cláusulas abusivas (art. 42):** son nulas, entre otras, las que restrinjan derechos sin claridad (a); limiten o extingan la obligación del predisponente (b); favorezcan desproporcionadamente o importen renuncia (c); exoneren responsabilidad por daños, cumplimiento defectuoso o mora (d); permitan rescindir o modificar unilateralmente (e); obliguen a renunciar a derechos contractuales (f) o procesales (g); sean ilegibles (h) o estén en otro idioma (i). Las ambiguas se interpretan en favor del adherente.
- **Tutela (art. 46):** el consumidor puede acudir a la vía administrativa o judicial; una cláusula de arbitraje obligatorio o foro exclusivo no puede privarlo de ella.
- **CNC (arts. 53(i), 56, 57, 64 bis; Ley 10360):** puede anular cláusulas, ordenar devoluciones y multar; denuncia gratuita; caducidad de seis meses; multas de 1 a 10 veces (leves) y 10 a 40 veces (graves) sobre el salario base de oficinista 1.

**Cláusulas a eliminar o reescribir:** retención “a sola discreción” del host; decisión del mediador “final e inapelable”; “la plataforma no responde por ningún daño”; cambio de términos “en cualquier momento sin aviso”; renuncia a reclamar ante el MEIC; penalidad del 100% por cualquier incumplimiento; términos solo en inglés o ilegibles; condiciones no accesibles antes de aceptar.

**6.3.2 Reglamento 37899-MEIC: comercio electrónico.** El Capítulo IX (arts. 181–191), adicionado por el Decreto 40703 y renumerado por el 44400, exige [C-02]:

| Requisito | Artículo | Contenido |
|---|---|---|
| Identidad del comerciante | 183 | Razón social, cédula, domicilio, teléfono, correo, registro de dominio, licencias |
| Información del servicio | 185 | Clara, precisa, accesible, lenguaje sencillo; funcionalidad, interoperabilidad, limitaciones |
| Información de la transacción | 186 | Términos, reclamos, pago/entrega, fechas, español, retracto, garantía, posventa, terminación |
| Precio total | 187 | Precio, tributos, comisiones, cargos, desglose; si es moneda extranjera, tipo de cambio de referencia de venta del BCCR (art. 36) |
| Opciones preseleccionadas | 188 | Prohibidas; consentimiento expreso y constatable para marketing |
| Confirmación | 189 | Resumen con servicio, plazo, precio, costos y total; posibilidad de corregir; consentimiento inequívoco |
| Perfeccionamiento | 190 | Acceso previo a condiciones claras; aceptación expresa; posibilidad de almacenar/imprimir; contrato en domicilio del consumidor |
| Comprobante | 191 | Íntegro, preciso y duradero |

**Brechas actuales:** la página de términos no tiene razón social, cédula, domicilio, teléfono ni correo; no describe fee, moneda, red, plazos, reclamos, retracto, garantía ni mediación; no muestra precio total ni costos del rail; no hay pantalla de resumen antes del funding; el checkbox no registra hash ni versión del texto; no hay descarga/print; no se envía comprobante de aceptación ni recibo con desglose; el OTP está en inglés; no se informa tipo de cambio BCCR.

**6.3.3 Ley 10946: el marco que viene (24-06-2027).** Publicada en el Alcance 80 a La Gaceta 116 del 24-06-2026; su transitorio único la hace aplicable **12 meses después**, el **24-06-2027**, con reglamento pendiente (**NO VERIFICADO** si se publicó después). No deroga la Ley 7472 ni el R37899: se suma [C-04].

| Materia | Artículos | Obligación |
|---|---|---|
| Principios | 2–3 | Equivalencia funcional, neutralidad, buena fe, accesibilidad, usabilidad, seguridad, interoperabilidad |
| Comunicaciones comerciales | 9 | Identificables; remitente identificable; “publicidad/invitación/oferta” al inicio del correo |
| Protección general | 11 | No inferior a la del comercio no electrónico; información y datos |
| Información | 12, 14, 15 | Identidad, domicilio, contactos, dominio, licencias; claridad; términos, reclamos, pagos, retracto, garantía, posventa, terminación |
| Precio | 16 | Total, impuestos, costos, desglose; suscripciones por período |
| Patrones oscuros | 17, 39 | Prohibidos; no preseleccionar; no dar más protagonismo a una opción; no dificultar la terminación |
| Confirmación y perfeccionamiento | 18–19 | Resumen, corrección de errores, consentimiento inequívoco; acceso previo y posibilidad de almacenar; domicilio del consumidor |
| Comprobante | 20 | Íntegro, preciso y duradero; factura electrónica suficiente |
| Seguridad de pagos | 21 | Sistemas efectivos; informar protección de datos, medios de pago y tecnología |
| Reclamaciones | 24, 43 | Mecanismo gratuito, transparente y eficaz; acceso seis meses; decisión motivada; intervención humana |
| Evaluaciones y recomendaciones | 25, 48 | Mecanismo para evaluaciones positivas y negativas; transparencia de parámetros |
| Publicidad | 26, 47 | Veraz, precio final, revelación de conexión material; identificar anuncio y segmentación; no menores de 13 |
| Menores | 27 | Cuidado especial; contenido para adultos; no incentivar conductas impropias |
| Datos | 28 | Seguridad eficaz; informar medidas; confidencialidad con comerciantes |
| Marketing | 29 | No comunicaciones no solicitadas; opt-out efectivo; no supeditar la transacción |
| Términos | 38 | Justos, no discriminatorios, claros, públicos, accesibles, español; cambios notificados |
| Intermediarios | 30–37 | Safe harbor para mera transmisión, caché y alojamiento; no monitoreo general; órdenes judiciales |
| Notificación y acción | 40–41 | Aviso con pruebas y buena fe; acuse; decisión motivada; apelación |
| Pymes | 42 | Exclusión del capítulo de diligencia de alojamiento para mipymes registradas; **no exime del capítulo de consumo** |
| Productos ilícitos | 45 | Retiro rápido tras orden judicial |
| Diligencia sobre comerciantes | 46 | Identificar al comerciante; suspender si hay dudas razonables |
| Sanciones | 49–56 | CNC; multas referidas al art. 57 de la Ley 7472; prescripción 2/3 años |

**Nota de técnica legislativa:** los artículos 53–54 tienen referencias cruzadas que no coinciden con la numeración de los artículos 39–48. Es un defecto de redacción que counsel debe resolver antes de litigar.

**6.3.4 La plataforma como intermediaria.** Hoy no hay safe harbor general. El artículo 35 de la Ley 7472 hace responder concurrente e independientemente al productor, proveedor y comerciante por el bien o servicio, por información inadecuada o insuficiente, o por su utilización y riesgos; solo se libera quien demuestre que fue ajeno al daño [C-01]. RentTrust no es un marketplace neutral: organiza el depósito, define el flujo, selecciona el escrow, designa al mediador y ejecuta la liberación. Respecto de ese servicio es proveedor. No puede desligarse de la exactitud de su información, de la falla de funding/liberación/mediación, de la pérdida o alteración de evidencia, de la divulgación de datos ni de la denegación arbitraria.

Desde 2027, la Ley 10946 puede calificarla como prestador de servicios de la sociedad de la información (art. 4(w)), servicio de alojamiento (art. 4(u), 4(z)(c)) y comerciante por su fee (art. 4(a)). El safe harbor del artículo 32 exige no tener conocimiento efectivo y actuar con prontitud; el “conocimiento efectivo” se genera cuando la autoridad judicial notifica (art. 4(c)), un estándar más estrecho que el aviso de usuario. Pero las decisiones sobre reclamo, split y liberación son actos propios, no contenido alojado: el safe harbor no cubre la decisión del mediador, la información de la plataforma, su publicidad, el diseño de la interfaz, los datos ni la seguridad de pagos. La estrategia “somos solo intermediarios” no es suficiente.

**6.3.5 Precio, fee y moneda.** La Ley 7472 exige información veraz y oportuna sobre precio y condiciones (arts. 32(c), 34(b)); el reglamento exige precio total con impuestos, cargas y comisiones, desglose y tipo de cambio BCCR si se ofrece en moneda extranjera (arts. 36, 187); la Ley 10946 reitera (art. 16). Brechas: el fee de 100 bps no se muestra; no se indica quién lo paga (`HOST_ABSORBS`, `GUEST_PAYS`, `PLATFORM_ABSORBS`); no se muestran costos on/off-ramp; no hay equivalencia CRC ni tipo de cambio; no se explica que USDC no es curso legal; no se explica el remanente en liberación parcial.

**Tabla de ejemplo recomendada:** depósito 100.00 USDC; fee 1.00 USDC; on-ramp variable; off-ramp variable; total 101.00 USDC + costos del rail. No usar “sin cargos ocultos” si hay costos de terceros.

**6.3.6 Retracto.** La Ley 7472, artículo 40, reconoce el retracto en ventas a domicilio o fuera del establecimiento dentro de **ocho días** desde el perfeccionamiento. El reglamento habla de **ocho días hábiles** (art. 72), limita el retracto de servicios a la parte no prestada (art. 73), obliga a restituir en **ocho días naturales** (art. 75) y extiende el régimen al comercio electrónico con reintegro por el mismo medio de pago [C-01, C-02]. **CONFLICTO:** la ley no califica los días; el reglamento sí. **NO VERIFICADO** cuál prevalece en la práctica de la CNC; la interpretación pro consumidor sugiere el plazo más favorable. En la UE, la Directiva 2011/83/UE excluye el desistimiento de 14 días para alojamiento no residencial con fecha específica (art. 16(l)), lo que reduce el riesgo sobre la estadía pero no resuelve el escrow [C-24].

**6.3.7 Garantías y promesas.** El artículo 43 de la Ley 7472 establece garantía implícita de estándares de calidad y requerimientos de salud, ambiente y seguridad; para bienes duraderos y servicios de reparación/instalación exige indicar alcance, duración, condiciones y responsables. El depósito no es bien duradero; el escrow sí es servicio. “Depósito protegido”, “garantizado”, “100% seguro” o “sin riesgo” pueden leerse como garantía legal o seguro y constituir publicidad engañosa (art. 37) o responsabilidad (art. 35). Usar lenguaje descriptivo y disclosure de riesgos.

### 6.4 Contratación electrónica, firma, evidencia, valor probatorio y auditoría

**Marco.** El Código Civil exige consentimiento y solemnidades (art. 1007); el consentimiento puede ser por palabra, escrito o hechos (art. 1008); el contrato se perfecciona con la aceptación, salvo formalidad legal (art. 1009); fija plazos para partes no reunidas (art. 1012) [C-06]. El Código de Comercio no exige formalidades especiales para contratos mercantiles (art. 411), admite forma escrita en cartas/telegramas/facsímiles (art. 413) y perfecciona con la recepción de la aceptación (art. 444) [F-08]. La Ley 8454 reconoce equivalencia funcional (art. 3), fuerza probatoria (art. 4), validez para contratos y prueba judicial (art. 5), medidas de seguridad para inalterabilidad, acceso y preservación del origen (art. 6), firma digital (art. 8), valor equivalente a la firma manuscrita (art. 9) y presunción de autoría del titular de un certificado vigente (art. 10) [C-05]. El CPC admite documentos y medios científicos (arts. 41.2.4, 41.2.6); los documentos conservados tecnológicamente valen como original **si se garantiza autenticidad, integridad y conservación** (art. 45.1); hay inversión de carga en favor de consumidores en defensa al consumidor, ambiente, fraudes electrónicos o entidades financieras (art. 41.1.3, reforma Ley 10889 de 2026) [C-07].

**Qué prueba el clickwrap.** El contrato puede formarse electrónicamente y probarse; no se requiere firma manuscrita ni escritura para un depósito. Pero la presunción de autoría del artículo 10 está atada a firma digital **certificada**; un checkbox no lo es. La autoría se prueba con OTP, sesión, logs, IP, user agent, hash del texto, testigos o pericial.

El checkbox actual prueba que el navegador envió `acceptedTerms: true` y que se creó `TERMS_ACCEPTED` con versión, fecha, IP y UA. No prueba que el texto aceptado sea el actual, que el usuario leyó, que sea el titular del email, que el consentimiento de datos sea válido, que pudo descargar ni que el resumen incluyera fee, moneda y plazos. Para ser defendible se necesita: identidad verificada; acceso previo a términos y aviso; contenido identificado por versión y hash; manifestación; timestamp del servidor; integridad del registro; capacidad; ausencia de prechecked/dark patterns. Hoy se prueban parcialmente identidad, manifestación y momento.

**Hash SHA-256.** Un hash prueba que un archivo produjo ese valor en un momento; no prueba que sea la foto original, que el uploader sea quien dice, que no se alteró antes, que el hash almacenado corresponda al archivo subido ni que el momento sea el del hecho. `validateEvidenceUploadInput` acepta 64 hex del cliente y solo valida formato; la presigned URL firma solo `host` y `UNSIGNED-PAYLOAD`, sin atar content-type ni tamaño; no se recalcula el hash. Estándar mínimo: URL con content-type y tamaño firmados; recálculo server-side al completar; comparación y rechazo; guardar hash del servidor, `verifiedAt`, `verifiedBy`, `storageVersionId`, `contentLength`, `contentType`; Object Lock/versionado; log de accesos; exportación con certificado. **Sello de tiempo: NO VERIFICADO** que exista presunción legal específica en Costa Rica; RFC 3161 es útil como evidencia técnica, no sustituye autoría.

**Fotos y cadena de custodia.** Pueden contener rostros, menores, interiores, documentos, EXIF con GPS y datos de salud (sensibles, Ley 8968 art. 9.1) [C-08]. Política: solo propiedad, no personas; blur; no documentos; no datos de salud; conservar original y derivado; no re-encodear; metadatos mínimos; no publicar EXIF; registrar uploader, rol, etapa, timestamp, hash, tamaño, MIME y dispositivo; acceso por rol/etapa; retención y anonimización.

**Auditoría.** `AuditEvent` guarda actor, rol, evento, estados, metadata y fecha, pero no tiene hash, cadena, firma/HMAC, IP/UA en todos los eventos, request ID ni correlation ID; no es append-only; `metadata` puede contener PII; no hay exportación certificada. Recomendación: `AuditEventImmutable` o ledger append-only con `prevHash`, `eventHash`, `payloadHash`, `serverSignature`, `requestId`, `ipHash`, `userAgentHash`; prohibir UPDATE/DELETE; replicar a WORM; exportar con verificación.

### 6.5 Protección de datos, privacidad, cookies, marketing, transferencias internacionales, brechas y retención

**Ley 8968.** Se aplica a datos personales en bases automatizadas o manuales, públicas o privadas, y a todo uso posterior; excluye bases internas, personales o domésticas no comercializadas (art. 2). Define dato personal, dato sensible y tratamiento (art. 3). El consentimiento (art. 5) debe ser **expreso**, constar por escrito físico o electrónico, ser informado de modo preciso e inequívoco sobre existencia de la base, fines, destinatarios, carácter obligatorio o facultativo, tratamiento, consecuencias de la negativa, derechos e identidad del responsable; puede revocarse sin efecto retroactivo. Solo se exceptúa por orden judicial, datos de acceso irrestricto de fuentes públicas o entrega por disposición constitucional/legal. Se prohíbe el acopio sin consentimiento o por medios fraudulentos, desleales o ilícitos [C-08].

Calidad y retención (art. 6.1): datos actuales, veraces, exactos y adecuados; eliminación cuando dejen de ser necesarios; no conservar más de **diez años** desde los hechos, salvo disposición especial; si se conservan más, desasociar. Derechos (art. 7): acceso, rectificación, supresión y consentimiento de cesión; respuesta gratuita en **cinco días hábiles**. Datos sensibles (art. 9.1): prohibición de tratar origen racial/étnico, opiniones políticas, convicciones religiosas/filosóficas, salud, vida y orientación sexual, con excepciones tasadas; **el consentimiento ordinario no es excepción general**. Datos de acceso restringido (art. 9.2): fotografía, teléfono privado y dirección exacta requieren consentimiento expreso o fines públicos. Seguridad y confidencialidad (arts. 10–11): medidas técnicas y organizativas; secreto posterior. Transferencia (art. 14): solo con autorización expresa y válida. Registro (art. 21): bases con fines de distribución, difusión o comercialización deben inscribirse ante PRODHAB. Sanciones (arts. 28–31): leves, graves y gravísimas, incluidas tratar datos sensibles, obtener por engaño, revelar confidencial, dar información falsa, tratar sin inscripción o transferir a terceros países sin consentimiento.

**Reglamento 37554-JP.** Consentimiento libre, específico, informado, inequívoco e individualizado; en línea, procedimiento accesible, documento fácil de comprender, gratuito e identificado; **la carga de probar recae en el responsable** (arts. 4–6). Revocación en cualquier momento, mecanismos expeditos y gratuitos, trámite en cinco días hábiles, notificación a quienes recibieron los datos, sin retroactividad (arts. 7–9). Retención máxima de diez años desde la terminación del objeto, salvo norma especial, acuerdo, relación continuada o interés público (art. 11). Encargado: solo según contrato e instrucciones; finalidades instruidas; seguridad; confidencialidad; no transferir/difundir sin instrucción; suprimir al terminar salvo previsión legal (arts. 30–31). Protocolos mínimos: políticas, manuales, capacitación, control interno, procedimientos de derechos, historial de datos, comunicación de condiciones; inscripción ante PRODHAB (art. 32). Seguridad (arts. 34–37): medidas administrativas, físicas y lógicas; factores de sensibilidad, tecnología, consecuencias, número de titulares, vulnerabilidades, valor; inventario, análisis de riesgo, medidas, riesgo residual y plan; actualización ante cambios. Brechas (arts. 38–39): informar al titular y a PRODHAB dentro de **cinco días hábiles** desde que ocurrió o se tuvo conocimiento, con naturaleza, datos comprometidos, acciones y contacto. Transferencia (arts. 40–43): consentimiento inequívoco salvo ley; **no es transferencia** el traslado a encargado, proveedor o intermediario tecnológico, o a empresas del mismo grupo; la transferencia a otro responsable exige contrato con obligaciones equivalentes.

**Diferencia con el GDPR.** En Costa Rica no hay “interés legítimo” como base general ni “ejecución del contrato” listada como excepción al consentimiento; las excepciones son tasadas. El checkbox de términos no debe ser el único fundamento para documento, teléfono, fotos, publicación de reclamos, transferencias o marketing. Se requieren consentimientos separados: términos; aviso y datos; documento; marketing; imagen/testimonio. Cada uno con versión, hash, timestamp, IP, UA y revocación.

**Aviso de privacidad mínimo:** identidad, domicilio y contacto; existencia de la base; finalidades y bases; datos obligatorios vs. facultativos y consecuencias; destinatarios y encargados (R2/S3, Resend, Google, Privy, Trustless Work, Vercel, Sentry, DB); transferencias y mecanismo; retención; ARCO y canal; revocación; seguridad; cookies; menores; PRODHAB; cambios y versiones. Debe estar en español, accesible y disponible **antes** de la recolección. `/legal/terms` no lo contiene.

**Datos del producto.** El mapa de datos comprende: email, nombre, teléfono, documento, IP/UA, wallet, fotos/PDF, reclamo, pagos, OTP, consentimiento, dirección, código de reserva y soporte. Los de mayor riesgo son documento de identidad (cifrado y retención), fotos (sensibles y EXIF), wallet (on-chain irreversible), dirección (seguridad física) y reclamo (difamación si público).

**Cookies y marketing.** Esenciales: `rt_session`, `rt_otp_challenge`, OAuth state; no requieren consentimiento de cookies en sentido GDPR/ePrivacy si son estrictamente necesarias, pero deben explicarse. Analítica/marketing: no se observaron; si se agregan, consentimiento previo para UE/UK y información/consentimiento en CR. Marketing por email: el R37899 art. 188 prohíbe mecanismos automáticos o preseleccionados; la Ley 10946 art. 29 refuerza opt-out. Transaccionales no son marketing, pero deben ser claros, en español y con contacto. CAN-SPAM aplica si se envía marketing a residentes de EE. UU. [C-28].

**ARCO, supresión y blockchain.** Plazo de cinco días hábiles (art. 7); revocación cinco días (art. 8); confirmación de cese tres días (art. 9); gratuito; canal claro y electrónico. Si el dato está en disputa, legal hold con base y plazo informados. La wallet y las transacciones son inmutables y públicas; la supresión solo alcanza datos off-chain controlados por la plataforma. **NO VERIFICADO** cómo resolvería PRODHAB una supresión on-chain. Menores: no hay régimen específico; capacidad/representación del Código Civil; política 18+ y no recolectar sin representante.

**Retención propuesta:** cuenta activa + 24 meses; depósito/escrow y reclamos/evidencia 5 años; documento hasta verificación + 1 año; consentimiento/auditoría 5 años; OTP 10 minutos; logs 12 meses; marketing hasta revocación + 2 años; soporte 2 años. Implementar `retentionUntil`, `deletedAt`, `anonymizedAt`, job de retención, anonimización y legal hold.

**Encargados y transferencias.** R2/S3, Privy, Google, Resend, Vercel, Sentry, Trustless Work y la DB gestionada son encargados probables; los rails son controladores independientes. Todos **NO VERIFICADO** en contrato. El traslado a encargado no es “transferencia” bajo el reglamento art. 40, pero exige contrato, instrucciones, seguridad y confidencialidad. Costa Rica **no está en la lista de adecuación de la UE** al corte; UE→CR requiere SCCs/TIA; UK requiere IDTA/Addendum; EE. UU. requiere verificar certificación DPF de cada proveedor [C-21 a C-27].

**Brechas.** Cinco días hábiles para titular y PRODHAB; no hay 72 horas vigentes (proyecto 25.826). GDPR: 72 horas al supervisor y a titulares si alto riesgo. UK: 72 horas a la ICO. California: sin demora indebida a residentes; al Fiscal General si >500 residentes (§1798.82). Plan: runbook, detección/contención/erradicación/recuperación, evidencia forense, evaluación de riesgo, notificaciones, SLA de proveedores 24 h, post-mortem y seguro.

**DPIA.** No es obligatoria formalmente en CR, pero el reglamento exige análisis de riesgo (arts. 34–37); el GDPR la exige si hay alto riesgo (art. 35). Hacerla por documento de identidad, fotos, datos financieros, wallets, mediación, transferencias a EE. UU. y menores.

### 6.6 Ciberseguridad, accesibilidad e imagen/derechos conexos

**Marco.** Ley 8968 art. 10 y Reglamento arts. 34–37 (deber de seguridad); arts. 30–31 (confidencialidad); arts. 38–39 (brechas); Ley 9048 y Código Penal arts. 230–234 (delitos informáticos); Decreto 45061-MICITT (**solo sector público, no aplica**); Ley 10946 arts. 3(d), 21 y 28 desde 2027; proyectos 25.826 y 24.939 no vigentes [C-08 a C-20].

**Corrección de premisa:** la Ley 10023 (2021) elimina las juntas directivas locales de los bancos del Estado; **no regula ciberseguridad**. Costa Rica no tiene ley general de ciberseguridad vigente al corte. La Estrategia Nacional 2023–2027 y el CSIRT-CR son política/coordinación, no deberes privados. **NO VERIFICADO** en cuanto a obligatoriedad privada.

**Hallazgos técnicos con impacto legal:**

1. **Bypass de autenticación:** `getEvidenceActor` acepta `x-actor-id`, `x-actor-role` y `x-actor-email` sin sesión; `canActorAccessDeposit` deja pasar a cualquier `ADMIN_MEDIATOR`. Con un `depositRequestId` del endpoint público se puede subir evidencia y, con un ID, leerla. Viola Ley 8968 arts. 10–11 y puede ser delito (Ley 9048).
2. **Hash no verificado:** §6.4.
3. **PII pública:** §6.3 y §8.
4. **Slug de 24 bits:** `randomBytes(3)`; sin rate limiting, enumeración factible.
5. **OTP en logs:** `sendOtpEmail` registra email y código en consola si no hay proveedor; takeover de cuentas.
6. **Presigned URL sin condiciones:** no firma content-type/tamaño; malware, XSS, evidencia falsa.
7. **`notes` con documento:** texto libre, sin cifrado dedicado.
8. **POST público sin estado:** cambia nombre, email y notas en cualquier estado, incluido `FUNDED`; redirección de comunicaciones.
9. **Roles de etapa no aplicados:** host sube `ARRIVAL_2H`, guest sube `CHECKOUT_CLAIM`; evidencia fabricada.
10. **Sin rate limiting/WAF visible:** OTP, GET público, upload, login. **NO VERIFICADO** en despliegue.
11. **Sentry sin scrubbing visible:** `captureServerError` envía `context` a Sentry.
12. **Backups/Object Lock no visibles:** **NO VERIFICADO**.

**Controles mínimos:** TLS 1.2+ y cifrado en reposo; cifrado de campo para documento/teléfono con KMS; MFA para admins/mediadores y mínimo privilegio; rotación de secretos y prohibición de fallback en producción; rate limiting/WAF; slugs de 128 bits y expiración; validación MIME/tamaño, AV, content-disposition, dominio separado; verificación server-side de hash, Object Lock y logs de acceso; auditoría append-only y exportación firmada; backups cifrados y restore probado; gestión de vulnerabilidades y pentest; vendor risk con DPAs y SLA de brecha; incident response con runbook, tabletop y seguro; capacitación y background checks.

**Accesibilidad.** La Ley 7600 define accesibilidad incluyendo sistemas y tecnologías de la información (art. 2) y obliga a instituciones públicas y privadas a que la información dirigida al público sea accesible (art. 50) [C-12]. El CONAPDIS fiscaliza a entidades públicas y privadas y sus criterios son vinculantes en su ámbito (Ley 9303 art. 3(b)) [C-14]. El Decreto 26831-MP no fija una norma técnica obligatoria para web privada [C-13]. **Conclusión razonable:** la obligación alcanza a la plataforma; WCAG 2.2 AA es el estándar técnico de referencia; CONAPDIS puede fiscalizar. **NO VERIFICADO** el criterio técnico exacto. La Ley 9742 art. 9(e) obliga a indicar si el hospedaje cumple la Ley 7600; `Property` no tiene campo. La Ley 10946 refuerza accesibilidad desde 2027.

**Acciones:** auditoría WCAG 2.2 AA de páginas públicas, portal, dashboard y emails; HTML semántico, `lang="es"`, jerarquía, labels, `alt`, `aria-describedby`, foco visible, teclado, contraste 4.5:1, texto redimensionable, targets 44×44, sin autoplay; formularios con obligatorios y errores textuales; términos/aviso en HTML accesible y PDF etiquetado; declaración, contacto y ajustes razonables; pruebas con NVDA/VoiceOver/TalkBack; indicador de accesibilidad del hospedaje con “no verificada/parcial/certificada”.

**Publicidad, imagen y reputación.** Ley 7472 art. 37 y Ley 10946 arts. 9, 26–27. Claims de riesgo: “100% protegido”, “sin riesgo”, “garantizado”, “exento de IVA”, “Testnet” presentado como real. El Código Civil arts. 47–48 prohíbe publicar o reproducir la imagen sin consentimiento, salvo excepciones; el afectado puede pedir medida cautelar [C-06]. El Código Penal tipifica injuria (145), difamación (146), calumnia (147) y publicación de ofensas (152) [C-29]. No usar fotos de huéspedes/hosts sin consentimiento escrito y separado; no usar evidencia en redes; testimonios con release; reclamos anonimizados y no probados no públicos. El endpoint no debe devolver `latestClaim.reason`.

### 6.7 Hospedaje/turismo: Ley 7527, Ley 9742, ICT/DGT, DPI, municipal, salud, bomberos y condominio

**Ley 7527.** Regula todo contrato de arrendamiento de inmuebles para vivienda o actividad (art. 4); es de orden público y los derechos del arrendatario son irrenunciables (arts. 2–3) [H-01]. El artículo 7 excluye: (a) hoteles, pensiones, hospederías, internados y establecimientos similares, en cuanto a los usuarios; (b) viviendas y locales con fines turísticos, ubicados en zonas aptas, **según los califique el ICT mediante resolución motivada**, siempre que se alquilen por temporadas, con publicación en La Gaceta.

La exclusión del 7(a) no cubre automáticamente un apartamento privado; depende de cómo se opere. La del 7(b) no es automática: exige resolución del ICT y alquiler por temporadas; las fechas fijas no bastan. Si se recalifica como vivienda: plazo mínimo de **tres años** (art. 70), prórroga tácita por otros tres si no hay aviso con tres meses (art. 71), garantías que responden por alquileres y obligaciones salvo pacto (art. 59), irrenunciabilidad y desalojo según la ley. El riesgo aumenta si la estadía supera 30 días, el huésped usa la unidad como residencia, el precio es mensual, no hay servicios o las partes actúan como arrendador/arrendatario.

**Ley 9742.** Define hospedaje no tradicional como alquiler de viviendas, apartamentos, villas, chalés, bungalós, cuartos o construcciones análogas, homogéneas e independientes, por períodos **no mayores a un año ni inferiores a 24 horas** (art. 3.c); su ámbito comprende prestatarios, usuarios y empresas comercializadoras o intermediarias (art. 2) [H-02]. El prestatario debe inscribirse en el Registro de Prestatarios del ICT (art. 8.a), inscribirse ante la DGT (art. 8.b), emitir factura digital desglosada (art. 8.c) y ofrecer producto adecuado, seguridad, trato no discriminatorio y no cláusulas abusivas (arts. 8.d–g). La comercialización sin inscripción es “funcionamiento ilegal” (art. 14). El servicio debe garantizar limpieza periódica, baño e inodoro, mantenimiento, salubridad e higiene y separación de residuos (art. 13); una unidad sin estos servicios se parece más a vivienda.

**Obligaciones de la plataforma (art. 9):** inscribirse ante la DGT (a); facilitar información al Estado sobre prestatarios (b); **retener y pagar a la DGT cuando el pago del usuario se realice por medio de la plataforma**, con responsabilidad solidaria si la retención aplica y no se paga (c); advertir a los prestatarios sobre el artículo 8 (d); especificar si el hospedaje cumple la Ley 7600 (e). Si RentTrust solo custodia el depósito y no cobra la renta, el 9.c es discutible; si procesa el pago total, es claro. La definición de empresa comercializadora o intermediaria comprende mediación, promoción, facilitación u organización y puede intervenir en el cobro (art. 3.a); alcanza a las domiciliadas o no en Costa Rica. La habitualidad y el ánimo de lucro definen al prestatario (art. 3.d); un alquiler ocasional puede quedar fuera del registro, no de las obligaciones fiscales y municipales.

**Registro y Declaratoria.** El registro obligatorio es el de Prestatarios de Hospedaje No Tradicional del ICT; el Reglamento 43154-H-TUR exige datos, actualización en el mes siguiente a cambios, registro de empresas comercializadoras, publicidad de registros, remisión a la DGT y sujeción tributaria (arts. 4–11) [H-03]. La **Declaratoria Turística** es voluntaria; el Decreto 44256-MEIC-TUR se aplica a quien la solicita o ya la tiene (art. 1), clasifica por categoría y **no sustituye** patente, permiso sanitario, bomberos ni registro de la Ley 9742; quien no reúna requisitos queda bajo responsabilidad municipal y del Ministerio de Salud (art. 6) [H-05]. La Ley 6990 es un régimen de incentivos mediante contrato turístico, no una licencia [H-04]. No se identificó un “Registro Nacional de Turismo” general obligatorio; ese nombre suele confundirse con la Declaratoria.

**DPI.** La Resolución MH-DGT-RES-0025-2024 implementa el estándar OCDE de reporte de operadores de plataformas [H-22]. Servicio relevante: alquiler de inmuebles, servicios personales o transporte (art. 2.E.5). Operador informante: quien facilita servicios relevantes o venta de bienes y es residente, constituido o gestionado en Costa Rica, o no residente que facilita servicios de vendedores residentes o alquiler de inmuebles situados en Costa Rica (art. 2.C.4). Vendedor reportable: residente en Costa Rica o jurisdicción reportable, o quien presta alquiler de inmuebles situados en Costa Rica (art. 2.D.3). Debida diligencia: identificar, verificar y determinar residencia; recopilar dirección de cada listado (art. 4). Reporte: **30 de abril** del año siguiente por SIIF, con contraprestación trimestral, comisiones, número de servicios y días de alquiler (art. 5); el **31 de enero** es el plazo para informar al vendedor. Sanción: 2% de ingresos brutos, mínimo 3 y máximo 100 salarios base (art. 7). Si el operador considera que no está sujeto, debe comunicarlo a la DGT con solicitud firmada y prueba (art. 8). **Aplicabilidad al modelo de solo-depósito: NO VERIFICADO**; si promociona propiedades y participa en la reserva, el encuadre es plausible.

**Municipal.** El Código Municipal exige licencia para toda actividad lucrativa, con pago del impuesto aunque no se ejerza (art. 88); puede denegarse por ilegalidad, incumplimiento de requisitos o uso no permitido por la ubicación (art. 90); debe suspenderse por falta de pago de dos trimestres, incumplimiento o infracción, con multa de tres salarios base por ejercer sin licencia (art. 90 bis) [H-06]. **La patente está en el artículo 88, no en el 79**; tras la Ley 9542, el 79 regula la hipoteca legal por deudas tributarias [H-07]. La Ley 10594 (2024) permite actividades lucrativas en la residencia en espacio no mayor a 30 m² sin uso de suelo, si el municipio las lista taxativamente (art. 88 final) [H-08]; podría aplicar a un cuarto, no a una unidad completa o condominio. Cada cantón fija base, tarifa y periodicidad; **NO VERIFICADO** una tarifa única.

**Uso de suelo, salud, bomberos y condominio.** El artículo 90 permite denegar por ubicación; el Plan Regulador y la zonificación definen usos (Ley 4240 art. 1) [H-09]. La Ley 9742 art. 16 permite operar en zonas residenciales sin alterar negativamente el entorno, pero no exime del plan regulador, condominio, salud, bomberos ni patente; hay tensión con el art. 90 municipal y el alcance no está claro. La Ley 5395 art. 317 prohíbe conceder permiso o patente a hospedajes que no cumplan requisitos sanitarios [H-10]; el permiso sanitario de funcionamiento es el instrumento típico, con trámite y clasificación **NO VERIFICADO** por región. La Ley 8228 art. 15 obliga a revisar prevención de incendios antes de permisos, patentes o planos [H-11]; el Decreto 37615-MP desarrolla NFPA e inspecciones [H-12]. **NO VERIFICADO** si un cuarto en vivienda habitada requiere inspección individual. La Ley 7933 arts. 15, 23 y 33–34 permite al condominio limitar usos y sancionar infracciones; el host debe verificar reglamento y autorización; **NO VERIFICADO** la validez de prohibiciones absolutas [H-13].

**Registro de huéspedes.** La Ley 8764 art. 181 obliga a hoteles “y otros sitios de hospedaje” a llevar registro a disposición de la Policía de Migración; el art. 182 sanciona con 1 a 5 salarios base alojar dolosamente a extranjeros sin permanencia legal con fines lucrativos [H-14]. Datos mínimos: nombre, apellidos, nacionalidad, sexo, documento, habitación, país de procedencia y fechas, según fuente secundaria que cita el art. 204 del Reglamento de Migración [H-15]; **NO VERIFICADO** el artículo y texto exactos del Decreto 36769-G. La plataforma puede facilitar plantilla, no sustituir al host.

**Segmentación y onboarding.**

| Duración | Tratamiento | Acción |
|---|---|---|
| 1–29 días | Hospedaje no tradicional (Ley 9742); IVA 13% (Ley 9416 art. 3) | Onboarding ICT/DGT; factura del host |
| 30–365 días | Zona gris Ley 7527/9742; depende de servicios, precio y permanencia | Revisión legal; marcar/bloquear si parece vivienda |
| >365 días | Fuera de Ley 9742; arrendamiento Ley 7527 | No permitir sin counsel |

**Exigir:** cédula y representación; registro ICT; DGT/RUT; patente municipal; uso de suelo; permiso sanitario; bomberos; reglamento y autorización de condominio; póliza de responsabilidad civil (recomendada, **NO VERIFICADO** si obligatoria); capacidad máxima; declaración de temporalidad; registro de huéspedes; consentimiento de datos; aceptación de términos con indemnidad. **Verificar:** registro público ICT (lo más factible), situación DGT con consentimiento, portal municipal, vigencia y coherencia documental, reglamento de condominio (validez requiere abogado), documentos de salud/bomberos. **No verificable sin inspección:** condiciones sanitarias, instalaciones eléctricas, evacuación, extintores, capacidad estructural. Regla: no generar link de fondeo sin documentos mínimos; permitir “borrador” con advertencia.

### 6.8 Tributación: IVA, renta, factura electrónica, comisión, depósito, retenciones, servicios digitales y municipal

**IVA.** La Ley 6826 (reformada por el Título I de la Ley 9635) grava venta de bienes y prestación de servicios en Costa Rica, de forma habitual, por contribuyentes (arts. 1–2) [H-16, H-17]. Se entienden realizados en Costa Rica los servicios del contribuyente ubicado aquí (art. 1.2.b.i), los servicios cuyo destinatario sea contribuyente ubicado aquí aunque el prestador esté fuera (art. 1.2.b.ii), los relacionados con inmuebles situados aquí (art. 1.2.b.iii) y los digitales o de telecomunicaciones (art. 1.2.c.ii). Tarifa general **13%** (art. 10); base en moneda extranjera al tipo de cambio de venta del BCCR al momento del hecho generador (art. 15). No se identificó tarifa reducida para hospedaje.

| Supuesto | IVA | Factura | Comentario |
|---|---|---|---|
| Hospedaje < 1 mes | 13% | Sí | Ley 9416 art. 3: arrendamiento habitacional <1 mes es servicio afecto |
| Hospedaje ≥ 1 mes, renta ≤ 1,5 salarios base | Exento | No por IVA | Ley 6826 art. 8.9; inmueble exclusivamente para vivienda |
| Hospedaje ≥ 1 mes, renta > 1,5 salarios base | 13% sobre total | Sí | Art. 8.9 |
| Depósito reembolsable en custodia | **No sujeto** | Recibo de custodia | Fuera del hecho generador; no es “exento” |
| Depósito aplicado a renta/servicios/consumos | 13% | Sí | Contraprestación; devengo al aplicarse |
| Depósito aplicado a daños | Probablemente no | Documento de liquidación | Indemnización; **NO VERIFICADO** criterio DGT |
| Comisión de plataforma 100 bps | 13% | Sí | Servicio tecnológico/administrativo; no exención financiera |
| Penalidad por cancelación/no-show | Depende | Depende | Si compensa servicio de reserva, gravada; si cláusula penal, analizar |

**Depósito y etiqueta.** Mientras sea reembolsable y esté en custodia, no hay contraprestación ni hecho generador: es **no sujeto**, no “exento”. La exención del artículo 8 supone una operación gravada que la ley libera. Si se aplica a renta, servicios o consumos, hay IVA 13% y factura del host. Si se aplica a daños, la tesis defendible es indemnización no gravada, pero no hay exclusión expresa y **NO VERIFICADO** el criterio de la DGT. “Garantía en custodia (exenta de IVA)” es técnicamente incorrecta y debe sustituirse por “Depósito de garantía reembolsable — no sujeto a IVA mientras permanezca en custodia”. El aviso de factura por “cualquier monto retenido” es demasiado amplio: debe distinguir DAMAGE/KEYS (liquidación), EXTRA_CONSUMPTION/limpieza/renta (IVA 13% + factura) y OTHER (caso a caso).

**Comisión.** Es contraprestación por servicio de plataforma/escrow/mediación; si se presta o consume en Costa Rica, IVA 13% (Ley 6826 arts. 1, 2, 10). La plataforma debe facturar la comisión, separar el depósito (no facturarlo como ingreso propio), calcular IVA sobre la comisión y convertir USDC a colones al tipo de cambio BCCR (art. 15). Si es extranjera, puede aplicar IVA transfronterizo del artículo 30 y la Resolución MH-DGT-RES-0036-2025 [H-23]; **NO VERIFICADO** el encuadre “escrow como servicio digital” vs. “servicio financiero”. Las exenciones de los artículos 8.5 (entidades financieras fiscalizadas por SUGEF) y 8.6 (avales y garantías bancarias) no aplican al modelo actual; la tesis conservadora es servicio tecnológico gravado.

**Factura electrónica.** La Ley 9416 art. 2 obliga a medios electrónicos para registrar transacciones y emitir comprobantes; el Decreto 44739-H obliga a comprobantes electrónicos a los contribuyentes de IVA y renta (art. 3); la Ley 9742 art. 8.c obliga al prestatario a factura digital desglosada [H-18, H-21, H-02]. El host factura hospedaje y consumos; la plataforma factura su comisión; para daños sin hecho generador se usa documento de liquidación.

**Renta.** La Ley 7092 grava rentas de fuente costarricense [H-19]. Para el host, el artículo 27 ter incluye arrendamiento, subarrendamiento y cesión de uso o goce de inmuebles; la renta imponible es renta bruta menos gastos deducibles; puede aplicarse reducción del 15% del ingreso bruto sin prueba (art. 29); tarifa 15% (art. 31 ter). Si organiza factores, presta servicios y tiene habitualidad, puede tributar como actividad lucrativa del Título I: 30% para personas jurídicas o escala progresiva para físicas (art. 15). La frontera es discutible; **NO VERIFICADO** el criterio para un host con servicios. Para la plataforma, la comisión es ingreso de fuente costarricense si se presta/consume aquí; la sociedad tributa sobre renta neta (30% o MIPYME); los depósitos en custodia son pasivos, no ingresos; los montos retenidos que queden en su poder podrían ser ingreso o pasivo según el título.

**Retenciones y transfronterizo.** El artículo 23(e)(iii) prevé retención de 20% (sin representante permanente) o 3% (con representante) para servicios del artículo 11 (transporte, comunicaciones, reaseguros, películas, noticias y similares); **no es retención general para todo servicio tecnológico**. Honorarios, comisiones y servicios personales sin relación de dependencia: 25% (art. 59(c)). Intereses, comisiones y gastos financieros: 15% (art. 59(h)). Remesas al exterior: artículo 23(d) remite al 59. La calificación del servicio es clave. IVA transfronterizo: artículo 30 de la Ley del IVA y Resolución MH-DGT-RES-0036-2025; la DGT-R-013-2020 está derogada. Ley 9742 art. 9.c: si la plataforma procesa el pago del usuario, retiene y paga los impuestos de la actividad, con responsabilidad solidaria si no lo hace; si solo procesa el depósito, es discutible.

**Precios de transferencia.** El artículo 81 bis de la Ley 7092 obliga a determinar ingresos, costos y deducciones conforme a libre competencia en operaciones con partes vinculadas, residentes o no; aplica si hay vinculación y la valoración produce menor tributación o diferimiento. Si se contratan servicios con una entidad vinculada extranjera (tecnología, marca, soporte), documentar el precio.

**Testnet/Mainnet.** Testnet no genera renta ni IVA por tokens sin valor; si se cobra dinero real por servicios en Testnet, ese ingreso es gravable; si se convierten tokens de prueba a dinero, el ingreso se realiza al convertir. Mainnet: USDC tiene valor, comisiones y retenidos pueden ser renta; depósitos en custodia son pasivos hasta aplicarse o liberarse; IVA y renta en colones al tipo de cambio BCCR; el on/off-ramp lo hacen anchors/PSP con sus propias obligaciones; si la plataforma procesa el pago del hospedaje, pueden activarse el art. 9.c y el DPI. La etiqueta “Mainnet” no crea la obligación; la operación real sí.

**Conservación.** Facturas, comprobantes y registros: cinco años (Código Tributario art. 109); libros, correspondencia, facturas y comprobantes: cinco años desde la fecha o cierre, y hasta que termine el juicio si están ofrecidos como prueba (Código de Comercio art. 234.d); prescripción tributaria: cuatro años (Código Tributario art. 51); municipal: cinco años (Código Municipal art. 82); datos personales: máximo diez años salvo norma especial (Ley 8968 art. 6). Contabilidad: depósito como pasivo/escrow, comisión como ingreso con IVA, retenciones según naturaleza, pagos on-chain conciliados con tx hash, contrato, moneda y tipo de cambio; facturas en XML y representación gráfica; reportes DPI con debida diligencia.

### 6.9 Resolución de disputas: mediación/arbitraje, Ley 7727, consentimiento e imparcialidad

**Ley 7727.** Reconoce mediación/conciliación para diferencias patrimoniales disponibles (art. 2), elección del mediador de mutuo acuerdo (art. 5), eficacia de cosa juzgada material de los acuerdos (art. 9), requisitos formales del acuerdo —nombres, objeto, mediador, relación de acuerdos, proceso pendiente, advertencia de derechos y de consultar abogado, firmas y notificaciones— (art. 12), deberes de imparcialidad, excusa por conflicto, información del procedimiento y confidencialidad (art. 13), secreto profesional (art. 14), inhabilidad posterior (art. 16) y responsabilidad por daños por violación grave o dolo (art. 17) [C-15]. El capítulo de arbitraje fue derogado por la Ley 10535 art. 7 (vigente 02-04-2025); el arbitraje se rige por la Ley 8937, que exige acuerdo escrito, admite comunicación electrónica accesible y remite a arbitraje si se solicita y no hay nulidad (arts. 7–8) [C-16, C-17].

**Arbitraje de consumo.** La Ley 7472 art. 58 permite someter el diferendo a arbitraje “en cualquier momento y de común acuerdo”, cubriendo gastos y eligiendo de la lista-registro de la CNC. El R37899 art. 104 dispone que “la imposición obligatoria del arbitraje, por parte del adherente en los contratos de adhesión se tendrá por no puesta por considerarse una cláusula abusiva de conformidad con el artículo 42 de la Ley N° 7472” [C-01, C-02]. Una cláusula arbitral en el clickwrap, sin negociación y como condición para usar el servicio, es de alto riesgo de nulidad. Si se quiere arbitraje: opt-in **después** del conflicto, consentimiento separado, explicación de costos/sede/idioma/árbitros/plazo/derechos, posibilidad de acudir a CNC/tribunales, no condicionar la liberación del depósito, y revisar si es administrado o ad hoc.

**Mediación interna.** `resolveDisputeSplit` permite al `ADMIN_MEDIATOR` fijar montos, ejecutar `resolveDispute`, pagar y notificar, con solo justificación. No hay constancia de aceptación de ambas partes, elección mutua, explicación de efectos ni posibilidad de consultar abogado. Si se llama “mediación”, incumple los deberes del artículo 13 y el acuerdo no cumple el artículo 12; no tiene cosa juzgada. Si se llama “arbitraje”, no hay acuerdo y la imposición es abusiva. Si se llama “decisión de la plataforma”, puede ser válida como decisión contractual si los términos la prevén claramente y respetan el debido proceso, pero no es mediación ni arbitraje; el consumidor conserva CNC/tribunales. La imparcialidad aparente se compromete si el mediador es empleado/contratista y depende del mismo equipo que opera el escrow.

**Recomendación:** renombrar “resolución interna de disputas” o “revisión de reclamo”; separar al mediador de las funciones comerciales; documentar conflicto de interés y excusa; exigir consentimiento informado de ambas partes para el split o mantener `DISPUTE_OPEN`; registrar aceptación/rechazo con timestamp, hash y texto; emitir decisión motivada con hechos, evidencia, reglas y apelación; no ejecutar liberación on-chain sin consentimiento o cláusula válida; preservar CNC/tribunales; si se usa `disputeResolver`, documentar que actúa como decisor contractual, no árbitro.

**Jurisdicción.** La Ley 10946 art. 19 tiene por celebrados los contratos de consumo en el domicilio del consumidor; el no residente que celebra en Costa Rica puede elegir Costa Rica y derecho costarricense. En la UE, Bruselas I bis arts. 17–19 permite demandar en el domicilio del consumidor y Roma I art. 6 impide privarlo de las normas imperativas de su residencia; una cláusula de foro Costa Rica no es oponible automáticamente. En EE. UU. depende del estado y del derecho aplicable; **NO VERIFICADO** caso por caso. La CNC puede conocer infracciones aunque exista arbitraje, salvo aspectos patrimoniales.

**Mecanismos.** CNC: denuncia gratuita, sin formalidades, caducidad seis meses, puede resolver, devolver, anular cláusulas y multar; resoluciones ejecutables (Ley 7472 arts. 53, 56, 57, 64 bis; Ley 10360). PRODHAB: reclamo por datos, puede ordenar supresión/rectificación y sancionar (Ley 8968 arts. 13, 24–28). CONAPDIS: fiscalización de accesibilidad (Ley 9303 art. 3(b)). ICT: registro y obligaciones de plataforma (Ley 9742 arts. 8–10).

### 6.10 Extraterritorialidad: GDPR/UK GDPR, CCPA/CPRA, FATF/OFAC/ONU, stablecoins y límites

**GDPR.** Aplica cuando la plataforma ofrece bienes o servicios a personas en la UE o monitorea su comportamiento (art. 3(2)); la mera accesibilidad no basta, hay que valorar idioma, moneda, marketing, atención, términos y orientación al mercado [C-21]. Si recibe huéspedes UE, es probable que aplique aunque no tenga establecimiento. Obligaciones: bases del art. 6; información del 13; derechos 15–22; encargado 28; registro 30; seguridad 32; brechas 33–34 (72 h); DPIA 35; representante 27; transferencias del Capítulo V; principios del 5. **UK GDPR:** régimen separado, ICO, representante, IDTA/Addendum [C-22].

**CCPA/CPRA.** Aplica a negocios con ánimo de lucro que hacen negocios en California, recogen datos de residentes y cumplen al menos uno: ingresos brutos anuales > **USD 26.625.000**; compran, venden o comparten datos de **100.000 o más** consumidores/hogares de California al año; o derivan **50% o más** de ingresos de vender/compartir datos de residentes [C-23]. Un piloto pequeño probablemente no alcanza los umbrales, pero el marketing dirigido o el escalamiento pueden activarlo. Obligaciones: aviso en recolección y política; derechos de conocer, eliminar, corregir, opt-out, limitar datos sensibles, no discriminación; contratos de service provider; retención; evaluaciones y auditorías; acción privada por brecha (§1798.150) con daños de **USD 107 a 799** por consumidor o daños reales; notificación al Fiscal General si >500 residentes (§1798.82).

**Consumidores UE.** La Directiva 2011/83/UE excluye el desistimiento de 14 días para alojamiento no residencial con fecha/período específico (art. 16(l)); la estadía de corta estancia encaja, el escrow accesorio es discutible [C-24]. Foro: Bruselas I bis arts. 17–19; Roma I art. 6; el consumidor conserva las normas imperativas de su residencia [C-25, C-26].

**Transferencias.** Costa Rica no está en la lista de adecuación de la UE al corte. La Comisión lista Andorra, Argentina, Brasil, Canadá (comercial), Faroe, Guernsey, Israel, Isle of Man, Japón, Jersey, Nueva Zelanda, Corea, Suiza, Reino Unido, EE. UU. (DPF), Uruguay y la OEP; Costa Rica no aparece. UE→CR requiere SCCs/TIA u otra base del Capítulo V; UK requiere IDTA/Addendum; EE. UU. requiere verificar certificación DPF de cada proveedor [C-27]. La opinión EDPS 37/2026 confirma que no hay decisión de adecuación.

**Sanciones y stablecoins.** ONU/OFAC/FATF son vinculantes o estándar según el caso; el incumplimiento puede ser penal, administrativo o contractual. La plataforma no puede externalizar el screening al anchor: la responsabilidad AML es indelegable si es sujeto obligado (SUGEF 13-19 art. 39). Circle puede bloquear direcciones y congelar USDC; no hay seguro de depósitos; las transacciones son irreversibles. Una norma extranjera no se aplica automáticamente en Costa Rica, pero puede afectar bancos, PSP, proveedores y usuarios; la estrategia debe ser contractual y operativa, no solo legal.


## 7. Conflictos y reconciliación

Esta sección no oculta desacuerdos. Cada fila identifica lo que dice cada documento base, la lectura mejor sustentada y el estado.

| # | Punto | Lo que dicen los documentos | Lectura mejor sustentada | Estado |
|---:|---|---|---|---|
| 1 | **Ley 7527 y fechas fijas** | La checklist (`legal-compliance-cr.md`) sugiere que una estadía con check-in/check-out fijos queda excluida. El memo 02 dice que la exclusión del art. 7(b) exige calificación del ICT y alquiler por temporadas; el memo 03 añade que el 7(a) exige “establecimiento similar”. | **No hay exclusión automática.** La Ley 9742 es el régimen específico para estancias de 24 h a 1 año. La exclusión del 7(b) requiere resolución motivada del ICT publicada en La Gaceta; la del 7(a) depende de cómo se opere el establecimiento. | **CONFLICTO resuelto** a favor de 02/03. La cláusula de los términos debe reescribirse. |
| 2 | **“Non-custodial”** | README, `docs/payment-rails.md` y los términos describen el escrow como no custodial. El memo 01 concluye que el contrato es no custodial pero la wallet/firma es controlada por la plataforma. | **“Non-custodial” describe el contrato, no la wallet ni la firma.** Con el código actual, la plataforma es controladora de facto y el discurso público es engañoso. | **CONFLICTO resuelto** a favor de 01. No usar la etiqueta hasta rediseñar la firma. |
| 3 | **Ley 7786** | La checklist la titula “SUGEF & Financial Regulation (Ley N.º 7786)”. El memo 01 dice que 7786 es la ley de estupefacientes/AML/CFT, no la ley orgánica de SUGEF. | **7786 es AML/CFT** (Título IV), reformada por 8204 y, desde 2026, por 10961. El marco SUGEF/BCCR es 7558/1644/5044/7732. | **CONFLICTO resuelto** a favor de 01. Corregir el título y el alcance. |
| 4 | **Ley 10946: vigencia** | El memo 02 la trata como “el cambio normativo más importante del período” y diseña un roadmap; el memo 03 no la menciona. La checklist no la cita. | **Publicada el 24-06-2026, aplicable el 24-06-2027.** No es ley vigente al corte. Diseñar para ella, pero no citarla como obligación actual. | **CONFLICTO temporal resuelto.** Marco vigente: Ley 7472 + R37899. |
| 5 | **“Garantía exenta de IVA”** | Los términos y `lib/legal-cr.ts` afirman “exenta de IVA”. El memo 01 la marca NO VERIFICADO; el memo 02 pide neutralizarla; el memo 03 dice que es técnicamente incorrecta y que lo correcto es “no sujeta/fuera del hecho generador”. | **No es “exenta”.** Mientras sea depósito reembolsable, está fuera del hecho generador. Si se aplica a renta/servicios/consumos, hay IVA 13%. Si se aplica a daños, la calificación es discutible y **NO VERIFICADO**. | **CONFLICTO resuelto** a favor de 03, con la cautela de 01/02. |
| 6 | **Rol de intermediario Ley 9742** | El memo 02 solo menciona el art. 9(e) (accesibilidad). El memo 03 sostiene que la plataforma puede ser “empresa comercializadora o intermediaria” y que el art. 9.c (retención/solidaridad) y el DPI son riesgos reales. El memo 01 no lo trata. | **Encuadre plausible, no concluido.** Si la plataforma promociona propiedades y participa en el flujo de pago, el art. 9 aplica; si solo custodia el depósito, es discutible. La posición debe documentarse y, si se quiere certeza, consultarse con la DGT. | **CONFLICTO abierto.** **NO VERIFICADO.** |
| 7 | **Plazo de seis meses SUGEF 13-19** | El memo 01 dice que, si la reforma entró en vigor el 11-11-2026, el plazo vencería el 12-05-2027. La Ley 10961 entró en vigor el 19-09-2026. | **Hay dos fechas posibles:** 19-03-2027 (desde la ley) o 12-05-2027 (desde la versión 7 del acuerdo). El PDF no indica La Gaceta. | **CONFLICTO / NO VERIFICADO.** Confirmar con SUGEF. |
| 8 | **Arbitraje** | El memo 02 concluye que la cláusula preconfeccionada es abusiva (R37899 art. 104) y recomienda opt-in post-conflicto. El memo 03 solo dice que “debe evaluarse con abogado”. | **La cláusula obligatoria en el clickwrap es de alto riesgo de nulidad.** La vía recomendable es arbitraje opt-in después del conflicto, o mediación voluntaria sin renuncia a CNC/tribunales. | **CONFLICTO resuelto** a favor de 02. |
| 9 | **Ley 10023 / ciberseguridad** | Alguna premisa de checklist la asocia a ciberseguridad. El memo 02 demuestra que es la ley de juntas directivas locales de bancos del Estado. | **No es ciberseguridad.** El marco es Ley 8968 (seguridad/brechas), Ley 9048 (delitos) y, desde 2027, Ley 10946. Decreto 45061 solo sector público. | **CONFLICTO resuelto** a favor de 02. |
| 10 | **Retención: 5 vs. 10 años** | El memo 01 exige 5 años AML; el memo 03 exige 5 años fiscales/mercantiles; el memo 02 fija 10 años como límite de datos. | **No son contradictorios:** 5 años es mínimo de conservación AML/fiscal; 10 años es máximo de datos personales salvo norma especial. El legal hold y la norma especial prevalecen. | **CONFLICTO aparente, reconciliado.** Documentar matriz de retención. |
| 11 | **Testnet** | El memo 01 dice que Testnet “probablemente no” es PSAV pero no hay exención; el memo 03 dice que no genera obligación tributaria. | **Ambos son correctos en su plano:** no hay valor real, pero no hay safe harbor legal ni exención expresa. Las obligaciones de consumo/datos siguen. | **CONFLICTO aparente, reconciliado.** Etiquetar Testnet y no comprar USDC con dinero real. |
| 12 | **“Registro Nacional de Turismo”** | La checklist pide “ICT / Costa Rica lodging registration”. El memo 03 aclara que el registro obligatorio es el de Prestatarios de Hospedaje No Tradicional; la Declaratoria es voluntaria. | **Usar el nombre correcto.** No confundir Declaratoria Turística con registro obligatorio. | **CONFLICTO resuelto** a favor de 03. |
| 13 | **Referencia al artículo 79 del Código Municipal** | La checklist no cita artículo, pero la práctica común cita el 79. El memo 03 demuestra que la patente está en el 88 tras la Ley 9542. | **Artículo 88.** El 79 regula la hipoteca legal por deudas tributarias. | **CONFLICTO resuelto** a favor de 03. |

**Conflictos que quedan abiertos para counsel:** (i) calificación PSAV de la configuración exacta de Privy/fallback; (ii) aplicabilidad del artículo 15(d) además del 15 quater; (iii) rol de intermediario Ley 9742 y DPI para un modelo de solo-depósito; (iv) IVA de la indemnización por daños; (v) validez de prohibiciones absolutas de alquiler de corta estancia en condominios; (vi) plazo exacto de adecuación SUGEF 13-19; (vii) oponibilidad de cláusulas de foro a consumidores UE/EE. UU.

---

## 8. Brechas específicas del repositorio y acciones requeridas

### 8.1 Tabla maestra

| ID | Archivo / feature | Hallazgo | Norma / riesgo | Acción requerida | Prioridad |
|---|---|---|---|---|---|
| R-01 | `frontend/server/wallet/embedded-wallet.ts` | `signUserTransactionXdr` firma por `userId` sin segunda autenticación; Privy usa app secret; fallback determinístico deriva de `EMBEDDED_WALLET_DEV_SECRET` o `SESSION_SECRET`; `getEmbeddedWalletProvider` cae al determinístico si Privy no está configurado. | Ley 10961 art. 15 quater (ii)/(iii); Privy ToS; responsabilidad civil | Wallet user-controlled/passkey; eliminar firma server-side; fail closed; separar releaseSigner/disputeResolver; documentar modelo de custodia | **P0** |
| R-02 | `frontend/app/api/public/deposits/[slug]/route.ts` GET | Devuelve `guestName`, `guestEmail`, `reservationCode`, `latestClaim.reason`, `property.address`, `escrowRecord`, `evidenceFiles` (filename, notes) a cualquiera con el slug. | Ley 8968 arts. 5–7, 9.3; CP arts. 146, 152; seguridad física | Redactar: estado, monto, fechas, categoría; auth/OTP para detalle; no motivo público; no dirección exacta | **P0** |
| R-03 | `frontend/server/deposits/create.ts:42` | `generatePublicSlug` usa `randomBytes(3)` = 24 bits. | Ley 8968 art. 10; enumeración | Slug ≥128 bits; expiración; rate limiting; no reutilizar | **P0** |
| R-04 | `frontend/server/storage/presigned-s3.ts` `getEvidenceActor` | Acepta `x-actor-id`, `x-actor-role`, `x-actor-email` si no hay sesión. | Ley 8968 arts. 10–11; Ley 9048 | Eliminar fallback; solo sesión/Token firmado; rol desde servidor | **P0** |
| R-05 | `frontend/server/storage/presigned-s3.ts` `canActorAccessDeposit` | Cualquier `ADMIN_MEDIATOR` accede a cualquier depósito; no hay alcance por caso ni doble control. | Ley 8968 art. 10; segregación de funciones | Autorización por caso; MFA; doble control; logs de acceso | **P1** |
| R-06 | `frontend/server/storage/presigned-s3.ts` hash | `sha256Hash` del cliente; solo regex; no se recalcula; URL firma solo `host` y `UNSIGNED-PAYLOAD`. | CPC art. 45.1; Ley 8454 art. 6 | Verificación server-side; content-type/tamaño firmados; Object Lock; metadata | **P0** |
| R-07 | `frontend/prisma/schema.prisma` `AuditEvent` | Mutable; sin hash chain; sin IP/UA/requestId; `metadata` libre; cascade desde `DepositRequest`. | CPC art. 45.1; Ley 7786 art. 22 | Append-only; `prevHash`/`eventHash`; firma; WORM; export | **P0** |
| R-08 | `frontend/prisma/schema.prisma` cascades | `EscrowRecord`, `EvidenceFile`, `ClaimDispute`, `AuditEvent` con `onDelete: Cascade` desde `DepositRequest`. | Ley 7786 art. 22; legal hold | Borrado lógico; `legalHold`, `retentionUntil`; prohibir delete físico | **P0** |
| R-09 | `frontend/lib/legal-cr.ts` `ConsentRecord` | Solo `termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`; IP del primer `x-forwarded-for`; sin hash, aviso, alcance ni método. | Ley 8968 art. 5; R37554 arts. 4–6; L8454 art. 6 | `termsHash`, `privacyVersion`, `privacyHash`, `consentScope`, `serverTimestamp`, `ipSource`, `userId`, `sessionId`, `otpVerifiedAt`, `method` | **P0** |
| R-10 | `frontend/app/legal/terms/page.tsx` | Cuatro secciones; sin identidad, fee, moneda, red, retención, retracto, reclamos, aviso de privacidad, ARCO, descarga, versión/hash; afirma exclusión Ley 7527 y “exenta de IVA”. | L7472 arts. 32, 34, 37, 42; R37899 arts. 183–191; L8968 art. 5 | Reescribir; agregar aviso; versionar; descarga/print; comprobante | **P0** |
| R-11 | `frontend/app/api/public/deposits/[slug]/route.ts` POST | Actualiza `guestName`, `guestEmail`, `notes` en cualquier estado, incluido `FUNDED`; no valida versión/hash; crea `TERMS_ACCEPTED` sin hash. | Integridad; L8968; L7472 art. 189 | Restringir a `PENDING_FUND`; validar versión/hash; no cambiar email post-OTP; auditar | **P1** |
| R-12 | `frontend/prisma/schema.prisma` `DepositRequest.notes` | Guarda `{ guestPhone, documentId }` como JSON en texto libre, sin cifrado dedicado. | L8968 arts. 9.2, 10; minimización | Tabla KYC separada; cifrado de campo; acceso restringido; retención | **P0** |
| R-13 | `frontend/server/auth/otp.ts` | `sendOtpEmail` loggea email y código en consola si no hay proveedor; asunto y cuerpo en inglés. | L8968 art. 10; seguridad; idioma | No loggear en producción; email en español; rate limit; alertas | **P1** |
| R-14 | `frontend/server/deposits/mediation.ts` | Split y payouts ejecutados por `ADMIN_MEDIATOR` sin consentimiento de partes; solo justificación; sin apelación. | L7727 arts. 12–14; L7472 art. 42(g); R37899 art. 104 | Renombrar; consentimiento; decisión motivada; apelación; o mantener `DISPUTE_OPEN` | **P1** |
| R-15 | `frontend/server/cron/auto-release.ts` | Libera por plazo sin screening de sanciones, hold ni congelamiento; solo excluye claims `PROPOSED`/`DISPUTED`. | Ley 7786 art. 33 bis; SUGEF 13-19 art. 43 | Estado `LEGAL_HOLD`/`SANCTIONS_HOLD`; screening pre-release; pausa; doble control | **P0** |
| R-16 | `frontend/server/payments/rail-provider.ts` | Solo `TestnetMockRailProvider`; no hay PSP/anchor real; `paymentMethod` SINPE/CARD; sin KYC ni travel rule. | BCCR RSP arts. 7, 445–447; Ley 7786 | Integrar PSP autorizado; contrato; KYC/AML; conciliación; disclosure de FX | **P0 (fiat)** |
| R-17 | `frontend/server/notifications/` | Plantillas sin footer de privacidad/contacto; OTP en inglés; Resend sin DPA visible. | L8968; L7472 art. 34 | Footer; idioma; DPA; retención; opt-in marketing | **P1** |
| R-18 | `frontend/server/observability/logger.ts` | `captureServerError` envía `context` a Sentry sin scrubbing visible. | L8968 arts. 10–11; transferencia internacional | Scrubbing; minimización; DPA; región | **P1** |
| R-19 | `frontend/prisma/schema.prisma` `Property` | Sin campo de accesibilidad (Ley 7600); sin campo de registro ICT/DGT/patente/uso de suelo/salud/bomberos/condominio. | L9742 art. 9(e); L7600 art. 50 | Campos y gate documental; verificación ICT; declaración jurada | **P1** |
| R-20 | Repo general | Sin rate limiting/WAF visible en OTP, GET público, upload, login; sin `/legal/privacy`; sin portal ARCO; sin job de retención. | L8968 art. 10; L7472; L10946 (2027) | Rate limiting; aviso; portal; retención; pentest | **P1** |
| R-21 | `frontend/lib/legal-cr.ts` `buildFiscalReceiptBreakdown` | `custodyLabel` “exenta de IVA”; `invoiceNotice` único para cualquier retención. | L6826; L9416; L9742 art. 8.c | Etiqueta “no sujeto”; aviso por categoría; separar IVA de comisión | **P1** |
| R-22 | `frontend/server/deposits/release.ts`, `lifecycle.ts`, `claim-response.ts`, `escrow.ts` | Firmas server-side por host/guest; `releaseSigner` puede ser la plataforma; no hay multisig. | Ley 10961 art. 15 quater; Trustless Work roles | Rediseñar firma; multisig; separar roles; auditoría | **P0** |
| R-23 | `frontend/server/deposits/escrow.ts` | `platformAddress` y `platformFeeBps` configurables; no hay límite ni auditoría visible. | Fee disclosure; L7472 art. 34; L6826 | Límite, disclosure, factura, conciliación | **P2** |
| R-24 | `frontend/app/api/admin/disputes/*` | Verifica `ADMIN_MEDIATOR`, pero sin MFA ni doble control; el rol es único. | L8968 art. 10; segregación | MFA; doble control; revisión trimestral | **P1** |
| R-25 | `frontend/prisma/schema.prisma` (modelo de compliance) | No existen tablas de KYC, beneficiario final, PEP, screening de sanciones, casos STR, congelamientos, travel rule ni evaluaciones de riesgo. | Ley 7786 arts. 15 quater, 22, 25, 33 bis; SUGEF 13-19 arts. 5–21 bis, 43 | Nuevo módulo compliance: `Customer`, `BeneficialOwner`, `KycVerification`, `SanctionsScreening`, `PepScreening`, `TransactionRecord`, `TravelRuleRecord`, `StrCase`, `FreezeOrder`, `LegalHold` | **P0** |
| R-26 | Repo / contratos | No hay DPAs, SCCs, inventario de subprocesadores ni cláusulas de transferencia con R2/S3, Privy, Google, Resend, Vercel, Sentry, Trustless Work ni DB. | L8968 arts. 10, 14; R37554 arts. 30–31, 40–43; GDPR art. 28 | DPA/SCC por proveedor; inventario; región; SLA de brecha; revisión anual | **P0** |
| R-27 | UI / marketing | No hay auditoría WCAG 2.2 AA, declaración de accesibilidad ni revisión legal de claims; el indicador de accesibilidad del hospedaje no existe. | L7600 arts. 2, 50; L9303 art. 3(b); L9742 art. 9(e); L7472 art. 37 | Auditoría, fixes, declaración, canal de ajustes; revisión de claims y consentimiento de imagen | **P1** |

### 8.2 Los cinco hallazgos que deben cerrarse antes de tocar Mainnet

1. **Firma y custodia (R-01, R-22).** Mientras el servidor pueda firmar por el usuario, la plataforma es controladora. No hay forma de defender “non-custodial” con el código actual. La decisión es binaria: rediseñar la firma o asumir la calificación PSAV y registrarse. No se puede tener lo mejor de ambos mundos.
2. **Endpoint público y autenticación de evidencia (R-02 a R-05).** El GET público es, en la práctica, un directorio de depósitos con PII y acusaciones. El slug de 24 bits y la ausencia de rate limiting hacen la enumeración viable. El bypass `x-actor-*` convierte cualquier request en un usuario con rol. Estos tres defects juntos son un incidente esperando ocurrir.
3. **Integridad de evidencia (R-06 a R-08).** Un hash declarado por el cliente no prueba nada; un `AuditEvent` mutable no es auditoría; un cascade delete no es retención. Sin estas tres correcciones, la plataforma no puede ganar una disputa ni sostener un legal hold.
4. **Consentimiento y términos (R-09 a R-12).** El checkbox actual prueba poco. La Ley 8968 pone la carga de la prueba en el responsable; la Ley 7472 exige información y comprobante. La corrección es documental y de producto, pero es la más barata de ejecutar y la más visible para la CNC.
5. **Sanciones y auto-release (R-15).** Un cron que libera cada 15 minutos sin consultar listas es incompatible con el artículo 33 bis de la Ley 7786 y con el artículo 43 de SUGEF 13-19. El hold debe ser un estado de primera clase, no un parche.

### 8.3 Lo que no se puede arreglar solo con código

- La **entidad legal** y los beneficiarios finales.
- La **autorización del PSP** y su inscripción SUGEF.
- La **inscripción PSAV** y el procedimiento ante SUGEF.
- Los **contratos con proveedores** (Trustless Work, Privy, Circle, anchors, R2/S3, Resend, Vercel, Sentry, DB).
- La **calificación fiscal** del depósito, la comisión y la indemnización.
- La **validez de las cláusulas** de mediación, arbitraje y foro.
- La **verificación de licencias** de cada host (ICT, patente, salud, bomberos, condominio).

---

## 9. Puertas de lanzamiento

### 9.1 Antes de Testnet

Testnet no debería requerir licencia financiera si no hay valor real, pero sí requiere:

- [ ] Términos que digan claramente “Testnet, sin valor real, no es un depósito bancario, no es un producto de inversión”.
- [ ] No usar “non-custodial”, “regulated”, “insured”, “guaranteed” o “exento de IVA” sin sustento.
- [ ] No permitir compra de Testnet USDC con dinero real ni prometer conversión.
- [ ] Aviso de privacidad y consentimientos separados (términos, datos, documento, marketing).
- [ ] Registro de consentimiento con versión, hash, timestamp del servidor, IP de confianza, UA, `userId`, `sessionId`, `otpVerifiedAt`, método.
- [ ] Redactar el endpoint público: sin email, nombre completo, código de reserva, motivo del reclamo ni dirección exacta.
- [ ] Slug ≥128 bits, expiración y rate limiting.
- [ ] Eliminar `x-actor-*`; autorización por sesión y por caso.
- [ ] Verificación server-side del hash; content-type/tamaño firmados; Object Lock.
- [ ] `AuditEvent` append-only o, al menos, prohibición de UPDATE/DELETE y export.
- [ ] Política de evidencia: solo propiedad, no personas, no documentos, no datos de salud.
- [ ] Email OTP en español; no loggear códigos.
- [ ] Plan de incidentes y contacto de seguridad.
- [ ] No usar datos de producción reales sin base legal.
- [ ] Etiquetar “entorno de prueba” en UI, emails y materiales.

### 9.2 Antes de Mainnet

- [ ] Opinión de counsel sobre calificación PSAV (art. 15 quater, supuestos i–iv).
- [ ] Consulta formal a SUGEF sobre inscripción 15 quater y procedimiento; confirmar plazo de adecuación.
- [ ] Registro PSAV si aplica; expediente y responsable designado.
- [ ] Programa AML/CFT completo: oficial de cumplimiento, manual, evaluación de riesgo, KYC, PEP, beneficiario final, sanciones, monitoreo, STR, travel rule, capacitación, auditoría.
- [ ] Congelamiento y hold; auto-release bloqueado por screening; doble control.
- [ ] Retención 5 años y legal hold; auditoría inmutable; backups y restore probados.
- [ ] Wallet user-controlled/passkey o decisión consciente de ser custodial y registrarse como PSAV.
- [ ] `releaseSigner` y `disputeResolver` independientes o multisig; roles documentados.
- [ ] Contratos con Trustless Work, Privy, Circle, R2/S3, Resend, Vercel, Sentry, DB; DPAs/SCCs.
- [ ] Seguro cyber/E&O/crime.
- [ ] Términos y disclosures cripto: USDC, freeze, no seguro, irreversibilidad, red, fee, custodia.
- [ ] Plan de continuidad y recuperación; salida de proveedores.
- [ ] Auditoría de seguridad y del contrato; pentest.
- [ ] Pruebas de cumplimiento y simulación de sanciones.
- [ ] Aviso de privacidad, portal ARCO, retención y runbook de brechas.
- [ ] Términos con identidad, fee, moneda, red, plazos, reclamos, retracto, mediación, foro, contacto y versión/hash.

### 9.3 Antes de fiat

- [ ] PSP costarricense autorizado por BCCR.
- [ ] Inscripción SUGEF 15/15 bis del PSP.
- [ ] CAR y 100% liquidez; PUC; no interés; no inversión.
- [ ] Settlement directo; prohibición de cuentas puente.
- [ ] Contrato de merchant of record o adquirente; chargebacks.
- [ ] PCI DSS; no almacenar PAN.
- [ ] KYC del PSP y del guest; asignación de responsabilidades; responsabilidad AML indelegable.
- [ ] Travel rule y sanciones.
- [ ] Divisa: la conversión la hace el PSP/anchor, no la plataforma.
- [ ] Disclosure de comisiones, tipo de cambio y costos del rail.
- [ ] Conciliación on-chain/off-chain; recibo de escrow con tx hash y tipo de cambio.
- [ ] Verificación de que el PSP no presta servicios a sujetos no inscritos.

### 9.4 Antes de marketing público

- [ ] Revisión legal de todos los claims: “non-custodial”, “seguro”, “garantizado”, “regulado”, “sin riesgo”, “depósito”, “exento de IVA”.
- [ ] No usar el logo de SUGEF/BCCR/Trustless Work/Privy como endorsement.
- [ ] Incluir disclaimer de riesgos y de que USDC no es moneda de curso legal.
- [ ] Incluir que la inscripción PSAV no es una licencia.
- [ ] Incluir que el escrow no es un depósito bancario ni un seguro.
- [ ] Incluir que Circle puede congelar USDC.
- [ ] Etiquetar Testnet como entorno de prueba.
- [ ] Publicidad comparativa y testimonios con sustento; consentimiento de imagen.
- [ ] No publicar reclamos no probados ni evidencia de disputas.

### 9.5 Criterio de decisión: tres capas

RentTrust tiene un producto jurídicamente defendible solo si separa con claridad tres capas:

1. **Capa de software:** la plataforma no custodia, no firma, no convierte y no mezcla fondos; el usuario controla su wallet y el escrow es no custodial de verdad.
2. **Capa de escrow:** el contrato de Trustless Work mantiene los fondos; el `releaseSigner` y el `disputeResolver` son independientes o multisig; hay pausa, auditoría y continuidad.
3. **Capa fiat:** un PSP costarricense autorizado por BCCR y registrado en SUGEF maneja el fiat y la CAR; la plataforma nunca recibe fiat en cuentas propias.

Si alguna de esas capas falla, el riesgo cambia de “software” a “PSAV/PSP/custodia” y aparecen obligaciones de registro, AML/CFT, capital, liquidez, reporte y responsabilidad penal. La decisión de Mainnet debe tomarse después de una opinión de counsel y, idealmente, de una consulta formal a SUGEF y al BCCR. La etiqueta “non-custodial” no debe usarse en público hasta que el código y los contratos la hagan verdadera.

**Recomendación inmediata:** congelar el flujo de consentimiento y evidencia; no seguir recogiendo documento de identidad/fotos sin aviso y base legal; cerrar el bypass de headers, la exposición pública de PII y la verificación de hash; separar la mediación interna de la decisión vinculante; firmar DPAs/SCCs; y corregir la etiqueta fiscal antes de cualquier campaña de Mainnet.

---

## 10. Correcciones concretas a `docs/legal-compliance-cr.md`

**No se editó el archivo.** Las correcciones son propuestas para revisión. Cada fila cita el texto actual y lo reemplaza.

| # | Texto actual | Problema | Reemplazo propuesto | Fuente |
|---:|---|---|---|---|
| 1 | `## 1. SUGEF & Financial Regulation (Ley N.º 7786)` | Confunde la Ley 7786 (AML/CFT) con la ley orgánica de SUGEF/intermediación. | `## 1. SUGEF / BCCR y AML/CFT` — `Marco SUGEF/BCCR: Ley 7558, Ley 1644, Ley 5044, Ley 7732. AML/CFT: Ley 7786 (reformada por Ley 8204 y Ley 10961).` | F-01, F-02, F-03, F-05, F-09, F-13 |
| 2 | `Confirm non-custodial / escrow architecture review with local counsel (PSAV / Ley 7786 scope).` | “Non-custodial” no es un hecho jurídico; el código firma por el usuario. | `Confirm custody/control classification under Ley 10961 art. 15 quater; document the wallet signing model; obtain a SUGEF registration opinion. Do not use “non-custodial” publicly until the signing model supports it.` | F-13, F-26, R-01 |
| 3 | `Verify SINPE Móvil and card payment processor (on/off-ramp) holds active local registration and AML/KYC controls.` | “SINPE Móvil” no es una licencia; el requisito es PSP/CAR y registro BCCR. | `Verify the PSP is a Costa Rican legal entity authorized by BCCR under RSP art. 7, registered with SUGEF under arts. 15/15bis, and, if cards, registered under RSTP art. 39. Verify CAR and 100% liquidity.` | F-16, F-17 |
| 4 | `Enforce per-transaction and monthly volume thresholds aligned with Costa Rica compliance tiers.` | No existen “tiers” genéricos; hay umbrales concretos. | `Apply PSAV occasional-client threshold of USD 1,000/month (SUGEF 13-19 art. 7); cash reporting at USD 10,000 (Ley 7786 arts. 20–21); no general monthly volume license threshold.` | F-14, F-09 |
| 5 | `Require host declaration of active municipal business license (*patente municipal*) and ICT / Costa Rica lodging registration where applicable.` | Es una declaración, no una verificación; el registro correcto es el de Prestatarios de Hospedaje No Tradicional. | `Require and verify: (a) ICT Registro de Prestatarios de Hospedaje No Tradicional (Ley 9742 art. 8.a); (b) DGT registration (art. 8.b); (c) municipal patente under Código Municipal art. 88; (d) uso de suelo; (e) health permit; (f) fire safety; (g) condominium rules. Do not allow funding without the minimum documents.` | H-02, H-06, H-10, H-11, H-13 |
| 6 | `Validate property stays are short-term / tourist lodging with fixed check-in and check-out dates (Ley N.º 7527 exclusion).` | Las fechas fijas no bastan; el art. 7(b) exige resolución del ICT y alquiler por temporadas; el 7(a) exige “establecimiento similar”. | `Classify stays as: 1–29 days (Ley 9742 lodging); 30–365 days (legal review required); >365 days (Ley 7527 lease). Do not rely on fixed dates for exclusion. If invoking art. 7(b), require the ICT resolution published in La Gaceta.` | H-01, H-02 |
| 7 | `Keep security deposits segregated as **Garantía en custodia (exenta de IVA)** — never book principal deposits as platform revenue.` | “Exenta” es una categoría incorrecta; el depósito reembolsable está fuera del hecho generador. | `Keep deposits as an escrow liability. While refundable, they are not consideration and not subject to IVA. Do not use “exenta”; use “no sujeta / fuera del hecho generador”. If applied to rent, services or consumption, IVA 13% applies.` | H-16, H-18 |
| 8 | `Configure platform electronic invoicing (*Factura Electrónica*) for any platform service fees charged in Costa Rica.` | Correcto pero incompleto: falta IVA 13%, conversión a colones y separación del depósito. | `Issue electronic invoices for the 100 bps fee with IVA 13%, converted at the BCCR reference rate; never invoice the deposit as platform revenue; keep escrow receipts separate.` | H-16, H-18, H-21 |
| 9 | `Notify lodging hosts in settlement receipts that they must issue a *Factura Electrónica* to the guest for any retained claim amount.` | Es demasiado amplio: no toda retención es contraprestación de servicio. | `Classify claims: (a) DAMAGE/KEYS: liquidation document, no IVA unless repair/service; (b) EXTRA_CONSUMPTION/cleaning/unpaid rent: IVA 13% + electronic invoice; (c) OTHER: case-by-case. Include the claim category in the receipt.` | H-18, H-02 |
| 10 | `Maintain immutable TERMS_ACCEPTED audit logs (termsVersion, acceptedAt, ipAddress, userAgent) prior to escrow funding.` | Los logs actuales no son inmutables y faltan hash, alcance y aviso de privacidad. | `Maintain append-only consent records with termsVersion, termsHash, privacyVersion, privacyHash, acceptedAt (server), trusted IP source, userAgent, userId, sessionId, otpVerifiedAt, method, consentScope. Store a terms/privacy snapshot and send a receipt.` | C-08, C-09, C-05, C-07, R-09 |
| 11 | `Publish clear Spanish terms at /legal/terms covering Ley N.º 7472 transparency and Ley N.º 8968 (PRODHAB) data handling.` | Faltan disclosures cripto, custodia, USDC, sanciones, PSP, riesgo, fee, retracto, reclamos y aviso de privacidad separado. | `Publish Spanish terms + separate privacy notice covering: entity identity, fee, currency, network, custody model, USDC freeze/no insurance/irreversibility, PSP/CAR, claims, withdrawal, mediation/arbitration, forum, ARCO, retention, breach, complaints. Include version/hash and download/print.` | C-01, C-02, C-08, F-25 |
| 12 | `[ ] Confirm non-custodial / escrow architecture review...` (repetido en la sección 1 de la checklist) | Duplica el punto 2 y no distingue contrato vs. wallet. | `Separate the analysis: (i) escrow contract custody; (ii) wallet signing control; (iii) fee conversion; (iv) fiat custody. Each has a different legal consequence.` | F-13, F-27 |
| 13 | `[ ] Verify SINPE Móvil and card payment processor...` (repetido) | Duplica el punto 3. | `Consolidate into a single PSP/CAR gate with documentary evidence (BCCR authorization, SUGEF registration, CAR policy, PCI DSS).` | F-16, F-17 |
| 14 | `[ ] Enforce per-transaction and monthly volume thresholds...` (repetido) | Duplica el punto 4. | `Consolidate into the AML/CFT program: occasional client USD 1,000/month; cash USD 10,000; no generic tiers.` | F-14, F-09 |

**Nota adicional:** la checklist no menciona Ley 10961, SUGEF 13-19, BCCR RSP/RSTP, OFAC/ONU, travel rule, CAR, custodia de wallets, Ley 10946, Ley 9742, DPI, IVA de la comisión, retención, DPAs, accesibilidad ni arbitraje. Esas omisiones son más graves que los errores de cita y deben incorporarse como secciones nuevas, no como bullets.

---

## 11. Preguntas para abogado costarricense y hechos faltantes

### 11.1 Clasificación y licencias

1. ¿RentTrust califica como PSAV por (i) transferencias, (ii) control de wallets, (iii) intercambio de fees, o (iv) varios? ¿Cuál es el análisis artículo por artículo?
2. Si la plataforma solo provee software y el usuario firma con su propia wallet/passkey, ¿se puede evitar la calificación PSAV? ¿Qué grado de control debe tener el usuario?
3. ¿La inscripción PSAV está disponible hoy? ¿Qué formulario, documentación, plazo y costo aplican? ¿SUGEF 11-18 se reformará para 15 quater?
4. ¿Se requiere inscripción separada bajo el artículo 15(d) (administración de recursos) además del 15 quater? ¿Cómo evitar doble registro?
5. ¿La plataforma necesita autorización de PSP del BCCR si solo usa un PSP/anchor? ¿Qué actos exactos la convierten en PSP?
6. ¿Un anchor extranjero puede operar con clientes costarricenses si no toca SINPE? ¿Qué licencia local necesita?
7. ¿La estructura de fiduciary/escrow agent costarricense reduce el riesgo PSAV/PSP? ¿Qué fiduciario está autorizado y cómo se supervisa?
8. ¿La plataforma necesita licencia municipal de patente por la actividad de intermediación/tecnología?

### 11.2 Custodia y smart contracts

9. ¿La capacidad de firmar XDR por el usuario, sin su presencia, es “control” bajo el artículo 15 quater (iii)? ¿Cambia si la llave está shardeada en Privy?
10. ¿El `releaseSigner` puede ser la plataforma sin ser custodio? ¿Y el `disputeResolver`?
11. ¿El contrato de Trustless Work es “no custodial” bajo ley costarricense? ¿Qué naturaleza jurídica tiene: depósito, mandato, escrow atípico?
12. ¿Quién responde si un bug del smart contract, una actualización o un freeze de Circle causa pérdida?
13. ¿Se puede usar un multisig 2-de-3 con host, guest y mediador? ¿Cómo se documenta?
14. ¿Qué ley aplicable y jurisdicción deben tener los contratos con Trustless Work, Privy y Circle?

### 11.3 AML/CFT y sanciones

15. ¿RentTrust es sujeto obligado por 15(d) aunque no sea fiduciario? ¿La exclusión de SUGEF 11-18 art. 4(d) aplica a un escrow tecnológico?
16. ¿Cómo se debe hacer el KYC de guests extranjeros y de hosts que son sociedades? ¿Qué estándar de verificación documental y biométrica?
17. ¿Cómo se implementa la travel rule con wallets autoalojadas y con anchors?
18. ¿Qué listas de sanciones debe usar: ONU, OFAC, UE, Reino Unido, locales? ¿Con qué frecuencia?
19. ¿Cómo se congela un USDC en un escrow de Trustless Work? ¿Se puede pausar el contrato? ¿Quién tiene la llave?
20. ¿Qué pasa si el auto-release se ejecuta antes de un congelamiento? ¿Responsabilidad?
21. ¿Se puede compartir KYC con el anchor/PSP sin violar la Ley 8968? ¿Qué base legal y cláusulas?
22. ¿Cuánto tiempo se conservan los registros si la Ley 8968 exige borrado? ¿Prevalecen los 5 años AML?
23. ¿Se necesita oficial de cumplimiento a tiempo completo? ¿Qué categoría de sujeto le asigna SUGEF?
24. ¿La plataforma debe reportar operaciones sospechosas de hosts/guests aunque no sea PSAV? ¿Bajo qué régimen?
25. ¿Cuál es el plazo exacto de adecuación de SUGEF 13-19: 19-03-2027 o 12-05-2027?

### 11.4 Fiat, PSP y tarjetas

26. ¿El PSP puede recibir fiat del guest y entregar USDC directo a la wallet del guest, sin que RentTrust toque fiat? ¿Qué contrato se necesita?
27. ¿El procesador de tarjeta puede ser extranjero? ¿Debe registrarse en BCCR bajo RSTP art. 39?
28. ¿RentTrust es “afiliado” o “proveedor de servicio” bajo RSTP/Ley 9831? ¿Quién paga las comisiones?
29. ¿Se puede usar un “merchant of record” para desplazar la custodia y el chargeback? ¿Cómo se documenta?
30. ¿Qué disclosure de tipo de cambio y comisiones se exige?

### 11.5 Consumo y contratación

31. ¿RentTrust es “comerciante/proveedor” bajo la Ley 7472 respecto del depósito, del escrow y de la mediación? ¿Puede serlo también respecto del hospedaje?
32. ¿El depósito es un “servicio” para el retracto del artículo 40, o una garantía reembolsable fuera del ámbito? ¿Prevalece el plazo de 8 días naturales de la ley o los 8 días hábiles del reglamento?
33. ¿La plataforma responde solidariamente por el daño causado por el huésped al inmueble o por la conducta del host? ¿Cómo se distribuye la responsabilidad entre plataforma, host y guest?
34. ¿El fee de 100 bps debe mostrarse como parte del “precio total” del depósito? ¿Cómo se trata cuando lo absorbe el host o la plataforma?
35. ¿La cláusula de “liberación automática” es oponible al consumidor si no hubo aviso efectivo? ¿Qué plazo y forma de aviso se requieren?
36. ¿Es válido el clickwrap actual con checkbox + enlace, o se requiere firma electrónica simple/certificada para el depósito? ¿Qué evidencia mínima exigiría la CNC/tribunal?

### 11.6 Datos, ciberseguridad y accesibilidad

37. ¿La base de datos de RentTrust es inscribible ante PRODHAB bajo el artículo 21, o es una base interna excluida? ¿Se requiere protocolo de actuación/inscripción?
38. ¿El traslado a R2/S3, Privy, Google, Resend, Vercel, Sentry y Trustless Work califica como “encargado” (art. 40 del reglamento) o como “transferencia” (art. 14 de la ley)? ¿Qué contratos exige PRODHAB?
39. ¿El consentimiento por checkbox puede cubrir documento de identidad, teléfono y fotos, o se requieren consentimientos separados? ¿Cómo se prueba la identidad del titular?
40. ¿Cómo se concilia el derecho de supresión con la evidencia de disputas y con la inmutabilidad de la blockchain?
41. ¿La plataforma debe registrar/notificar una brecha a PRODHAB en 5 días hábiles aunque no haya certeza de daño? ¿Qué contenido mínimo exige?
42. ¿Es válido el consentimiento de un huésped que no crea cuenta y solo recibe un link del host? ¿Quién es el responsable: host, plataforma o ambos?
43. ¿Se requiere DPIA/aviso de cookies bajo Ley 8968 si no hay analítica? ¿Y si se agrega?
44. ¿Cómo se tratan datos de menores que se hospedan con sus familias?
45. Sin ley general de ciberseguridad, ¿qué estándar de “seguridad razonable” aplicaría un tribunal/CNC/PRODHAB? ¿Bastaría ISO 27001/SOC 2?
46. ¿La plataforma tiene deber de reportar incidentes al CSIRT-CR aunque sea privada? ¿Voluntario u obligatorio?
47. ¿La Ley 7600, artículo 50, es directamente exigible a una web privada? ¿Qué criterio técnico aplicaría CONAPDIS? ¿WCAG 2.2 AA es suficiente?
48. ¿La Ley 9742, artículo 9(e), obliga a mostrar accesibilidad de cada propiedad? ¿Qué evidencia se requiere?
49. ¿Qué claims de marketing (“protegido”, “seguro”, “garantizado”) son defendibles? ¿Cómo se sustancia la publicidad?
50. ¿Se requiere consentimiento escrito para usar fotos de huéspedes/hosts en marketing? ¿Qué pasa con menores?
51. ¿Publicar el motivo de un reclamo en un endpoint público genera riesgo de difamación para la plataforma? ¿Cómo se mitiga?

### 11.7 Hospedaje, municipal y tributos

52. ¿Cuál es la frontera Ley 7527/Ley 9742 para estancias de 1 a 12 meses? ¿La Ley 9742 desplaza la Ley 7527 por especialidad, o la Ley 7527 sigue aplicando si hay vocación de vivienda? ¿Basta el artículo 16 de la Ley 9742 para operar en zona residencial?
53. ¿Un apartamento operado como Airbnb califica como “establecimiento similar” del artículo 7(a) aunque no tenga recepción? ¿Qué hechos son determinantes?
54. ¿La calificación del ICT del artículo 7(b) sigue siendo necesaria después de la Ley 9742? ¿La inscripción en el registro de hospedaje no tradicional sustituye la “resolución motivada”?
55. ¿RentTrust es “empresa comercializadora o intermediaria” del artículo 3.a de la Ley 9742 si solo custodia el depósito y no cobra la renta? ¿Debe inscribirse en el registro de empresas del ICT?
56. ¿Se activa la retención del artículo 9.c si la plataforma solo recibe el depósito? ¿Qué impuestos debe retener y sobre qué base? ¿Cómo se evita la responsabilidad solidaria?
57. ¿RentTrust es “operador de plataforma informante” bajo la Resolución MH-DGT-RES-0025-2024? ¿La sola generación de un enlace de depósito “facilita” el alquiler? ¿Cómo se solicita la exclusión del artículo 8?
58. ¿El depósito es “no sujeto” o “exento” de IVA? ¿Qué documento debe emitir la plataforma al recibirlo y al devolverlo? ¿Cómo se registra contablemente?
59. ¿La retención por daños es indemnización no sujeta a IVA o contraprestación de servicio? ¿Qué documento debe emitir el host? ¿Qué pasa si el huésped es empresa y necesita crédito fiscal?
60. ¿La comisión de 100 bps está sujeta a IVA 13%? Si la plataforma es extranjera, ¿aplica IVA transfronterizo, retención o ambas? ¿Quién es el contribuyente?
61. ¿La renta del host es capital inmobiliario (15%) o actividad lucrativa (30%/escala)? ¿Qué hechos inclinan la balanza? ¿Cómo se deducen comisiones, limpieza, suministros y depreciación?
62. ¿Qué documentos exige el cantón para una patente de hospedaje no tradicional? ¿El certificado de uso de suelo es obligatorio en todos los cantones? ¿Cómo se coordina con Salud y Bomberos?
63. ¿Puede el reglamento de condominio prohibir el alquiler de corta estancia? ¿Qué mayoría se requiere? ¿La plataforma puede ser responsable por facilitar una operación prohibida?
64. ¿El registro de huéspedes del artículo 181 de la Ley 8764 aplica a un cuarto en vivienda habitada? ¿Qué datos exactos exige el reglamento? ¿Por cuánto tiempo se conservan?

### 11.8 Disputas y extraterritorialidad

65. ¿El proceso interno puede llamarse “mediación” si el mediador es empleado de la plataforma? ¿Qué independencia/confidencialidad exige la Ley 7727?
66. ¿Puede la plataforma ejecutar un split sin consentimiento de ambas partes? ¿Qué cláusula sería válida y qué límites consumeristas tendría?
67. ¿Es válida una cláusula arbitral opt-in posterior al conflicto? ¿Qué requisitos de información/costos exige la CNC?
68. ¿Cómo se hace oponible una cláusula de foro Costa Rica a consumidores UE/EE. UU.? ¿Se debe renunciar a ella?
69. ¿El GDPR aplica si RentTrust solo opera en CR pero recibe huéspedes UE? ¿Se requiere representante del artículo 27?
70. ¿CCPA aplica al piloto? ¿Qué pasa si se alcanzan los umbrales?
71. ¿Qué SCCs/TIA se requieren para UE→CR y CR→EE. UU.? ¿El DPF de cada proveedor es suficiente?

### 11.9 Hechos faltantes

- Entidad legal costarricense, socios, beneficiarios finales, domicilio.
- Licencias o registros existentes (SUGEF, BCCR, municipal).
- Contratos con Trustless Work, Privy, anchors, PSP, procesador de tarjetas, R2/S3, Resend, Vercel, Sentry, DB.
- Política de KYC/AML, oficial de cumplimiento, auditoría, seguro.
- Volumen esperado, ticket promedio, número de hosts/guests, países.
- Fecha de Mainnet, plan de conversión de fees, uso de fiat.
- Si se emitirá algún token, recibo, saldo o yield.
- Si se aceptarán clientes de EE. UU., UE, Reino Unido u otras jurisdicciones.
- Si se usarán datos reales en Testnet.
- Si se contratará un proveedor de screening/travel rule.
- Si la plataforma cobrará la renta o solo el depósito (define Ley 9742 art. 9.c y DPI).
- Si el host es persona física o jurídica, y si es PEP.
- Si las propiedades están en condominio y qué dice el reglamento.
- Si se usarán imágenes de personas en marketing o evidencia.

---

## 12. Fuentes

**Fecha de consulta:** 2026-12-06, salvo indicación. **Tipo:** O = oficial costarricense; OI = oficial internacional; C = contractual/técnica; S = secundaria; P = proyecto.

### 12.1 Financiero, criptoactivos y AML/CFT

| ID | Norma / documento | Autoridad | Fecha / estado | URL | Tipo | Nota |
|---|---|---|---|---|---|---|
| F-01 | Ley 7558, Ley Orgánica del BCCR | Asamblea / BCCR | 03-11-1995; vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40928> | O | Texto verificado vía espejo LANX; SCIJ no respondió |
| F-02 | Ley 1644, Ley Orgánica del Sistema Bancario Nacional | Asamblea / SUGEF | 27-09-1953; vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=9925> | O | Listada por SUGEF |
| F-03 | Ley 5044, empresas financieras no bancarias | Asamblea / SUGEF | 22-09-1972; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | O | Listada por SUGEF |
| F-04 | Ley 7391, intermediación de cooperativas | Asamblea / SUGEF | 24-04-1994; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | O | Listada por SUGEF |
| F-05 | Ley 7732, Ley Reguladora del Mercado de Valores | Asamblea / SUGEVAL | 17-12-1997; vigente | <https://www.sugeval.fi.cr/cr/es/normativa/ley-reguladora-del-mercado-de-valores-no-7732.html> | O | Art. 2 |
| F-06 | Ley 8653, Ley Reguladora del Mercado de Seguros | Asamblea / SUGESE | 01-07-2008; vigente | <https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/L/2000-2009/2005-2009/2008/F905/BDDBF.HTML> | O | Art. 2 |
| F-07 | Ley 8956, Ley Reguladora del Contrato de Seguros | Asamblea / SUGESE | 17-06-2011; vigente | <https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/L/2010-2019/2010-2014/2011/11598/DD365.HTML> | O | Art. 1 |
| F-08 | Código de Comercio (Ley 3284), arts. 411, 413, 444, 633 | Asamblea / PGR | Vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=6239> | O | Fideicomiso y contratos mercantiles |
| F-09 | Ley 7786, estupefacientes y AML/CFT | Asamblea / SUGEF / UIF | 30-04-1998; vigente, reformada | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | O | Texto consolidado en LANX; arts. 14, 15, 15 bis, 15 quater, 20–22, 25, 33 bis, 81 |
| F-10 | Ley 8204, reforma integral de la Ley 7786 | Asamblea | 26-12-2001; publicada 11-01-2002 | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | O | SUGEF la cita como “Ley 8204” |
| F-11 | Ley 8719, fortalecimiento contra terrorismo | Asamblea | 04-03-2009; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | O | Reforma la Ley 7786 |
| F-12 | Ley 9449, reformas AML/CFT | Asamblea | 10-05-2017; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente.aspx> | O | Reforma 15 bis y adiciona 15 ter |
| F-13 | Ley 10961, reforma PSAV | Asamblea / SUGEF | 09-06-2026; vigente 19-09-2026 | <https://www.imprentanacional.go.cr/pub/2026/06/19/ALCA78_19_06_2026.pdf> | O | Alcance 78 a La Gaceta 113; art. 15 quater |
| F-14 | Acuerdo SUGEF 13-19 (v7) | CONASSIF / SUGEF | 11-11-2026; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente/SUGEF%2013-19%20(v7%2011%20de%20noviembre%20de%202026).pdf> | O | PSAV, KYC, travel rule, sanciones; transitorio 6 meses |
| F-15 | Acuerdo SUGEF 11-18 (v12) | CONASSIF / SUGEF | 02-11-2026; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente/ACUERDO%20SUGEF%2011-18%20(v12%202%20de%20noviembre%20de%202026).pdf> | O | Solo arts. 15/15 bis; no PSAV |
| F-16 | Reglamento del Sistema de Pagos (ed. 24) | BCCR | Vigencia 12-12-2025 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistema-pagos.pdf> | O | Arts. 7, 445–447 |
| F-17 | Reglamento del Sistema de Tarjetas de Pago (ed. 6) | BCCR | Vigencia 18-12-2025 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistemas-tarjetas-de-pago.pdf> | O | Arts. 2, 39 |
| F-18 | Ley 9831, comisiones máximas de tarjetas | Asamblea / BCCR | 21-03-2020; vigente | <https://www.imprentanacional.go.cr/pub/2020/03/26/COMP_26_03_2020.html> | O | La Gaceta 61 |
| F-19 | Dinero electrónico no bancario | — | **NO VERIFICADO** | — | — | No se localizó ley/reglamento autónomo |
| F-20 | Proyecto 24.429, Ley Marco Fintech | Asamblea | **Proyecto**; en trámite | <https://delfino.cr/asamblea/proyecto/24429> | P/S | **NO VERIFICADO** en fuente oficial |
| F-21 | OFAC, Sanctions Programs | OFAC | Vigente | <https://ofac.treasury.gov/sanctions-programs-and-country-information> | OI | SDN y programas |
| F-22 | UN Security Council Consolidated List | ONU | Actualizada 20-11-2026 | <https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list> | OI | Lista vinculante |
| F-23 | FATF, Virtual Assets | FATF | Estándar | <https://www.fatf-gafi.org/en/topics/virtual-assets.html> | OI | Rec. 15/16 |
| F-24 | FinCEN FIN-2013-G001 | FinCEN | 18-03-2013 | <https://www.fincen.gov/resources/statutes-regulations/guidance/application-fincens-regulations-persons-administering> | OI | MSB y monedas virtuales |
| F-25 | Circle, USDC Terms | Circle | 15-10-2026 | <https://www.circle.com/legal/usdc-terms> | C | Freeze, no seguro, irreversibilidad |
| F-26 | Privy, Enterprise Terms of Service / Security Overview | Privy | 16-12-2025 / 2026 | <https://www.privy.io/enterprise-terms-of-service> · <https://docs.privy.io/security/overview> | C | Self-custodial, server wallets, NY law |
| F-27 | Trustless Work, Welcome / Escrow Design | Trustless Work | 2026 | <https://docs.trustlesswork.com/trustless-work/introduction/readme.md> · <https://docs.trustlesswork.com/trustless-work/introduction/technology-overview.md> | C | EaaS no custodial; roles |
| F-28 | PCI DSS | PCI SSC | Vigente | <https://www.pcisecuritystandards.org/standards/pci-dss/> | C | Estándar de tarjetas |
| F-29 | Stellar SEP-24 / SEP-6 | Stellar | Vigente | <https://developers.stellar.org/docs/platforms/anchor-platform/sep-guide/sep24> | C | KYC del anchor |
| F-30 | BCCR, “Algunas consideraciones en torno a las monedas digitales y los criptoactivos” | BCCR | 2021 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/publicaciones/monedas-digitales-criptoactivos-y-fintech/espe-01-2021-algunas-consideraciones-en-torno-monedas-digitales-y-criptoactivos.pdf> | O | Cripto no es curso legal |
| F-31 | BCCR, “Adopción de las criptomonedas en Costa Rica” | BCCR | 11-11-2025 | <https://repositorioinvestigaciones.bccr.fi.cr/server/api/core/bitstreams/21a263ae-422e-4595-b4d2-d712aa7c0e94/content> | O | Documento de investigación; no vinculante |
| F-32 | UIF-ICD, comunicado UIF-018-2026 | ICD / UIF | 19-06-2026 | <https://icd.go.cr/portalicd/images/docs/uif/doc_interes/acerca_uif/ActivosVirtuales.pdf> | O | Implementación Ley 10961 |

### 12.2 Consumo, contratación, datos, ciberseguridad y disputas

| ID | Norma / documento | Autoridad | Fecha / estado | URL | Tipo | Nota |
|---|---|---|---|---|---|---|
| C-01 | Ley 7472, Promoción de la Competencia y Defensa Efectiva del Consumidor | MEIC / CNC | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=26481> | O | Arts. 2, 32, 34, 35, 37, 40, 42, 43, 46, 53, 56, 57, 58, 64 bis |
| C-02 | Decreto 37899-MEIC, Reglamento a la Ley 7472 (reformas 40703 y 44400) | MEIC | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=75696> | O | Arts. 36, 70–75, 104, 181–191 |
| C-03 | Ley 10360, Acceso a la Justicia para las Personas Consumidoras | MEIC / CNC | Vigente; La Gaceta 76 del 03-05-2023 | <https://www.imprentanacional.go.cr/pub/2023/05/03/COMP_03_05_2023.pdf> | O | CNC, nulidad, ejecución |
| C-04 | Ley 10946, Gobernanza de los Servicios Digitales y el Comercio Electrónico | MEIC / CNC | Publicada 24-06-2026; aplicable 24-06-2027 | <https://www.imprentanacional.go.cr/pub/2026/06/24/ALCA80_24_06_2026.pdf> | O | Alcance 80 a La Gaceta 116; transitorio único |
| C-05 | Ley 8454, Certificados, Firmas Digitales y Documentos Electrónicos | MICITT | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=55666> | O | Arts. 3–10 |
| C-06 | Código Civil (Ley 63) | Poder Judicial | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=15437> | O | Arts. 47–48, 1007–1012 |
| C-07 | Código Procesal Civil (Ley 9342) | Poder Judicial | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=81360> | O | Arts. 41.1.3, 41.2, 45.1 |
| C-08 | Ley 8968, Protección de la Persona frente al Tratamiento de sus Datos Personales | PRODHAB | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=70975> | O | Arts. 2–11, 14, 21, 28–31 |
| C-09 | Decreto 37554-JP, Reglamento a la Ley 8968 (reformas 40008 y 41582) | PRODHAB | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=74352> | O | Arts. 4–11, 30–32, 34–43 |
| C-10 | Ley 9048, Delitos Informáticos y Conexos | Ministerio Público / OIJ | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=73583> | O | Acceso no autorizado, daño |
| C-11 | Decreto 45061-MICITT, Gobernanza en Ciberseguridad | MICITT | Vigente; solo sector público | <https://micitt.go.cr/node/2309> | O | **No aplica** a empresa privada |
| C-12 | Ley 7600, Igualdad de Oportunidades para las Personas con Discapacidad | CONAPDIS | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=23261> | O | Arts. 2, 50 |
| C-13 | Decreto 26831-MP, Reglamento a la Ley 7600 | CONAPDIS | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=53160> | O | Accesibilidad |
| C-14 | Ley 9303, Creación del CONAPDIS | MTSS | Vigente | <https://www.mtss.go.cr/elministerio/marco-legal/documentos/ley_9303.pdf> | O | Art. 3(b) |
| C-15 | Ley 7727, Resolución Alterna de Conflictos y Promoción de la Paz Social | Ministerio de Justicia / DINARAC | Vigente en mediación; arbitraje derogado | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=26393> | O | Arts. 2, 5, 9, 12–14, 16–17 |
| C-16 | Ley 10535, Armonización del Arbitraje Costarricense | Poder Judicial | Vigente 02-04-2025 | <https://www.imprentanacional.go.cr/pub/2024/10/01/COMP_01_10_2024.pdf> | O | Deroga capítulo III de Ley 7727 |
| C-17 | Ley 8937, Ley de Arbitraje (reformada) | Poder Judicial | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=70344> | O | Arts. 7–8 |
| C-18 | Ley 10023, juntas directivas locales de bancos del Estado | Asamblea | Vigente; no es ciberseguridad | <https://www.imprentanacional.go.cr/pub/2021/11/04/COMP_04_11_2021.pdf> | O | **No aplica** |
| C-19 | Expediente 25.826, reforma a Ley 8968 (cifrado y brechas 72 h) | Asamblea | **Proyecto** en comisión | <https://www.imprentanacional.go.cr/pub/2026/10/16/ALCA139_16_10_2026.pdf> | P | Alcance 139 a La Gaceta 196 |
| C-20 | Expediente 24.939, ley marco de infraestructuras críticas y ciberseguridad | Asamblea | **Proyecto**; estado **NO VERIFICADO** | <https://delfino.cr/asamblea/proyecto/24939> | P/S | No vigente |
| C-21 | GDPR, Reglamento (UE) 2016/679 | Comisión Europea / EDPB | Vigente | <https://eur-lex.europa.eu/eli/reg/2016/679/oj> | OI | Arts. 3, 6, 27, 28, 30, 32–35, 44–46 |
| C-22 | UK GDPR y Data Protection Act 2018 | ICO | Vigente | <https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/> | OI | 72 h; representante; IDTA |
| C-23 | CCPA/CPRA, Cal. Civ. Code §1798.100 et seq. | CPPA / Fiscalía de California | Vigente | <https://leginfo.legislature.ca.gov/faces/codes_displayText.xhtml?lawCode=CIV&division=3.&title=1.81.5.&part=4.&chapter=&article=> | OI | Umbrales, derechos, §1798.150 |
| C-24 | Directiva 2011/83/UE, derechos de los consumidores | Unión Europea | Vigente | <https://eur-lex.europa.eu/eli/dir/2011/83/oj> | OI | Art. 16(l) |
| C-25 | Reglamento Roma I (593/2008) | Unión Europea | Vigente | <https://eur-lex.europa.eu/eli/reg/2008/593/oj> | OI | Art. 6 |
| C-26 | Reglamento Bruselas I bis (1215/2012) | Unión Europea | Vigente | <https://eur-lex.europa.eu/eli/reg/2012/1215/oj> | OI | Arts. 17–19 |
| C-27 | Comisión Europea, Adequacy decisions; EU-US DPF | Comisión Europea | Vigente | <https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en> · <https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en> | OI | Costa Rica no adecuada |
| C-28 | CAN-SPAM Act, 15 U.S.C. §7701 et seq. | FTC | Vigente | <https://www.ftc.gov/business-guidance/privacy-security/can-spam> | OI | Marketing EE. UU. |
| C-29 | Código Penal (Ley 4573), arts. 145–152, 230–234 | Poder Judicial | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=5027> | O | Injuria, difamación, calumnia, delitos informáticos |

### 12.3 Hospedaje, municipal y tributos

| ID | Norma / documento | Autoridad | Fecha / estado | URL | Tipo | Nota |
|---|---|---|---|---|---|---|
| H-01 | Ley 7527, Ley General de Arrendamientos Urbanos y Suburbanos | MIVAH / tribunales | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=23655&nValor3=132422> | O | Arts. 4, 7, 59, 70–71; versión 10 de 12 (22-08-2022); **NO VERIFICADO** versión 12 |
| H-02 | Ley 9742, Ley Marco para la Regularización del Hospedaje No Tradicional | ICT / DGT | Vigente desde 01-06-2020 | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=90073> | O | Arts. 2, 3, 5, 8–11, 13, 14, 16 |
| H-03 | Decreto 43154-H-TUR, Reglamento a la Ley 9742 | ICT / Hacienda | Vigente desde 21-10-2021 | <https://www.ict.go.cr/no_tradicional/Decreto-43154-H-TUR%20Reglamento%20LMHNT.PDF> | O | Arts. 4–11 |
| H-04 | Ley 6990, Ley de Incentivos para el Desarrollo Turístico | ICT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=1388> | O | Arts. 3, 4, 7 |
| H-05 | Decreto 44256-MEIC-TUR, Reglamento de Empresas de Hospedaje Turístico | ICT | Vigente (2023) | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=100937> | O | Arts. 1, 6–9, 13 |
| H-06 | Ley 7794, Código Municipal | Municipalidades | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40197> | O | Arts. 77, 82, 88, 90, 90 bis, 92 |
| H-07 | Ley 9542, reforma al Código Municipal | Asamblea | Vigente (2018) | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40197> | O | Renumeración; art. 88 |
| H-08 | Ley 10594 | Asamblea | Vigente (2024) | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40197> | O | Excepción 30 m²; art. 88 final |
| H-09 | Ley 4240, Ley de Planificación Urbana | Municipalidades / INVU | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=35669> | O | Arts. 1–2 |
| H-10 | Ley 5395, Ley General de Salud | Ministerio de Salud | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=6581> | O | Art. 317 |
| H-11 | Ley 8228, Ley del Benemérito Cuerpo de Bomberos | Cuerpo de Bomberos | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=48308&nValor3=51437> | O | Art. 15 |
| H-12 | Decreto 37615-MP, Reglamento de la Ley 8228 | Cuerpo de Bomberos | Vigente | <https://www.bomberos.go.cr/inicio/servicios/prevencion> | O | NFPA e inspecciones |
| H-13 | Ley 7933, Ley Reguladora de la Propiedad en Condominio | Asamblea / tribunales | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=31131&nValor3=86472> | O | Arts. 15, 23, 33–34 |
| H-14 | Ley 8764, Ley General de Migración y Extranjería | DGME / Policía de Migración | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=66139> | O | Arts. 181–182 |
| H-15 | Decreto 36769-G, Reglamento de Migración | DGME | Vigente; detalle **NO VERIFICADO** | <https://lopezyvalverde.com/registro-obligatorio> | S | Datos del registro de huéspedes; confirmar artículo 204 |
| H-16 | Ley 6826, Ley del Impuesto al Valor Agregado | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=32526&nValor3=143566> | O | Arts. 1, 2, 3, 8.5, 8.6, 8.9, 10, 15 |
| H-17 | Ley 9635, Fortalecimiento de las Finanzas Públicas | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=87720> | O | Títulos I y II |
| H-18 | Ley 9416, Ley para Mejorar la Lucha contra el Fraude Fiscal | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=83186> | O | Arts. 2 y 3 |
| H-19 | Ley 7092, Ley del Impuesto sobre la Renta | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=10969> | O | Arts. 15, 23, 27 ter, 29, 31 ter, 59, 81 bis |
| H-20 | Ley 4755, Código de Normas y Procedimientos Tributarios | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=6530> | O | Arts. 51, 109 |
| H-21 | Decreto 44739-H, Reglamento de Comprobantes Electrónicos | DGT / Hacienda | Vigente (2024) | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=103206> | O | Arts. 1–3 |
| H-22 | MH-DGT-RES-0025-2024, reporte DPI | DGT / Hacienda | Vigente | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=103181> | O | Arts. 1–8 |
| H-23 | MH-DGT-RES-0036-2025, formularios de IVA transfronterizo | DGT / Hacienda | Vigente (2025) | <https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=105248> | O | Resolución completa; DGT-R-013-2020 derogada |
| H-24 | Expediente 23.766, reforma a Ley 9742 | Asamblea | **Proyecto**; estado **NO VERIFICADO** | <https://www.entreanfitriones.org/blog/ley-9742-airbnb-costa-rica> | P/S | No vigente |
| H-25 | Expediente 25.910, impuesto 10% a comisiones de plataformas | Asamblea | **Proyecto**; presentado nov. 2026 | <https://delfino.cr/2026/11/frente-amplio-propone-reformar-la-legislacion-para-los-hospedajes-turisticos-no-tradicionales> | P/S | No vigente |
| H-26 | Consulta DGT MH-DGT-DNTI-DCN-CONS-00000038-2026 | DGT / firma privada | **NO VERIFICADO** en fuente oficial | <https://arayayduran.com/2026/10/15/mh-dgt-dnti-dcn-cons-00000038-2026/> | S | Comisión de intermediación digital; PDF oficial no disponible |

**Total del inventario:** 87 entradas de fuente: 31 instrumentos financieros/AML + 29 de consumo/datos/contratos + 26 de hospedaje/tributos = **86 instrumentos**, más una entrada **NO VERIFICADO** (F-19, dinero electrónico) sin norma identificada. De los 86, cinco son proyectos (24.429, 25.826, 24.939, 23.766, 25.910) y uno no aplica (Ley 10023). Varios están marcados **NO VERIFICADO**.

### 12.4 “NO VERIFICADO” — lista consolidada

1. Procedimiento/formulario de inscripción PSAV ante SUGEF para el artículo 15 quater.
2. Fecha exacta de publicación en La Gaceta del Acuerdo SUGEF 13-19 v7 y Dies a quo del plazo de seis meses.
3. Texto consolidado de la Ley 7786 en SCIJ (acceso directo bloqueado; verificado en espejo y Gaceta).
4. Términos de servicio públicos de Trustless Work.
5. Estatus oficial del proyecto 24.429 en la Asamblea (solo trackers secundarios).
6. Aplicación de OFAC a una entidad costarricense sin nexo estadounidense.
7. Tratamiento de Testnet como fuera del régimen PSAV (no hay exención expresa).
8. Calificación de la configuración de Privy como custodial bajo ley costarricense.
9. Calificación del escrow como “administración de recursos” del artículo 15(d).
10. Naturaleza jurídica del escrow inteligente bajo Código Civil/Comercial (depósito, mandato, atípico).
11. Régimen de dinero electrónico para saldos prefundidos no bancarios.
12. Tratamiento tributario del depósito, fee y USDC (fuera de alcance del memo 01; parcialmente cubierto en §6.8).
13. Si el anchor/PSP cuenta con autorización BCCR e inscripción SUGEF vigentes (hecho contractual).
14. Si el procesador de tarjetas está registrado en BCCR y es PCI DSS (hecho contractual).
15. Artículo y texto exactos del Reglamento de Migración (Decreto 36769-G) sobre el registro de huéspedes.
16. Existencia y cuantía de tasas turísticas o de hospedaje específicas en cada municipalidad.
17. Criterio oficial de la DGT sobre el IVA de una indemnización por daños.
18. Si RentTrust califica como “empresa comercializadora o intermediaria” de la Ley 9742 y como “operador de plataforma informante” del DPI.
19. Estado exacto de los expedientes 23.766 y 25.910 en la Asamblea.
20. Obligación general de póliza de responsabilidad civil para todo hospedaje no tradicional.
21. Validez de prohibiciones absolutas de alquiler de corta estancia en reglamentos de condominio.
22. Régimen de corretaje inmobiliario y licencias municipales o colegiaturas específicas.
23. Versión 12 consolidada de la Ley 7527 y reformas posteriores al artículo 7.
24. Publicación del reglamento de la Ley 10946.
25. Estado exacto del expediente 24.939.
26. Si existe obligación privada de reportar incidentes al CSIRT-CR.
27. Criterio técnico exacto que aplicaría CONAPDIS a una web privada.
28. Cómo resolvería PRODHAB una supresión de datos on-chain.
29. Si el contrato de Trustless Work es “no custodial” bajo ley costarricense.
30. Si el `releaseSigner` o el `disputeResolver` pueden ser la plataforma sin ser custodio.

---

**Descargo final.** Este memo es un insumo de investigación, no una opinión legal. Las conclusiones deben ser validadas por un abogado costarricense con acceso a los hechos completos, los contratos y las autoridades competentes. Las normas y criterios pueden cambiar después del 6 de diciembre de 2026.
