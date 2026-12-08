# RentTrust Deposits — Investigación legal: finanzas, criptoactivos, pagos y AML/CFT (Costa Rica)

> **Nota sobre rutas (a la fecha de corte, 2026-12-06):** este memo cita `docs/escrow-roles.md`, `docs/payment-rails.md` y `docs/legal-compliance-cr.md`, que eran las rutas vigentes al redactarlo. Esos documentos se movieron y hoy están en [`docs/architecture/escrow-roles.md`](../architecture/escrow-roles.md), [`docs/payments/payment-rails.md`](../payments/payment-rails.md) y [`docs/legal/legal-compliance-cr.md`](../legal/legal-compliance-cr.md). Las citas del memo se conservan sin cambios porque describen el texto de esos documentos en la fecha del memo.

**Fecha de corte:** 6 de diciembre de 2026  
**Alcance:** únicamente el bloque financiero, de activos virtuales, sistemas de pago y prevención de legitimación de capitales, financiamiento al terrorismo y financiamiento de la proliferación de armas de destrucción masiva (LC/FT/FPADM).  
**No cubre:** protección al consumidor, contratación electrónica, datos personales, tributos, hospedaje/turismo, arrendamientos, uso de suelo, patentes municipales, evidencia y valor probatorio. Esos bloques se tratan en los otros memos de la serie.  
**Advertencia:** este documento es investigación jurídica preliminar, no asesoría legal definitiva. No sustituye una opinión de abogado costarricense con licencia y experiencia regulatoria. Las conclusiones marcadas como **NO VERIFICADO** requieren confirmación documental o consulta formal.

---

## 0. Ficha del producto y hechos relevantes

| Elemento | Hecho verificado en el repo | Implicación regulatoria preliminar |
|---|---|---|
| Producto | Plataforma de depósitos de garantía para alquileres de corta estancia en Costa Rica. | No es un producto de crédito ni un seguro por diseño; el análisis depende de la custodia y del flujo de fondos. |
| Partes | Host, guest, plataforma, mediador (`ADMIN_MEDIATOR`). | La plataforma puede ser proveedor de servicios, custodio de facto, PSP, PSAV o simple software, según configuración. |
| Red | Stellar Testnet, con intención de Mainnet (`EscrowNetwork`). | Testnet puede quedar fuera del régimen de activos virtuales; Mainnet no. |
| Activo | USDC en Stellar. | USDC es activo virtual bajo la Ley 10961; no es moneda de curso legal ni divisa para el BCCR. |
| Escrow | Trustless Work, escrow single-release no custodial. | El contrato es no custodial; la configuración de roles y firmas puede convertir a la plataforma en controlador. |
| Wallet | Wallet Stellar embebida (Privy o proveedor determinístico de Testnet). | El código usa firma server-side con secreto de la app; esto es control de facto, no autocustodia pura. |
| Fiat | On/off-ramp vía anchors/regulados y procesadores de tarjeta; la plataforma afirma no custodiar fiat. | Si el fiat entra a una cuenta de la plataforma, hay PSP/CAR; si entra directo al anchor/PSP, la plataforma no custodia fiat. |
| Fee | 100 bps a `platformAddress`. | Si la plataforma convierte USDC a fiat habitualmente, puede ejecutar el supuesto de “intercambio” como negocio. |
| KYC actual | Nombre, email, teléfono y documento de identidad; OTP/Google; sin verificación documental ni screening. | Insuficiente si la plataforma es sujeto obligado AML/CFT. |
| Evidencia | Fotos/PDF en S3/R2 con hash SHA-256. | Relevante para retención AML y legal hold; el esquema actual borra en cascada. |
| Notificaciones | Email transaccional (Resend). | No es un proveedor financiero; sí es encargado de datos y debe estar en el mapa de contratos. |
| Términos | Solo mencionan Ley 7527, Ley 7472, Hacienda, consentimiento y disputas. | No hay disclosure cripto, de custodia, de riesgo, de PSP/PSAV ni de sanciones. |

---

## 1. Resumen ejecutivo

### 1.1 Conclusiones principales

1. **La afirmación “non-custodial” no es sostenible tal como está implementada.** El escrow de Trustless Work es no custodial a nivel de contrato, pero RentTrust firma transacciones por el host y el guest mediante `signUserTransactionXdr`, que en producción llama a Privy con el secreto de la aplicación, y en Testnet deriva la llave de un secreto del servidor. Bajo la definición de PSAV de la Ley 10961, “custodia, depósito, administración o control, por cualquier medio, de activos virtuales” puede activarse por ese control de firma, aunque la plataforma no tenga la llave completa. Esto es un **bloqueante de Mainnet**.

2. **En Mainnet, RentTrust probablemente califica como PSAV y debe inscribirse ante SUGEF.** La Ley 10961 (publicada el 19 de junio de 2026, vigente desde el 19 de septiembre de 2026) añadió el artículo 15 quater a la Ley 7786. La definición de PSAV incluye, entre otras, “transferencias de activos virtuales”, “custodia, depósito, administración o control” e “intercambio entre activos virtuales y monedas de curso legal”. La inscripción **no es una autorización para operar**; es un registro AML/CFT. No existe una licencia general de criptoactivos en Costa Rica.

3. **El registro PSAV no tiene, a la fecha de corte, un procedimiento público claro.** El Acuerdo SUGEF 11-18, que regula la inscripción de sujetos de los artículos 15 y 15 bis, **no incluye el artículo 15 quater**. El Acuerdo SUGEF 13-19 (versión 7, 11 de noviembre de 2026) sí extendió el régimen de prevención a los PSAV, pero no localicé el formulario/procedimiento de inscripción PSAV. Esto es un **bloqueante operativo**: la ley obliga, pero la ventanilla no está documentada públicamente.

4. **El lado fiat exige un PSP autorizado por el BCCR y una cuenta CAR.** El Reglamento del Sistema de Pagos (edición 24, vigencia 12 de diciembre de 2025) define al PSP como persona jurídica nacional afiliada al SINPE, que debe estar inscrita ante SUGEF por los artículos 15 y 15 bis de la Ley 7786, mantener el 100% de los recursos de terceros en cuentas SINPE en el BCCR y no prestar servicios a sujetos no inscritos. Si RentTrust recibe fiat en su propia cuenta, o lo agrega, o lo retiene, cae en el régimen de PSP/CAR. Si el fiat va directo al anchor/PSP, la plataforma no custodia fiat, pero debe verificar que el PSP esté autorizado.

5. **El escrow no es intermediación financiera si no hay captación habitual para crédito o inversión.** La Ley 7558, art. 116, define intermediación financiera como captación de recursos del público, en forma habitual, para destinarlos, por cuenta y riesgo del intermediario, a crédito o inversión en valores. Un escrow de garantía que no presta, no invierte y no mezcla fondos no cumple ese test. Pero si la plataforma usa los fondos, los invierte, los presta o los mezcla, el riesgo es penal (Ley 7558, arts. 156 y 157: 3 a 6 años de prisión).

6. **El escrow tampoco es fideicomiso, seguro ni valor por diseño.** El fideicomiso del Código de Comercio, art. 633, exige transmisión de propiedad al fiduciario; el seguro exige transferencia de riesgo a cambio de prima (Ley 8653, art. 2); el valor exige un derecho patrimonial transable en el mercado de valores con el objeto o efecto de obtener recursos del público (Ley 7732, art. 2). La estructura actual no encaja, pero una tokenización, un rendimiento o una “garantía” comercializada como seguro sí pueden cambiar la conclusión.

7. **El régimen AML/CFT es más exigente que el KYC actual.** Si RentTrust es sujeto obligado, debe tener oficial de cumplimiento, evaluación de riesgo documentada, debida diligencia de clientes y beneficiarios finales, PEP, screening de sanciones, monitoreo, reporte inmediato de operaciones sospechosas a la UIF-ICD, congelamiento en 24 horas de listas de la ONU, conservación de registros por cinco años, capacitación y auditoría. Nada de eso existe hoy en el repo.

8. **El esquema actual de evidencia y auditoría no soporta un legal hold.** `EvidenceFile`, `DepositRequest` y `AuditEvent` tienen borrado en cascada. Si se elimina un depósito, se pierden evidencias y eventos que AML/CFT exige conservar. Además, no hay tabla de screening, casos STR, congelamientos, PEP ni beneficiario final.

9. **Los contratos con proveedores no están documentados en el repo.** No hay ToS de Trustless Work, DPA/SLA con Privy, contrato con anchors/PSP, contrato con procesador de tarjetas, DPA con R2/S3 o Resend, ni cláusulas de ley aplicable, indemnidad, continuidad, recuperación de llaves o salida. Privy se rige por ley de Nueva York y limita responsabilidad; Circle puede bloquear direcciones y congelar USDC; Trustless Work no tiene ToS público localizado. Esto es un **riesgo contractual alto**.

10. **La checklist actual confunde planos.** `docs/legal-compliance-cr.md` titula “SUGEF & Financial Regulation (Ley N.º 7786)”. La Ley 7786 es la ley de estupefacientes y, en su Título IV, de AML/CFT/FPADM, reformada integralmente por la Ley 8204. No es la ley orgánica de SUGEF ni la ley de intermediación financiera. Esa función está en la Ley 7558, la Ley 1644, la Ley 5044 y la Ley 7732. Desde 2026, la Ley 7786 sí regula PSAV, pero solo en materia AML/CFT y registro.

### 1.2 Top 10 riesgos y bloqueos

| # | Riesgo | Prioridad | Por qué | Acción mínima |
|---|---|---|---|---|
| 1 | Control de wallets y firma server-side | **Bloqueante** | Puede activar “custodia/control” de PSAV y desmentir el discurso no custodial. | Migrar a wallets user-controlled/passkey; eliminar firma server-side; separar releaseSigner. |
| 2 | PSAV no inscrito y sin procedimiento de registro claro | **Bloqueante** | La ley obliga desde 19-09-2026; la inscripción no es licencia, pero es condición para operar y bancarizarse. | Consulta formal a SUGEF; diseñar registro; no lanzar Mainnet hasta tener respuesta. |
| 3 | Fiat sin PSP/CAR autorizado | **Bloqueante** | Recibir fiat de terceros exige PSP afiliado al SINPE y CAR; el extranjero no puede ser PSP. | Usar PSP/anchor costarricense autorizado; settlement directo; prohibir cuentas puente. |
| 4 | Programa AML/CFT inexistente | **Bloqueante** | KYC, PEP, sanciones, monitoreo, STR, retención, auditoría y oficial de cumplimiento son obligatorios. | Construir programa y gobernanza antes de Mainnet. |
| 5 | Auto-release contra sanciones/disputas | **Alto** | El cron puede liberar fondos de una dirección sancionada o con congelamiento pendiente. | Hold legal, screening pre-release, pausa del contrato, doble control. |
| 6 | Contratos de proveedores ausentes | **Alto** | Responsabilidad, SLA, ley aplicable, salida y recuperación de llaves no están asignadas. | Paquete contractual y DPA/SLA con cada proveedor. |
| 7 | Términos y disclosures incompletos | **Alto** | No explican cripto, custodia, riesgo, USDC, sanciones, fees, ni la naturaleza del escrow. | Reescribir términos y disclosures con counsel. |
| 8 | Datos KYC en campo libre y sin cifrado | **Alto** | `documentId` se guarda en `notes`; no hay verificación ni retención controlada. | Tabla KYC separada, cifrado, acceso restringido, retención y borrado seguro. |
| 9 | Estructura societaria y licencias no definidas | **Alto** | No hay entidad CR identificada; la territorialidad de SUGEF alcanza a quien opere habitualmente en CR. | Definir vehículo CR, directorio, beneficiarios finales y responsabilidades. |
| 10 | Publicidad “non-custodial”, “regulated” o “insured” sin sustento | **Alto** | Puede ser publicidad engañosa y agravar la responsabilidad regulatoria. | Revisión legal de todo claim público y de los términos. |

---

## 2. Supuestos y escenarios

### 2.1 Supuestos de trabajo

- RentTrust operará mediante una sociedad costarricense o una sucursal de sociedad extranjera registrada en Costa Rica. **No verifiqué** la existencia de una entidad legal concreta en el repo.
- Los hosts están en Costa Rica; los guests pueden ser nacionales o extranjeros.
- En Testnet no hay valor económico real; en Mainnet sí.
- La plataforma cobra 100 bps y puede recibir el fee en USDC.
- La plataforma no pretende recibir fiat en cuentas propias; usa anchors/PSP y procesadores de tarjeta.
- El escrow es single-release, con `HOST` como approver, `GUEST` como serviceProvider/receiver, `HOST`/plataforma como releaseSigner, `ADMIN_MEDIATOR` como disputeResolver y `platformAddress` como fee recipient.
- La plataforma puede iniciar la firma de transacciones por host y guest a través de su integración con Privy.
- La fecha de corte es 6 de diciembre de 2026; cualquier norma posterior no está cubierta.

### 2.2 Escenarios de clasificación

| Escenario | Custodia de llaves | Fiat | Activo | ¿PSAV? | ¿PSP/CAR? | ¿Otra licencia? | Riesgo |
|---|---|---|---|---|---|---|---|
| S0. Testnet puro, sin valor real, sin redemption | Plataforma firma Testnet | Simulado | Testnet USDC | Probablemente no; no hay “valor o fondo” real. | No | Ninguna financiera; sí consumer/data. | Bajo, pero sin safe harbor. |
| S1. Mainnet, wallets user-controlled, sin firma de plataforma, sin conversión de fee | Usuario | Tercero | USDC | Discutible: si solo provee software y no ejecuta transferencias, puede no ser PSAV. | No, si el fiat va directo al PSP. | Revisar PSP del anchor. | Medio. |
| S2. Mainnet, plataforma firma por usuarios, fee en USDC, sin conversión | Plataforma | Tercero | USDC | **Sí, probable**: control + transferencias. | No, si no toca fiat. | Registro SUGEF 15 quater. | Alto/bloqueante. |
| S3. Mainnet, plataforma firma y convierte fee USDC a CRC/USD | Plataforma | Tercero/PSP | USDC | **Sí**: intercambio como negocio, además de control/transferencias. | Posible PSP si la conversión o payout pasa por su cuenta. | Registro SUGEF + PSP. | Muy alto. |
| S4. Mainnet, plataforma recibe fiat de guests en su cuenta y luego compra USDC | Plataforma | Plataforma | USDC | **Sí**. | **Sí**: PSP/CAR. | PSP BCCR + SUGEF 15/15bis + 15quater. | Crítico. |
| S5. Mainnet, sociedad extranjera sirviendo clientes CR | Extranjera | Extranjero | USDC | SUGEF afirma territorialidad aunque el domicilio sea extranjero. | PSP debe ser persona jurídica nacional. | Registro CR o estructura con PSP CR. | Crítico. |
| S6. Mainnet, fiduciary/escrow agent costarricense licenciado, plataforma solo software | Fiduciario | Fiduciario/PSP | USDC | Depende de quién controle la transferencia; si el fiduciario controla, la plataforma puede bajar de riesgo. | El fiduciario/PSP lo asume. | Fiduciario regulado + PSP. | Medio, con estructura compleja. |

**Lectura práctica:** el escenario S2 ya es suficientemente riesgoso para exigir registro PSAV. El S3 y S4 son los más peligrosos porque combinan control de wallets, transferencias y fiat. El S1 solo es defendible si la plataforma no puede firmar, no puede mover fondos, no recibe fee en cripto y no ejecuta conversiones; aun así, podría ser “transferencia” si construye y transmite la transacción.

---

## 3. Metodología y advertencia de fuentes

### 3.1 Fuentes primarias utilizadas

Se priorizaron:

- **Imprenta Nacional / La Gaceta:** texto oficial de la Ley 10961 (Alcance 78 a La Gaceta 113 del 19-06-2026), Ley 9831 (La Gaceta 61 del 26-03-2020) y metadatos de publicación.
- **BCCR:** Reglamento del Sistema de Pagos (edición 24, 12-12-2025), Reglamento del Sistema de Tarjetas de Pago (edición 6, 18-12-2025), publicaciones oficiales sobre criptoactivos.
- **SUGEF:** Marco Legal, Normativa Vigente, Acuerdo SUGEF 13-19 (v7, 11-11-2026), Acuerdo SUGEF 11-18 (v12, 02-11-2026).
- **SUGEVAL:** Ley Reguladora del Mercado de Valores (Ley 7732).
- **ICD/UIF:** comunicado UIF-018-2026 sobre la Ley 10961.
- **SINALEVI/SCIJ:** ficha oficial de la Ley 10961.
- **PGR:** enlaces canónicos de la Ley 7558, Ley 1644, Ley 8653, Ley 8956 y Código de Comercio.
- **Estándares y contratos:** Trustless Work docs, Privy docs/terms, Circle USDC Terms, OFAC, UN Consolidated List, FATF, FinCEN, PCI SSC, Stellar SEP-24.

Se tabulan **37 fuentes**: 26 costarricenses (leyes, reglamentos, resoluciones, portales oficiales y un proyecto) y 11 internacionales/técnicas (estándares, listas de sanciones y contratos de proveedores).

### 3.2 Limitación de acceso

El dominio `pgrweb.go.cr` (SCIJ) no respondió desde este entorno. Cuando no fue posible abrir el texto consolidado en SCIJ, se verificó el contenido en:

- el espejo **LANX Legal**, que declara comparación con SINALEVI al 6 de diciembre de 2026; y
- la **Gaceta oficial** o el PDF institucional correspondiente.

Las citas legales del memo se basan en el texto verificado; en la tabla de fuentes se indica la URL oficial y, cuando aplica, la fuente espejo consultada. Esto no convierte al espejo en fuente oficial: es una limitación de verificación que counsel debe cerrar con una consulta directa a SCIJ.

### 3.3 Convenciones

- **Vigente:** norma publicada y en vigor al 6 de diciembre de 2026.
- **Proyecto:** iniciativa legislativa no publicada; no genera obligaciones.
- **No aplica:** conclusión preliminar; puede cambiar con hechos nuevos.
- **NO VERIFICADO:** no se localizó fuente oficial suficiente o el punto requiere interpretación de counsel.

---

## 4. Matriz de aplicabilidad

| Norma / instrumento | Autoridad | Estado | Aplica a | Escenario | Riesgo | Acción |
|---|---|---|---|---|---|---|
| Ley 7558, Ley Orgánica del BCCR | BCCR / Asamblea | Vigente (últ. reforma 10973, 2026) | Plataforma, PSP, anchors | Mainnet/fiat | Alto | Analizar arts. 44, 86, 116, 120, 156, 157; no intermediar ni cambiar divisas sin autorización. |
| Ley 1644, Ley Orgánica del Sistema Bancario Nacional | SUGEF / BCCR | Vigente | Bancos; no plataforma | Todos | Informativo | No es la “Ley General de Entidades Financieras”; no aplica directamente a un escrow. |
| Ley 5044, empresas financieras no bancarias | SUGEF | Vigente | Empresas financieras no bancarias | Todos | Bajo | Verificar si el modelo encaja en alguna categoría; preliminarmente no. |
| Ley 7391, intermediación de cooperativas | SUGEF | Vigente | Cooperativas | Todos | No aplica | Descartar. |
| Ley 7732, mercado de valores | SUGEVAL | Vigente | Plataforma, emisores | Mainnet/tokenización | Medio | No hay valor ni oferta pública; revisar si tokeniza depósitos o promete rendimiento. |
| Ley 8653, mercado de seguros | SUGES | Vigente | Plataforma, hosts | Todos | Medio | No hay seguro; evitar marketing de “garantía” o “protección” sin licencia. |
| Ley 8956, contrato de seguros | SUGES | Vigente | Plataforma | Todos | Medio | Igual que anterior. |
| Código de Comercio, arts. 633 y ss. (fideicomiso) | PGR / notariado | Vigente | Plataforma, fiduciarios | Todos | Medio | No hay transmisión de propiedad a fiduciario; no es fideicomiso. |
| Ley 7786, estupefacientes y AML/CFT | SUGEF / UIF-ICD | Vigente (reformada por 8204 y 10961) | Plataforma, PSP, anchors | Mainnet | **Bloqueante** | Determinar si es sujeto obligado; implementar AML/CFT. |
| Ley 8204, reforma integral de la Ley 7786 | Asamblea | Vigente (2002) | Plataforma | Mainnet | **Bloqueante** | Es la misma Ley 7786 consolidada; no es una ley separada. |
| Ley 8719, fortalecimiento contra terrorismo | Asamblea | Vigente (2009) | Plataforma | Mainnet | Alto | Implementar congelamiento y reporte. |
| Ley 9449, reformas AML/CFT | Asamblea | Vigente (2017) | Plataforma | Mainnet | Alto | Base de los arts. 15 bis y 15 ter; no central para PSAV. |
| Ley 10961, reforma PSAV | Asamblea / SUGEF | Vigente desde 19-09-2026 | Plataforma | Mainnet | **Bloqueante** | Registro SUGEF, KYC, travel rule, sanciones, reporte. |
| Acuerdo SUGEF 13-19 (v7) | CONASSIF / SUGEF | Vigente (11-11-2026) | PSAV, sujetos 15/15bis | Mainnet | **Bloqueante** | Programa AML/CFT completo; umbral USD 1.000; 6 meses de adecuación. |
| Acuerdo SUGEF 11-18 (v12) | CONASSIF / SUGEF | Vigente (02-11-2026) | Sujetos 15/15bis; no PSAV | Mainnet | Alto | No cubre 15 quater; consultar procedimiento PSAV. |
| Reglamento del Sistema de Pagos (RSP) | BCCR | Vigente 12-12-2025 | PSP, anchors, plataforma | Fiat | **Bloqueante** | PSP nacional, CAR, 100% liquidez, SUGEF 15/15bis. |
| Reglamento del Sistema de Tarjetas de Pago (RSTP) | BCCR | Vigente 18-12-2025 | PSP, procesadores, merchants | Fiat/tarjeta | Alto | Registro BCCR de proveedores; PCI DSS; no tocar PAN. |
| Ley 9831, comisiones máximas de tarjetas | BCCR | Vigente 2020 | Proveedores, afiliados | Fiat/tarjeta | Medio | Revisar comisiones y contratos de adquirencia. |
| Ley 9445 | Asamblea | Vigente 2017 | No aplica | — | No aplica | Es una ley de desafectación de inmuebles en Corredores; no es financiera. |
| Proyecto 24.429, Ley Marco Fintech | Asamblea | En trámite; no vigente | Plataforma | Futuro | Informativo | Monitorear; no asumir licencia ni sandbox. |
| OFAC SDN / 31 CFR | OFAC (EE. UU.) | Vigente | Plataforma con nexo EE. UU. | Mainnet/USD | Alto | Screening; evaluar blocking/reporting si hay nexo. |
| Lista Consolidada ONU | Consejo de Seguridad | Vigente | Plataforma | Mainnet | Alto | Congelamiento 24 h; reporte UIF. |
| FATF Rec. 15 y 16 | FATF | Estándar | Plataforma | Mainnet | Alto | Base del régimen PSAV y travel rule. |
| FinCEN FIN-2013-G001 | FinCEN (EE. UU.) | Guía | Plataforma con nexo EE. UU. | Mainnet/USD | Medio | Evaluar MSB si hay clientes/operaciones en EE. UU. |
| Circle USDC Terms | Circle | Contractual | Plataforma, usuarios | Mainnet | Alto | Disclosure de freeze, no seguro, irreversibilidad. |
| Privy Terms / Docs | Privy | Contractual | Plataforma | Mainnet | Alto | Revisar custodia, server wallets, ley NY, límite de responsabilidad. |
| Trustless Work Docs | Trustless Work | Contractual/técnico | Plataforma | Mainnet | Alto | Revisar roles, releaseSigner, SLA, auditoría, ausencia de ToS. |
| PCI DSS | PCI SSC | Estándar | Plataforma, PSP | Fiat/tarjeta | Medio | SAQ A o A-EP si no toca PAN; no almacenar datos de tarjeta. |
| SEP-24 / SEP-6 | Stellar | Estándar | Anchors | Fiat | Medio | KYC del anchor; asignar responsabilidades. |

---

## 5. Análisis detallado

## 5.1 BCCR, SUGEF, CONASSIF y sistema financiero

### 5.1.1 La Ley 7558 es la ley orgánica del BCCR, no la Ley 7786

La Ley 7558, Ley Orgánica del Banco Central de Costa Rica, fue aprobada el 3 de noviembre de 1995. Es la norma que crea el BCCR, define sus funciones y establece el régimen de supervisión financiera. La Ley 1644, Ley Orgánica del Sistema Bancario Nacional, de 27 de septiembre de 1953, regula el sistema bancario. La Ley 5044, de 22 de septiembre de 1972, regula empresas financieras no bancarias; la Ley 7391, de 24 de abril de 1994, regula la intermediación de cooperativas.

**No localicé una ley vigente con el título exacto “Ley General de Entidades Financieras” en el marco legal que enumera la SUGEF.** La referencia genérica debe entenderse como el bloque anterior. La propia SUGEF enumera ese marco en su página oficial: Ley 7558, Ley 1644, Ley 4179, Ley 5044, Ley 8204, Ley 7391 y Ley 4631. Ver: <https://www.sugef.fi.cr/normativa/marcoLegal.aspx>.

Esto importa porque la checklist actual cita “SUGEF & Financial Regulation (Ley N.º 7786)”. La Ley 7786 no es la ley de SUGEF ni la ley bancaria. Es la Ley sobre Estupefacientes, Sustancias Psicotrópicas, Drogas de Uso No Autorizado, Actividades Conexas, Legitimación de Capitales y Financiamiento al Terrorismo, del 30 de abril de 1998, reformada integralmente por la Ley 8204 del 26 de diciembre de 2001. Su Título IV es el régimen AML/CFT/FPADM. Desde la Ley 10961, ese mismo cuerpo legal incorpora a los PSAV, pero solo en materia AML/CFT y registro.

### 5.1.2 Intermediación financiera y captación

El artículo 116 de la Ley 7558 dispone:

> “Únicamente pueden realizar intermediación financiera en el país las entidades públicas o privadas, expresamente autorizadas por ley para ello, previo cumplimiento de los requisitos que la respectiva ley establezca y previa autorización de la Superintendencia.”

Y define:

> “se entiende por intermediación financiera la captación de recursos financieros del público, en forma habitual, con el fin de destinarlos, por cuenta y riesgo del intermediario, a cualquier forma de crédito o inversión en valores, independientemente de la figura contractual o jurídica que se utilice…”

El test tiene tres elementos: (i) captación de recursos del público, (ii) habitualidad, (iii) destino a crédito o inversión por cuenta y riesgo del intermediario. Un escrow de garantía que solo custodia y devuelve no cumple el tercer elemento. Por eso, en principio, **no es intermediación financiera**.

Pero hay dos matices:

1. **Captación de recursos de terceros.** El artículo 156 de la Ley 7558 faculta a la SUGEF a velar porque no operen quienes realicen “actividades de intermediación financiera, de captación de recursos de terceros u operaciones cambiarias sin autorización”. La frase “captación de recursos de terceros” podría leerse aislada, pero el contexto sigue siendo la intermediación. Un escrow que recibe fondos para un fin específico y no los usa para crédito/inversión no debería caer ahí. Si los mezcla, los usa para operar o los invierte, sí.
2. **Operaciones cambiarias.** El artículo 86 de la Ley 7558 dispone que “la negociación de divisas en el territorio nacional se realizará por medio del Banco Central, de las entidades financieras supervisadas por la Superintendencia y por otras que autorice la Junta Directiva del Banco Central”. Si la plataforma convierte CRC a USD, o USD a CRC, fuera de un PSP/anchor autorizado, hay riesgo de operación cambiaria no autorizada. USDC no es “divisa” para el BCCR, pero el tramo fiat sí puede serlo.

**Consecuencia penal:** el artículo 157 de la Ley 7558 sanciona con prisión de tres a seis años a quien realice intermediación financiera sin autorización, o permita que en sus oficinas se realicen tales actividades. El artículo 156 permite la clausura de oficinas con autorización judicial. No es un riesgo meramente administrativo.

**Recomendación:** documentar por escrito que la plataforma no capta recursos para crédito o inversión, no los mezcla, no paga intereses, no los usa para capital de trabajo y no los presta. Cualquier cambio en el modelo (adelantos, financiamiento de depósitos, yield, pooling) debe pasar por counsel antes de codificarse.

### 5.1.3 El régimen de pagos del BCCR: PSP y CAR

El Reglamento del Sistema de Pagos (RSP), edición 24, vigente desde el 12 de diciembre de 2025, es la norma más relevante para el lado fiat. Ver: <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistema-pagos.pdf>.

El artículo 7 define:

> “Proveedor de servicios de pago (PSP): se refiere a la persona jurídica nacional afiliada al SINPE que realiza, a nombre de terceros, actividades de pago, transferencias, remesas al exterior y otros servicios autorizados según la Ley 7786.”

Y añade obligaciones concretas:

- Debe estar inscrito ante la SUGEF para cumplir los artículos 15 y 15 bis de la Ley 7786.
- La inscripción y el cumplimiento del marco jurídico son condiciones para que el BCCR otorgue y mantenga la autorización de PSP.
- No puede prestar servicios a sujetos de los artículos 15 y 15 bis que no estén inscritos, o cuya inscripción esté suspendida, cancelada o revocada.
- Debe mantener en custodia en sus Cuentas SINPE en el BCCR, a las 18:00 de cada día, el **100%** de los recursos monetarios recibidos de terceros.
- En su publicidad debe advertir que su participación en el SINPE no implica autorización de la SUGEF para operar como entidad financiera, que los recursos de las CAR no son depósitos y que no están cubiertos por garantías de depósitos.

El artículo 445 define la Cuenta de Administración de Recursos (CAR):

> “Cuenta derivada del acuerdo, contrato, convenio o cualquier otro negocio jurídico lícito, por el cual una persona jurídica, como actividad de negocio, recibe recursos de un tercero, en el entendido que dichos recursos son recibidos custodiados, girados o traspasados, de acuerdo con las instrucciones del dueño de los fondos… En esta cuenta se registra y contabiliza, el dinero en moneda nacional o extranjera recibido de un cliente por un Proveedor de Servicios de Pago, para la ejecución de las operaciones de pago, transferencias, remesas al exterior y otros servicios autorizados según la Ley 7786.”

El artículo 446 dice que **solo los PSP** afiliados al SINPE pueden emitir CAR. El artículo 447 exige, entre otras cosas:

- los dineros son propiedad de los clientes;
- no pueden usarse para gastos del PSP, inversiones, créditos ni actividades no tipificadas;
- deben registrarse como pasivos y en CAR individualizadas;
- deben estar 100% disponibles;
- no pueden pagar intereses o rendimientos;
- deben registrarse en el PUC antes de activarse;
- deben inactivarse y cerrarse si no hay actividad por 90 días.

**Aplicación a RentTrust:** si la plataforma recibe fiat de guests en una cuenta propia, aunque sea por minutos, y luego instruye la compra de USDC, está administrando recursos de terceros. Eso es CAR/PSP. Si el anchor recibe el fiat directamente y entrega USDC a la wallet del guest, la plataforma no recibe fiat; el PSP es el anchor. Si el procesador de tarjeta liquida en la cuenta de la plataforma, la plataforma recibe fiat y necesita PSP/CAR o un contrato de merchant of record que desplace la titularidad y la custodia.

**Punto crítico:** el PSP debe ser “persona jurídica nacional”. Un anchor extranjero no puede ser PSP costarricense. Puede ser VASP en su jurisdicción, pero no puede operar SINPE ni CAR en Costa Rica. La plataforma debe usar un PSP nacional o un anchor que se apoye en un PSP nacional.

### 5.1.4 Tarjetas de pago

El Reglamento del Sistema de Tarjetas de Pago (RSTP), edición 6, vigente desde el 18 de diciembre de 2025, regula la cadena de tarjetas. Ver: <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistemas-tarjetas-de-pago.pdf>.

El artículo 2 define “proveedor de servicio” como:

> “cualquier persona física o jurídica que participa en la cadena de provisión de transacciones de pago del sistema de tarjetas de pago, sea por cuenta propia o de terceros, pudiendo actuar para los efectos como emisor, adquirente, marca de tarjeta, procesador de pagos, pasarela de pagos, entre otros.”

El artículo 39 dispone:

> “Los proveedores de servicio, domiciliados o no, que operan en el mercado nacional, deberán registrarse ante el BCCR, acatando los lineamientos de contenido, forma y tiempo establecidos en la norma complementaria.”

**Aplicación:** un merchant que solo acepta tarjetas a través de un adquirente no es, por ese solo hecho, “proveedor de servicio” de la cadena. Pero si RentTrust opera una pasarela, procesa autorizaciones, administra chargebacks o enruta transacciones de terceros, sí puede serlo y debe registrarse ante el BCCR. La Ley 9831, de 21 de marzo de 2020, publicada en La Gaceta 61 del 26 de marzo de 2020, regula las comisiones máximas y se aplica a proveedores, afiliados y clientes. Ver: <https://www.imprentanacional.go.cr/pub/2020/03/26/COMP_26_03_2020.html>.

**PCI DSS:** si la plataforma almacena, procesa o transmite datos de tarjetahabiente, le aplica PCI DSS. Si usa checkout hospedado y nunca ve el PAN, puede calificar para un SAQ más simple, pero debe confirmarlo con el adquirente. Ver: <https://www.pcisecuritystandards.org/standards/pci-dss/>.

### 5.1.5 Dinero electrónico

**NO VERIFICADO:** no localicé una ley o reglamento autónomo de dinero electrónico que autorice a una plataforma no bancaria a emitir saldos prefundidos en Costa Rica. El régimen que sí está documentado es el de SINPE/PSP y tarjetas. Si RentTrust emite saldos, vales, créditos internos o wallets con saldo fiat, counsel debe evaluar si eso constituye dinero electrónico, captación o un servicio de pago no autorizado. Por ahora, la recomendación es **no emitir saldos fiat ni créditos internos** y mantener el USDC en el escrow de Trustless Work.

### 5.1.6 Posición del BCCR sobre criptoactivos

El BCCR publicó en 2021 el documento “Algunas consideraciones en torno a las monedas digitales y los criptoactivos”. Allí señala:

> “En Costa Rica, la circulación e intercambio de criptoactivos (en tanto se utilicen para fines lícitos) son actividades permitidas, pues no han sido expresamente prohibidas por la ley… en Costa Rica los criptoactivos no representan dinero de curso legal; es decir, no son activos que deban ser obligatoriamente aceptados como forma de pago por los ciudadanos.”

Y agrega:

> “quien desee adquirir esos activos lo hace bajo su propio riesgo.”

Ver: <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/publicaciones/monedas-digitales-criptoactivos-y-fintech/espe-01-2021-algunas-consideraciones-en-torno-monedas-digitales-y-criptoactivos.pdf>.

La Ley 10961 recoge la misma idea: el activo virtual no es moneda de curso legal ni divisa para el BCCR. Por eso, el USDC no puede presentarse como “dólar legal” ni como “depósito bancario”. Es un activo virtual con riesgo de emisor, de mercado, de red y de bloqueo.

---

## 5.2 Activos virtuales y PSAV

### 5.2.1 La Ley 10961: qué hizo y cuándo

La Ley 10961, del 9 de junio de 2026, fue publicada en el Alcance 78 a La Gaceta 113 del 19 de junio de 2026. Ver el PDF oficial: <https://www.imprentanacional.go.cr/pub/2026/06/19/ALCA78_19_06_2026.pdf>. Entró en vigor tres meses después de su publicación, es decir, el **19 de septiembre de 2026**.

La ley adicionó el artículo 15 quater a la Ley 7786. No creó una licencia general de criptoactivos, no convirtió el Bitcoin en moneda de curso legal y no prohibió las criptomonedas. Lo que hizo fue incorporar a los PSAV al régimen preventivo de LC/FT/FPADM y someterlos a inscripción y supervisión de la SUGEF en esa materia.

El comunicado oficial de la UIF-ICD, UIF-018-2026, lo resume así:

> “Costa Rica publicó, el pasado 19 de junio de 2026, la Ley 10961 que corresponde a una reforma de la Ley 7786… se incorpora un marco regulatorio para los proveedores de servicios de activos virtuales, en cumplimiento de los estándares internacionales promovidos por el Grupo de Acción Financiera Internacional (GAFI)…”

Ver: <https://icd.go.cr/portalicd/images/docs/uif/doc_interes/acerca_uif/ActivosVirtuales.pdf>.

### 5.2.2 Definición de activo virtual y de PSAV

El artículo 15 quater define:

> “Activo virtual: es una representación digital de valor o fondo que se puede comercializar o transferir digitalmente y se puede utilizar para pagos o inversiones, sin que esto signifique que sean reconocidos como moneda de curso legal en el país o divisa por el Banco Central de Costa Rica, como autoridad competente en la materia.”

Y define PSAV como:

> “cualquier persona física o jurídica que, como negocio, realiza cualquiera de las siguientes actividades u operaciones para sí mismos o en nombre de un tercero, sea persona física o jurídica:
>
> i) Intercambio entre activos virtuales y monedas de curso legal o entre una o más formas de activos virtuales.
>
> ii) Transferencias de activos virtuales.
>
> iii) Custodia, depósito, administración o control, por cualquier medio, de activos virtuales.
>
> iv) Participación y provisión de servicios financieros relacionados con la emisión, comercialización, la oferta o venta de activos virtuales, a nombre propio o de clientes.”

Hay cuatro notas interpretativas cruciales:

1. **“Para sí mismos o en nombre de un tercero”.** No importa solo que la plataforma actúe para usuarios; también puede quedar atrapada si actúa para sí misma, por ejemplo, convirtiendo sus propios fees.
2. **“Como negocio”.** No es un uso personal ocasional; es una actividad empresarial.
3. **“Custodia, depósito, administración o control, por cualquier medio”.** La palabra “control” es amplia. No exige tener la llave completa; puede bastar la capacidad de firmar o de instruir la firma.
4. **“Transferencias de activos virtuales”.** El que ejecuta o transmite la transferencia, aunque sea por cuenta del usuario, puede quedar dentro.

### 5.2.3 Inscripción, no licencia

El artículo 15 quater dispone:

> “Para el cumplimiento de sus funciones, los proveedores de servicios de activos virtuales deberán inscribirse ante la Superintendencia General de Entidades Financieras (Sugef)… La inscripción ante la Superintendencia no representa una autorización de operación…”

Esto es fundamental: la inscripción PSAV **no es una licencia financiera**. No autoriza a captar, prestar, invertir, emitir valores, operar como banco ni ofrecer seguros. Solo permite que la SUGEF supervise el cumplimiento AML/CFT. La plataforma puede estar inscrita y, aun así, necesitar PSP, SUGEVAL, SUGES, municipal u otras autorizaciones.

### 5.2.4 Territorialidad

El artículo 15 quater faculta a la SUGEF a velar porque no operen en territorio costarricense “las personas físicas o jurídicas, cualquiera que sea su domicilio legal o lugar de operación” que realicen las actividades sin estar inscritas. Es decir, **una sociedad extranjera que sirve habitualmente a clientes en Costa Rica no queda fuera por su domicilio**. La SUGEF puede inspeccionar y sancionar.

Esto tiene una consecuencia práctica: si RentTrust constituye una sociedad en Delaware o Panamá y opera con clientes en Costa Rica, la SUGEF puede afirmar jurisdicción. Una estructura offshore no es un escudo regulatorio; solo agrega complejidad y riesgo de cumplimiento.

### 5.2.5 SUGEF 13-19: el reglamento que sí aplica a PSAV

El Acuerdo SUGEF 13-19, versión 7 del 11 de noviembre de 2026, se titula “Reglamento para la prevención del riesgo de legitimación de capitales, financiamiento al terrorismo y financiamiento a la proliferación de armas de destrucción masiva, aplicable a los sujetos obligados por los artículos 15, 15 bis y 15 quater de la ley 7786”. Ver: <https://www.sugef.fi.cr/normativa/normativa_vigente/SUGEF%2013-19%20(v7%2011%20de%20noviembre%20de%202026).pdf>.

Su artículo 2 dispone que aplica a los sujetos que realicen las actividades de los artículos 15, 15 bis y 15 quater. El artículo 5 exige que los PSAV consideren, entre otros factores:

- el tipo de activo virtual ofrecido o administrado;
- billeteras autoalojadas o no custodiadas;
- tecnologías, mecanismos o estructuras que dificulten la identificación del origen, destino o beneficiario;
- mecanismos que afecten la trazabilidad;
- direcciones o wallets en listas de organismos internacionales;
- direcciones vinculadas por autoridades a actividades ilícitas;
- activos robados, fraudes, ataques informáticos, extorsiones, financiamiento del terrorismo u otros delitos precedentes;
- plataformas que dificulten la trazabilidad.

El artículo 6 exige evaluar el riesgo antes de lanzar nuevos productos, servicios, canales o tecnologías, incluyendo los activos virtuales. El artículo 7 exige identificar y verificar a los clientes habituales y, para clientes ocasionales, cuando una operación única o un conjunto de operaciones iguale o supere **USD 1.000** en un mes calendario. El artículo 9 exige política “Conozca a su cliente”, debida diligencia simplificada o reforzada, y prohíbe clientes anónimos o con nombres ficticios. El artículo 10 exige asociar direcciones, cuentas o wallets a la identidad del cliente.

El artículo 20 bis exige registros completos de operaciones con activos virtuales, con:

- identificación del cliente y beneficiario final;
- fecha y hora;
- tipo de servicio;
- tipo de activo virtual;
- monto en activo y equivalente en USD;
- direcciones, cuentas, identificadores únicos de transacción;
- cualquier otra información que permita identificar origen, destino, naturaleza y propósito.

El artículo 21 bis implementa la “travel rule”: nombre del originador y beneficiario, número único de referencia, dirección, país, número de identificación, fecha y lugar de nacimiento para personas físicas, y cédula jurídica o identificador equivalente para personas jurídicas. Para transferencias inferiores a USD 1.000, al menos nombre y dirección/cuenta/wallet o número único de referencia. También exige procedimientos para transferencias hacia o desde wallets autoalojadas/no custodiadas, con criterios de aceptación, restricción, rechazo, suspensión, monitoreo o reporte.

El artículo 43 exige congelar o inmovilizar de inmediato los productos financieros, dinero, activos, activos virtuales y bienes de personas designadas por el Consejo de Seguridad de la ONU, y comunicar los resultados a la UIF dentro del plazo máximo de la Ley 7786 (24 horas). También exige monitoreo permanente de listas.

La disposición transitoria única de la versión 7 otorga a los PSAV **seis meses** para implementar y adecuar políticas, procedimientos, controles, sistemas de monitoreo y demás medidas, contados a partir del día siguiente a la entrada en vigor de la reforma. Si la reforma entró en vigor el 11 de noviembre de 2026, el plazo vencería alrededor del 12 de mayo de 2027. **NO VERIFICADO:** el PDF no indica el número de La Gaceta ni la fecha exacta de publicación; hay que confirmar con SUGEF.

### 5.2.6 SUGEF 11-18: el registro que no cubre PSAV

El Acuerdo SUGEF 11-18, versión 12 del 2 de noviembre de 2026, regula la inscripción y desinscripción de los sujetos de los artículos 15 y 15 bis, y el registro de OSFL. Ver: <https://www.sugef.fi.cr/normativa/normativa_vigente/ACUERDO%20SUGEF%2011-18%20(v12%202%20de%20noviembre%20de%202026).pdf>.

Su artículo 2 limita el alcance a los sujetos de los artículos 15 y 15 bis. Su artículo 4(d) incluye la “administración de recursos financieros, por medio de fideicomisos o de cualquier otro tipo de administración de recursos, efectuada por personas jurídicas que no sean intermediarios financieros”, pero excluye de la inscripción a “las personas jurídicas que actúen como fiduciarios de fideicomisos de garantía, testamentarios, custodia o tenencia de bienes”.

**No localicé un formulario o procedimiento de inscripción para el artículo 15 quater en SUGEF 11-18 ni en la página de “Sujetos Inscritos”.** La página de SUGEF solo muestra “Sujetos Inscritos Ley 7786 - (APNFDs)” y no una sección PSAV. Esto no significa que la obligación no exista: la ley es clara. Significa que el canal operativo está pendiente o no es público. Es un **bloqueante de implementación** y una pregunta obligatoria para counsel/SUGEF.

### 5.2.7 Aplicación actividad por actividad

| Actividad de RentTrust | ¿Encaja en la definición PSAV? | Evidencia | Conclusión |
|---|---|---|---|
| Guest fondea el escrow con USDC | “Transferencias de activos virtuales” (ii) | `fundEscrow`; el guest firma la transacción; la plataforma la construye y patrocina. | Alta probabilidad si la plataforma ejecuta o transmite la transferencia. |
| Escrow libera USDC al guest/host | “Transferencias” (ii) y “control” (iii) | `releaseFunds`; `signUserTransactionXdr` firma por host. | Alta probabilidad. |
| Plataforma custodia o controla wallets | “Custodia, depósito, administración o control” (iii) | Privy server-side signing; deterministic fallback. | **Muy alta** si la configuración permite firmar sin el usuario. |
| Plataforma cobra fee en USDC | “Intercambio” (i) solo si convierte; “transferencia” si mueve. | `platformAddress`; `TRUSTLESS_WORK_PLATFORM_FEE_BPS`. | Media; alta si convierte habitualmente a fiat. |
| Plataforma media disputas y split | “Control” (iii) y “transferencia” (ii) | `resolveDispute`; disputeResolver. | Alta si el mediador puede mover fondos. |
| Plataforma emite o vende un token de depósito | “Emisión, comercialización, oferta o venta” (iv) | No existe hoy. | No aplica; se activaría si se tokeniza. |
| Plataforma solo provee software y el usuario firma | Posible exclusión | No existe hoy: el servidor firma. | No defendible con el código actual. |

### 5.2.8 El problema de las wallets: “non-custodial” a nivel de contrato, custodial a nivel de firma

Trustless Work se describe como “Escrow-as-a-Service (EaaS) for stablecoin escrow. Build non-custodial flows…” y su documentación afirma: “We don’t hold your money—we hold the logic.” Ver: <https://docs.trustlesswork.com/trustless-work/introduction/readme.md> y <https://docs.trustlesswork.com/trustless-work/introduction/technology-overview.md>.

Eso es cierto para el contrato de escrow: los fondos están en el contrato Soroban, no en una cuenta de Trustless Work. Pero la misma documentación dice que el **Release Signer** es “The party that signs or triggers the release of funds” y que puede ser un “platform-controlled signer”. Es decir, el protocolo permite que la plataforma tenga control de liberación.

En RentTrust, el control es mayor:

- `ensureUserEmbeddedWallet` crea una wallet para el usuario.
- `signUserTransactionXdr` firma cualquier XDR con el `userId`, sin una segunda autenticación del usuario.
- `PrivyWalletProvider.signXdr` llama a `POST /wallets/stellar/sign-xdr` con autenticación básica de la app (app ID + app secret), no con una sesión del usuario.
- `DeterministicTestnetWalletProvider` deriva la llave de un secreto del servidor y firma con ella.
- `approveAndReleaseDeposit` firma la aprobación y la liberación con la wallet del host.
- `resolveDisputeSplit` usa el `disputeResolver` configurado, que puede ser la plataforma.

Privy advierte en sus propios términos:

> “Wallets provided by Privy are self-custodial… Privy does not store or have access to Wallets, private keys, or any assets held within the Wallets…”

pero también:

> “You may configure Server Wallets so that the root-of-trust sits with you (the Customer)… we cannot and do not guarantee that Delegated Actions or Server Wallets will be deemed self-custodial services as to you, the Customer, depending on your configuration of these systems.”

Ver: <https://www.privy.io/enterprise-terms-of-service> y <https://docs.privy.io/security/overview>.

**Conclusión:** la plataforma no es no custodial en el sentido jurídico relevante. Puede ser “no custodial” respecto del contrato de escrow, pero es “controladora” respecto de las wallets y de la firma. Bajo el artículo 15 quater (iii), eso es suficiente para discutir seriamente la calificación de PSAV. Bajo una ley de custodia de activos virtuales más estricta, podría ser custodia directa.

**Remediación mínima para defender “non-custodial”:**

1. El usuario debe tener una wallet con llave/passkey bajo su control; la plataforma no debe poder firmar sin su autorización.
2. El `releaseSigner` debe ser el host, un multisig host+guest, o un tercero independiente; no la plataforma.
3. El `disputeResolver` debe ser un tercero independiente o un multisig; no un empleado de la plataforma con llave unilateral.
4. El fee no debe convertirse automáticamente a fiat por la plataforma; si se convierte, debe hacerlo un PSP/VASP autorizado por cuenta del beneficiario.
5. El fallback determinístico debe estar prohibido en producción y debe fallar cerrado, no abrir una wallet custodial.

### 5.2.9 Testnet vs Mainnet

**Testnet:** el USDC de Testnet no tiene valor económico real y no es redimible. En principio, no hay “activo virtual” con valor o fondo, ni transferencia de valor real. Eso reduce el riesgo de PSAV/PSP. Pero:

- no hay una exención legal expresa para Testnet;
- si la plataforma permite comprar Testnet USDC con dinero real, o promete convertirlo, o lo usa para publicidad con valor, puede haber “valor”;
- las obligaciones de consumer/data siguen;
- la SUGEF podría mirar la estructura, no solo el activo, si hay clientes reales y un modelo de negocio listo para Mainnet.

**Mainnet:** el USDC es activo virtual, tiene valor, es transferible y es redimible por Circle (sujeto a sus términos). La plataforma ejecuta transferencias, controla firmas y cobra fees. El riesgo PSAV es alto.

**Recomendación:** no presentar Testnet como “producción” ni usar la etiqueta “non-custodial” en materiales públicos mientras el servidor pueda firmar. Si se lanza Mainnet, hacer un “go/no-go” legal específico con opinión de counsel y, idealmente, una consulta formal a SUGEF.

### 5.2.10 Stablecoins y USDC

USDC es un token emitido por Circle. Según los USDC Terms (actualizados al 15 de octubre de 2026):

- USDC es un “digital token” emitido por Circle;
- Circle lo describe como regulado en EE. UU. como una forma de “stored value or prepaid access” bajo leyes de money transmission;
- Circle puede “block” direcciones y “freeze” USDC asociado con actividad ilegal;
- no hay seguro de depósitos;
- las transacciones on-chain son irreversibles;
- Circle no garantiza el valor de 1 USD en plataformas de terceros.

Ver: <https://www.circle.com/legal/usdc-terms>.

**Implicación:** el USDC no es un depósito bancario ni un instrumento garantizado por el Estado costarricense. La plataforma debe revelar:

- riesgo de emisor (Circle);
- riesgo de bloqueo/congelamiento;
- riesgo de red (Stellar);
- riesgo de mercado si el USDC se negocia a descuento;
- riesgo de irreversibilidad;
- que no hay seguro de depósitos.

Si RentTrust emite su propio token, o un “recibo” de depósito tokenizado, o un stablecoin, eso activa el supuesto (iv) de PSAV y posiblemente la prohibición de emisión de dinero de la Ley 7558, art. 44. No hacerlo sin counsel.

### 5.2.11 Proyecto Fintech 24.429

El expediente 24.429, “Ley Marco Fintech”, aparece como **en trámite** en trackers legislativos al 2026. **NO VERIFICADO** en fuente oficial. No es ley vigente y no crea un sandbox ni una licencia aplicable hoy. Si se aprueba, podría cambiar el régimen de licencias y de servicios de pago. Monitorear, pero no diseñar el producto asumiendo que existirá.

---

## 5.3 AML/CFT, sanciones y reporte

### 5.3.1 La Ley 7786 y la Ley 8204

La Ley 7786, del 30 de abril de 1998, fue reformada integralmente por la Ley 8204, del 26 de diciembre de 2001, publicada en La Gaceta 8 del 11 de febrero de 2002. La SUGEF se refiere a ella como “Ley 8204” en su marco legal, pero el texto consolidado es la Ley 7786. No son dos leyes separadas: 8204 es la reforma integral.

El artículo 14 sujeta a las entidades reguladas por SUGEF, SUGEVAL, SUPEN y SUGESE. Los artículos 15, 15 bis y 15 quater extienden obligaciones a actividades no financieras y a PSAV. El artículo 15 quater es la base del régimen PSAV.

### 5.3.2 Obligaciones concretas si RentTrust es sujeto obligado

| Obligación | Base | Qué significa para RentTrust |
|---|---|---|
| Inscripción ante SUGEF | Ley 7786, art. 15 quater; SUGEF 13-19, art. 2 | Registro PSAV; no es licencia. |
| Oficial de cumplimiento o estructura diferenciada | Ley 7786, art. 15 quater; SUGEF 13-19, arts. 24-27 | Persona con funciones, requisitos e incompatibilidades; no puede ser un rol informal. |
| Evaluación de riesgo documentada | SUGEF 13-19, arts. 5-6 | Documento actualizado, con factores de activos virtuales, wallets no custodiadas, trazabilidad y nuevos productos. |
| Política “Conozca a su cliente” | SUGEF 13-19, arts. 7-13 | Identificar y verificar clientes habituales; ocasionales sobre USD 1.000/mes; beneficiario final; propósito; fuente de fondos. |
| PEP | SUGEF 13-19, art. 15 | Procedimiento, debida diligencia reforzada y aprobación de la alta administración. |
| Sanciones | SUGEF 13-19, arts. 17 y 43; Ley 7786, art. 33 bis | Screening al inicio y permanente; congelamiento inmediato de listas ONU; reporte UIF en 24 h; monitoreo de listas. |
| Monitoreo transaccional | SUGEF 13-19, arts. 23 y 36-37 | Reglas de riesgo, señales de alerta, revisión de inusuales, documentación. |
| Reporte de operaciones sospechosas | Ley 7786, art. 25; SUGEF 13-19, art. 23 | Reporte inmediato, confidencial, a la UIF-ICD; no tipping off; incluir intentos. |
| Registro de operaciones | SUGEF 13-19, arts. 20 bis y 21 bis | Datos completos, trazabilidad, travel rule, disponibilidad para autoridades. |
| Conservación | Ley 7786, art. 22; SUGEF 13-19, art. 13 | Cinco años desde la finalización de la transacción; información y respaldos disponibles. |
| Operaciones en efectivo | Ley 7786, arts. 20-21 | Formulario para ingreso/egreso de efectivo igual o superior a USD 10.000. |
| Capacitación | SUGEF 13-19, arts. 33-34 | Programa anual, incluyendo oficial de cumplimiento. |
| Auditoría | SUGEF 13-19, arts. 28-31 | Auditoría interna y externa sobre prevención. |
| Manual | SUGEF 13-19, art. 32 | Manual de prevención, aprobado y actualizado. |
| Conozca a su personal | SUGEF 13-19, art. 35 | Debida diligencia de empleados, socios y beneficiarios finales. |
| Nuevas tecnologías | SUGEF 13-19, art. 6 | Evaluación previa al lanzamiento de productos, canales o tecnologías. |

### 5.3.3 Sanciones y congelamiento

El artículo 33 bis de la Ley 7786 obliga a:

- recibir las listas del Consejo de Seguridad de la ONU (resoluciones 1267, 1989, 1988, 2253, 1718, 1737 y 1373);
- congelar o inmovilizar de inmediato, sin notificación ni audiencia previa, todos los productos financieros, dinero, activos y bienes;
- comunicar los resultados a la UIF dentro de 24 horas;
- mantener monitoreo permanente de listas.

El artículo 43 de SUGEF 13-19 reproduce esa obligación para los sujetos obligados, incluyendo activos virtuales.

**Esto choca con el auto-release.** El cron `/api/cron/auto-release` libera depósitos cada 15 minutos. Si una dirección está en una lista, o si hay una investigación, el auto-release no debe ejecutarse. Se necesita un estado de “hold” y una verificación pre-release.

### 5.3.4 Sanciones de la Ley 7786

El artículo 81 establece:

- multa del 5% al 50% del monto total de la transacción por no registrar operaciones iguales o superiores a USD 10.000, o por no registrar operaciones múltiples;
- multa de 2 a 100 salarios base por incumplir identificación, debida diligencia, registros, PEP, nuevas tecnologías, dependencia de terceros, controles internos, países de riesgo, reporte de operaciones sospechosas, confidencialidad, programas de cumplimiento, o por negarse a inscribirse;
- para entidades del artículo 14, multa del 0,5% al 2% del patrimonio en varios supuestos.

No es un régimen simbólico. La multa por no inscribirse o por fallar en KYC/reporte puede ser significativa, y las sanciones firmes se publican.

### 5.3.5 PEP y beneficiario final

SUGEF 13-19, art. 3(f), define beneficiario final como la persona física que finalmente posee o controla al cliente, o en cuyo nombre se realiza la transacción, incluyendo estructuras jurídicas y fideicomisos. El artículo 15 exige identificar PEP y aplicar debida diligencia reforzada; la alta administración debe aprobar el inicio y la continuidad.

**Aplicación:** si un host es una sociedad, RentTrust debe identificar al beneficiario final, no solo al representante legal. Si un guest paga desde una wallet de un tercero, debe entender quién es el titular real. Si un host es PEP, debe escalar y aprobar. Hoy no hay campos para eso.

### 5.3.6 Travel rule

La “travel rule” de SUGEF 13-19, art. 21 bis, exige obtener, registrar, conservar, intercambiar y transmitir información del originador y beneficiario. Para transferencias inferiores a USD 1.000, al menos nombre y dirección/cuenta/wallet o número único de referencia. Para transferencias iguales o superiores, la información completa.

**Aplicación:** el escrow de RentTrust no es una transferencia directa entre dos VASPs, pero si el guest fondea desde un exchange o wallet custodiada, y el host recibe en un exchange, esas contrapartes pueden requerir datos. La plataforma debe definir:

- quién es el originador y beneficiario en cada tramo;
- qué datos se capturan;
- cómo se transmiten al PSP/anchor;
- qué se hace si la información es incompleta;
- cómo se gestionan wallets autoalojadas.

Hoy no hay integración de travel rule.

### 5.3.7 Sanciones internacionales: ONU, OFAC y FATF

- **ONU:** la lista consolidada del Consejo de Seguridad es la fuente vinculante para Costa Rica. Ver: <https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list>.
- **OFAC:** las sanciones de EE. UU. aplican a “U.S. persons” y a transacciones con nexo estadounidense. Si RentTrust usa dólares, bancos corresponsales, proveedores estadounidenses o clientes en EE. UU., debe evaluar OFAC. Ver: <https://ofac.treasury.gov/sanctions-programs-and-country-information>.
- **FATF:** la Recomendación 15 (activos virtuales) y la 16 (travel rule) son el estándar internacional que la Ley 10961 busca implementar. Ver: <https://www.fatf-gafi.org/en/topics/virtual-assets.html>. La UIF-ICD confirma que Costa Rica está en evaluación mutua del GAFILAT y que la Recomendación 15 estaba calificada como no cumplida antes de la reforma.

**No confundir:** el hecho de que OFAC no sea “ley costarricense” no significa que no importe. Un banco corresponsal puede bloquear o cerrar cuentas; un PSP puede rechazar la relación; un proveedor puede congelar USDC. La política de sanciones debe cubrir ONU + OFAC + listas de la UE/Reino Unido si hay clientes allí, y listas locales si existen.

### 5.3.8 Retención y evidencia

La Ley 7786, art. 22, exige conservar documentos, comunicaciones electrónicas y cualquier medio de prueba por **cinco años** desde la finalización de la transacción. SUGEF 13-19, art. 13, remite a ese plazo y exige confidencialidad conforme a la Ley 8968.

**Problema en el repo:** `DepositRequest` tiene `onDelete: Cascade` hacia `EvidenceFile`, `ClaimDispute` y `AuditEvent`. Si se borra un depósito, se borran evidencias y auditoría. Eso es incompatible con un legal hold y con la retención AML. Además, `AuditEvent` no es inmutable: Prisma permite update/delete. No hay hash chain, WORM, sellado temporal ni control de acceso separado.

**Remediación:**

- separar tablas de retención legal (KYC, transacciones, screening, STR, congelamientos) de las tablas operativas;
- prohibir borrado físico de registros AML; usar borrado lógico con retención;
- agregar `legalHold`, `retentionUntil`, `deletionReason`;
- hash chain o firma de auditoría;
- backup y restore probados;
- control de acceso por rol y principio de menor privilegio;
- registro de accesos a evidencia.

---

## 5.4 SUGEVAL y valores

La Ley 7732, Ley Reguladora del Mercado de Valores, art. 2, define:

> “Para efectos de la presente ley será valor todo derecho de naturaleza patrimonial susceptible de ser transado en el mercado de valores, que tenga por objeto o efecto obtener recursos del público.”

Y dispone que solo los sujetos autorizados por SUGEVAL pueden hacer oferta pública de valores o prestar servicios de intermediación.

**Aplicación:** un depósito de garantía reembolsable no es un valor. El guest no está invirtiendo para obtener un rendimiento; está dando una garantía. El fee de la plataforma no es un valor. El escrow no es un fondo de inversión.

**Pero:** si RentTrust:

- emite un token que representa el depósito y lo comercializa;
- promete rendimiento, interés o participación en ganancias;
- permite negociar el token en un mercado secundario;
- convierte el depósito en un instrumento de inversión;

puede haber valores y oferta pública. En ese caso, SUGEVAL y la Ley 7732 aplican, además del régimen PSAV. No hacerlo sin counsel.

---

## 5.5 Seguros, fideicomiso y crédito

### 5.5.1 Seguros

La Ley 8653, Ley Reguladora del Mercado de Seguros, art. 2, define la actividad aseguradora como:

> “aceptar, a cambio de una prima, la transferencia de riesgos asegurables a los que estén expuestas terceras personas, con el fin de dispersar en un colectivo la carga económica que pueda generar su ocurrencia.”

Solo las entidades autorizadas por la SUGESE pueden desarrollarla. La Ley 8956, Ley Reguladora del Contrato de Seguros, regula el contrato.

**Aplicación:** el escrow de garantía no es un seguro: no hay prima, no hay transferencia de riesgo a un asegurador, no hay colectivo. Pero si RentTrust comercializa “protección”, “garantía de devolución”, “seguro de depósito” o “cobertura de daños” como un producto independiente, puede parecer seguro o intermediación de seguros. Evitar esos términos y no prometer cobertura que la plataforma no puede pagar.

### 5.5.2 Fideicomiso

El Código de Comercio, art. 633, dispone:

> “Por medio del fideicomiso el fideicomitente trasmite al fiduciario la propiedad de bienes o derechos; el fiduciario queda obligado a emplearlos para la realización de fines lícitos y predeterminados en el acto constitutivo.”

**Aplicación:** en RentTrust no hay transmisión de propiedad a un fiduciario. El guest no transfiere la propiedad de los USDC a la plataforma; los fondos van a un contrato inteligente. La plataforma no es fiduciaria. Por eso, el escrow no es un fideicomiso.

**Pero:** una estructura alternativa podría usar un fideicomiso costarricense con un fiduciario autorizado. En ese caso, el fiduciario sería el titular legal de los bienes y tendría obligaciones propias. La plataforma podría ser solo proveedor de software. Esto puede reducir el riesgo PSAV/PSP, pero agrega costos, requisitos de fiduciario y supervisión. Es una opción para counsel, no una conclusión.

**Exclusión de SUGEF 11-18:** el artículo 4(d) excluye de la inscripción AML a “las personas jurídicas que actúen como fiduciarios de fideicomisos de garantía, testamentarios, custodia o tenencia de bienes”. Eso sugiere que un fiduciario de garantía/custodia no es APNFD por ese solo hecho. Pero la plataforma tecnológica no es el fiduciario; la exclusión no la cubre automáticamente. Y si el fiduciario administra activos virtuales, el artículo 15 quater lo alcanza expresamente: “Cuando quienes realicen las actividades designadas en el artículo 15, inciso d), y el artículo 15 bis, inciso f), administren fideicomisos que incluyan activos virtuales, estarán sujetos a la regulación y supervisión establecida en este artículo.”

### 5.5.3 Crédito

No hay crédito en el modelo actual: el guest paga una garantía, no recibe financiamiento. Si RentTrust permite pagar el depósito en cuotas, adelanta el depósito, o financia al guest, puede entrar en el régimen de crédito y de intermediación financiera. No hacerlo sin counsel.

---

## 5.6 Contratos con proveedores, smart contracts y continuidad

### 5.6.1 Trustless Work

**Qué es:** infraestructura de escrow no custodial en Stellar/Soroban. El contrato guarda los fondos y ejecuta reglas de liberación. La plataforma asigna roles y llama a la API.

**Riesgos:**

- **Roles mal configurados:** si el `releaseSigner` es la plataforma o una llave comprometida, hay control y riesgo de pérdida.
- **Dispute resolver unilateral:** si el mediador es un empleado con una sola llave, hay riesgo de fraude, error o coacción.
- **Upgrade/admin keys:** si el contrato es actualizable, quién puede cambiar las reglas? No está documentado en el repo.
- **Fees:** el `platformAddress` y el `platformFeeBps` deben estar limitados y auditados.
- **Auditoría:** no hay evidencia de auditoría del contrato o de la integración.
- **ToS:** no localicé términos de servicio públicos de Trustless Work. Eso deja sin resolver ley aplicable, SLA, indemnidad, límite de responsabilidad, cambios de API, terminación y tratamiento de datos.
- **Continuidad:** si Trustless Work deja de operar, ¿cómo se liberan los fondos? ¿El contrato queda inmutable? ¿Hay un fallback?

**Acción:** contrato escrito con Trustless Work o su entidad operadora, con SLA, auditoría, continuidad, propiedad de la integración, indemnidad, ley aplicable, resolución de disputas y salida. Si no hay ToS, no lanzar Mainnet sin una opinión legal y un plan de contingencia.

### 5.6.2 Privy

**Qué es:** proveedor de wallets embebidas. Privy describe sus wallets como no custodiales, pero permite “Server Wallets” y “Delegated Actions” donde el root-of-trust puede estar en el cliente.

**Riesgos:**

- **Configuración custodial:** si RentTrust puede firmar sin el usuario, la wallet es controlada por la plataforma.
- **Ley aplicable:** los términos de Privy se rigen por ley de Nueva York y limitan la responsabilidad a los fees pagados en 12 meses. Eso puede ser insuficiente frente a pérdidas de usuarios.
- **Datos:** Privy procesa datos de usuarios; se necesita DPA y cláusulas de transferencia internacional.
- **Recuperación:** si el usuario pierde acceso, ¿quién puede recuperar? ¿Privy? ¿RentTrust? Los términos dicen que Privy no puede recuperar credenciales, salvo el shard.
- **Incidentes:** obligación de notificar, cooperar y preservar evidencia.
- **Terminación:** exportación de wallets, recuperación y transición.

**Acción:** revisar la configuración de Privy con counsel técnico; documentar si es self-custodial o server wallet; obtener DPA; alinear los términos con la disclosure al usuario; eliminar la firma server-side si se quiere sostener “non-custodial”.

### 5.6.3 Anchors y PSP

**Qué son:** el anchor convierte fiat a USDC y viceversa; el PSP opera la cuenta CAR y la conexión SINPE. Pueden ser el mismo grupo o distintos.

**Riesgos:**

- **Licencia:** el anchor debe ser PSP autorizado por BCCR y estar inscrito en SUGEF por 15/15bis, además de PSAV si maneja activos virtuales.
- **KYC:** el anchor puede hacer KYC, pero RentTrust no puede delegar toda su obligación si es sujeto obligado. La responsabilidad es indelegable (SUGEF 13-19, art. 39).
- **Travel rule:** quién transmite los datos del originador/beneficiario.
- **Settlement:** cuándo se considera finalizado el pago; qué pasa si el fiat se devuelve o se chargeback.
- **Sanciones:** quién congela, quién reporta, qué pasa si el anchor bloquea una cuenta.
- **Datos:** quién es responsable, quién es encargado, transferencia internacional.
- **Continuidad:** si el anchor cae, ¿hay otro? ¿los fondos están segregados?
- **Contrato:** ley aplicable, jurisdicción, indemnidad, auditoría, SLA, terminación, salida.

### 5.6.4 Procesadores de tarjeta

**Riesgos:**

- **PCI DSS:** el procesador debe ser PCI DSS; RentTrust no debe almacenar PAN/CVV.
- **Merchant of record:** si el procesador es el merchant of record, puede asumir chargebacks y obligaciones de consumo; si no, RentTrust los asume.
- **Chargebacks:** el depósito puede ser revertido; el escrow puede quedar sin fondos.
- **Prohibited businesses:** los procesadores suelen prohibir ciertas actividades; hay que revisar el contrato.
- **Reservas:** el procesador puede retener un porcentaje; eso afecta la liquidez del escrow.
- **KYC:** el procesador puede hacer KYC del merchant, no del guest; RentTrust sigue siendo responsable de su KYC.
- **Sanciones:** el procesador puede bloquear transacciones; coordinación.

### 5.6.5 Circle y USDC

**Riesgos:**

- **Freeze/blocklist:** Circle puede bloquear direcciones y congelar USDC.
- **No seguro de depósitos:** el USDC no está cubierto por el FGD costarricense ni por la FDIC.
- **Irreversibilidad:** una transferencia errónea no se puede deshacer.
- **Red:** Stellar puede tener congestión, upgrades o problemas de secuencia.
- **Emisor:** si Circle cambia términos, migra de red o suspende redenciones, el valor puede verse afectado.

**Acción:** disclosure claro; monitoreo de direcciones bloqueadas; plan de contingencia; no prometer paridad 1:1 como garantía legal.

### 5.6.6 R2/S3 y Resend

**R2/S3:** almacena evidencia. Para AML, debe permitir retención de 5 años, legal hold, cifrado, control de acceso, auditoría de accesos, backup y borrado seguro. El contrato debe incluir DPA, subprocesadores, transferencia internacional, notificación de incidentes y SLA.

**Resend:** envía notificaciones. Debe incluir DPA, retención, subprocesadores y no usar los datos para fines propios. No es un proveedor financiero, pero es parte del mapa de datos y de continuidad.

### 5.6.7 Smart contracts: matriz de riesgos

| Riesgo | Descripción | Mitigación |
|---|---|---|
| Configuración de roles | `releaseSigner` o `disputeResolver` con la llave equivocada. | Revisión de roles, pruebas, timelock, multisig, auditoría. |
| Llave única | Una sola llave puede liberar o resolver. | Multisig 2-de-3, HSM, separación de deberes. |
| Upgrade/admin | El contrato puede cambiarse sin consentimiento. | Timelock, gobernanza, disclosure, auditoría. |
| Oráculo/tiempo | El auto-release depende del reloj del servidor. | Fuente de tiempo confiable, ventana de disputa, hold. |
| Freeze del emisor | Circle bloquea una dirección. | Monitoreo, reemplazo de wallet, comunicación. |
| Congestión de red | La transacción se retrasa. | Fee bump, reintentos, estado “pending”, SLA. |
| Bug/exploit | Pérdida de fondos. | Auditoría, bug bounty, límites, pausa, seguro. |
| Pérdida de llave | Fondos inaccesibles. | Recuperación social, backup, multisig, herencia. |
| Insider | Empleado malicioso. | Separación de deberes, logs, monitoreo, background checks. |
| Continuidad | Proveedor desaparece. | Contrato, escrow alternativo, runbook, datos exportables. |

### 5.6.8 Cláusulas contractuales mínimas

- Ley aplicable y jurisdicción: Costa Rica, con arbitraje en CR o tribunales CR; evitar que todo se resuelva en NY/Delaware.
- SLA y disponibilidad; créditos; plan de continuidad.
- Seguridad de la información; notificación de incidentes en 24-72 h.
- DPA y transferencia internacional; subprocesadores.
- Auditoría y acceso a registros.
- Indemnidad recíproca; límite de responsabilidad razonable; seguro.
- Propiedad intelectual y licencia del software.
- Confidencialidad.
- Terminación y salida; exportación de datos; recuperación de wallets; wind-down del escrow.
- Cumplimiento regulatorio; cooperación con SUGEF/BCCR/UIF.
- Sanciones; derecho a suspender/bloquear.
- Prohibición de subcontratar sin consentimiento.
- Resolución de disputas y escalamiento.
- Force majeure específico para blockchain.

---

## 5.7 Responsabilidad civil y penal

### 5.7.1 Responsabilidad civil

El Código Civil, art. 1045, dispone:

> “Todo aquel que por dolo, falta, negligencia o imprudencia, causa a otro un daño, está obligado a repararlo junto con los perjuicios.”

**Aplicación:** si un bug, una mala configuración de roles, una llave comprometida o una liberación errónea causa pérdida a un guest o host, la plataforma puede responder por culpa o negligencia. El contrato puede limitar la responsabilidad entre partes sofisticadas, pero no puede excluir la culpa grave ni los derechos imperativos del consumidor. La plataforma debe tener:

- seguro de responsabilidad civil/cyber/E&O;
- límites de responsabilidad coherentes con el riesgo;
- indemnidad de proveedores;
- evidencia de auditoría y runbooks;
- política de compensación por errores.

### 5.7.2 Responsabilidad penal

- **Intermediación financiera no autorizada:** Ley 7558, art. 157, 3-6 años.
- **Legitimación de capitales:** Ley 7786, Título IV; penas graves.
- **Financiamiento al terrorismo:** Ley 7786 y Ley 8719.
- **Falsedad de documentos:** Código Penal, si se falsifican comprobantes o KYC.
- **Apropiación indebida:** si la plataforma usa fondos del escrow.
- **Estafa:** si se promete un producto que no existe o se oculta el riesgo.

No soy abogado penalista; counsel debe evaluar el dolo y la culpa, pero el diseño debe evitar cualquier uso de fondos de terceros.

---

## 6. Obligaciones y acciones por actor

| Actor | Obligación | Base | Acción concreta | Archivo/feature |
|---|---|---|---|---|
| Plataforma | Inscribirse como PSAV si califica | Ley 7786, art. 15 quater | Consulta formal a SUGEF; preparar expediente; designar responsable. | Nuevo módulo compliance |
| Plataforma | Programa AML/CFT | SUGEF 13-19 | Política, manual, riesgo, KYC, PEP, sanciones, monitoreo, STR, auditoría, capacitación. | Nuevo módulo compliance |
| Plataforma | No custodiar fiat | BCCR RSP, arts. 7, 445-447 | Usar PSP/CAR; settlement directo; prohibir cuentas puente. | `server/payments/rail-provider.ts` |
| Plataforma | Verificar PSP/anchor | BCCR RSP, art. 7 | Diligencia documental: autorización BCCR, inscripción SUGEF, seguros, auditoría. | Contratos |
| Plataforma | No cambiar divisas sin autorización | Ley 7558, art. 86 | Dejar la conversión al PSP/anchor; no operar mesa de cambio. | `rail-provider.ts` |
| Plataforma | No intermediar financieramente | Ley 7558, art. 116 | No prestar, invertir, pagar intereses ni mezclar fondos. | `server/deposits/*` |
| Plataforma | Sanciones y congelamiento | Ley 7786, art. 33 bis; SUGEF 13-19, art. 43 | Screening, hold, freeze, reporte 24 h. | Nuevo módulo sanctions |
| Plataforma | Travel rule | SUGEF 13-19, art. 21 bis | Captura y transmisión de datos; procedimientos para wallets no custodiadas. | Nuevo módulo travel rule |
| Plataforma | Retención 5 años | Ley 7786, art. 22 | Legal hold; evitar cascade delete; auditoría inmutable. | `prisma/schema.prisma` |
| Plataforma | Disclosure de riesgo | Ley 7786; Ley 7732; contratos | Términos cripto, custodia, USDC, freeze, no seguro, fees, sanciones. | `app/legal/terms/page.tsx`, `lib/legal-cr.ts` |
| Host | KYC y beneficiario final | SUGEF 13-19 | Si es sociedad, identificar beneficiario final; si es PEP, escalar. | Onboarding host |
| Host | Obligaciones fiscales y municipales | Fuera de alcance | Factura, patente, ICT. | Otro memo |
| Guest | KYC y origen de fondos | SUGEF 13-19 | Identidad, wallet, país, propósito, PEP/sanción. | Onboarding guest |
| Guest | No usar wallets de terceros sin explicación | SUGEF 13-19, art. 21 bis | Declaración de titularidad; análisis de riesgo. | Flujo de funding |
| PSP/anchor | Autorización BCCR y SUGEF | BCCR RSP, art. 7 | Acreditar licencia; contrato; SLA; reporte. | Contrato |
| PSP/anchor | CAR y 100% liquidez | BCCR RSP, arts. 445-447 | Cuentas SINPE, PUC, no inversión, no interés. | Contrato |
| PSP/anchor | KYC/AML/travel rule | Ley 7786; SUGEF 13-19 | Delimitar responsabilidades; no delegar toda la obligación. | Contrato |
| Trustless Work | Seguridad y continuidad del contrato | Contractual | Auditoría, SLA, roles, upgrade, incidentes. | Contrato/API |
| Privy | Custodia/configuración de wallet | Contractual | DPA, seguridad, recuperación, ley aplicable. | Contrato/API |
| Procesador de tarjeta | PCI DSS, chargebacks | RSTP; PCI | SAQ, contrato, reserves, prohibited business. | Contrato |
| R2/S3 | Retención y seguridad | Contractual | DPA, legal hold, cifrado, backups. | `server/storage/presigned-s3.ts` |
| Resend | Email y datos | Contractual | DPA, retención, subprocesadores. | `server/notifications/*` |

---

## 7. Bloqueos y checklist de lanzamiento

### 7.1 Antes de Testnet

Testnet no debería requerir licencia financiera si no hay valor real, pero sí requiere:

- [ ] Términos que digan claramente “Testnet, sin valor real, no es un depósito bancario, no es un producto de inversión”.
- [ ] No usar “non-custodial”, “regulated”, “insured” o “guaranteed” sin sustento.
- [ ] No permitir compra de Testnet USDC con dinero real ni prometer conversión.
- [ ] Política de datos y contratos con R2/S3/Resend/Privy.
- [ ] Registro de consentimiento y versión de términos.
- [ ] Plan de incidentes y contacto de seguridad.
- [ ] No usar datos de producción reales sin base legal.

### 7.2 Antes de Mainnet

- [ ] Opinión de counsel sobre calificación PSAV.
- [ ] Consulta formal a SUGEF sobre inscripción 15 quater y procedimiento.
- [ ] Registro PSAV si aplica.
- [ ] Programa AML/CFT completo y oficial de cumplimiento.
- [ ] KYC, PEP, beneficiario final, sanciones, monitoreo, STR, travel rule.
- [ ] Congelamiento y hold; auto-release bloqueado por screening.
- [ ] Retención 5 años y legal hold; auditoría inmutable.
- [ ] Wallet user-controlled o decisión consciente de ser custodial y registrarse.
- [ ] ReleaseSigner y disputeResolver independientes o multisig.
- [ ] Contratos con Trustless Work, Privy, Circle, R2/S3, Resend.
- [ ] Seguro cyber/E&O/crime.
- [ ] Términos y disclosures cripto.
- [ ] Plan de continuidad y recuperación.
- [ ] Auditoría de seguridad y del contrato.
- [ ] Pruebas de cumplimiento y simulación de sanciones.

### 7.3 Antes de fiat

- [ ] PSP costarricense autorizado por BCCR.
- [ ] Inscripción SUGEF 15/15bis del PSP.
- [ ] CAR y 100% liquidez; PUC; no interés; no inversión.
- [ ] Settlement directo; prohibición de cuentas puente.
- [ ] Contrato de merchant of record o adquirente; chargebacks.
- [ ] PCI DSS; no almacenar PAN.
- [ ] KYC del PSP y del guest; asignación de responsabilidades.
- [ ] Travel rule y sanciones.
- [ ] Divisa: la conversión la hace el PSP/anchor, no la plataforma.
- [ ] Disclosure de comisiones y tipo de cambio.

### 7.4 Antes de publicidad

- [ ] Revisión legal de todos los claims: “non-custodial”, “seguro”, “garantizado”, “regulado”, “sin riesgo”, “depósito”.
- [ ] No usar el logo de SUGEF/BCCR/Trustless Work/Privy como si fueran endorsement.
- [ ] Incluir disclaimer de riesgos y de que USDC no es moneda de curso legal.
- [ ] Incluir que la inscripción PSAV no es una licencia.
- [ ] Incluir que el escrow no es un depósito bancario ni un seguro.
- [ ] Incluir que Circle puede congelar USDC.

---

## 8. Correcciones al `docs/legal-compliance-cr.md` actual

| Texto actual | Problema | Corrección propuesta | Fuente |
|---|---|---|---|
| “## 1. SUGEF & Financial Regulation (Ley N.º 7786)” | Confunde la Ley 7786 (AML/CFT) con la ley orgánica de SUGEF/intermediación. | “SUGEF/BCCR: Ley 7558, Ley 1644, Ley 5044, Ley 7732; AML/CFT: Ley 7786 (reformada por Ley 8204 y Ley 10961).” | SUGEF Marco Legal; Ley 7558. |
| “Confirm non-custodial / escrow architecture review with local counsel (PSAV / Ley 7786 scope).” | La frase “non-custodial” no es un hecho jurídico; el código firma por el usuario. | “Confirm custody/control classification under Ley 10961 art. 15 quater; document wallet signing model; obtain SUGEF registration opinion.” | Ley 10961, art. 15 quater; Privy/Repo. |
| “Verify SINPE Móvil and card payment processor (on/off-ramp) holds active local registration and AML/KYC controls.” | “SINPE Móvil” no es una licencia; el requisito es PSP/CAR y registro BCCR. | “Verify PSP is a Costa Rican legal entity authorized by BCCR under RSP art. 7, registered with SUGEF under arts. 15/15bis, and, if cards, registered under RSTP art. 39.” | BCCR RSP; RSTP. |
| “Enforce per-transaction and monthly volume thresholds aligned with Costa Rica compliance tiers.” | No existen “tiers” genéricos; hay umbrales concretos. | “PSAV occasional client/travel rule: USD 1,000/month; cash reporting: USD 10,000; no general monthly volume license threshold.” | SUGEF 13-19, arts. 7, 20 bis, 21 bis; Ley 7786, art. 20. |
| “Keep security deposits segregated as Garantía en custodia (exenta de IVA)” | Es una conclusión tributaria no verificada en este memo. | “Do not assert IVA exemption without a tax opinion; label as ‘depósito en garantía reembolsable’ and obtain Hacienda/counsel confirmation.” | Fuera de alcance; ver memo tributario. |
| “Validate property stays are short-term / tourist lodging with fixed check-in and check-out dates (Ley N.º 7527 exclusion).” | La exclusión de la Ley 7527 es un tema de arrendamiento, no financiero; no verificada aquí. | “Defer to hospitality/lease memo; do not rely on the exclusion for financial classification.” | Fuera de alcance. |
| “Publish clear Spanish terms at /legal/terms covering Ley N.º 7472 transparency and Ley N.º 8968 data handling.” | Faltan disclosures cripto, custodia, USDC, sanciones, PSP, riesgo y fees. | “Add crypto/escrow risk disclosure, custody model, USDC freeze/no insurance, PSP/CAR, sanctions, complaints.” | Ley 10961; Circle Terms; Privy Terms. |
| No mention of Ley 10961, SUGEF 13-19, BCCR RSP/RSTP, OFAC/UN, travel rule, CAR, wallet custody. | Omisiones críticas. | Agregar secciones y responsables. | Ver matriz. |

### 8.1 Trampas de citación

- **“Ley General de Entidades Financieras”**: no existe con ese título en Costa Rica. Usar Ley 7558 + Ley 1644 + Ley 5044 + Ley 7732.
- **“Ley 7786” vs “Ley 8204”**: 8204 es la reforma integral de 7786, no una ley separada. La SUGEF cita 8204; el texto consolidado es 7786.
- **“UIA”**: la unidad actual es la **UIF** (Unidad de Inteligencia Financiera) del ICD. “UIA” es una denominación histórica.
- **“PSAV license”**: no existe una licencia general; la inscripción no es autorización de operación.
- **“Ley 9445”**: es una ley de desafectación de inmuebles en Corredores (2017), no una ley financiera. Si aparece citada, es un error.
- **“Non-custodial”**: el contrato de escrow puede ser no custodial; la wallet/firma puede no serlo. No usar la etiqueta sin describir la configuración.
- **“SINPE Móvil”**: es un servicio del SINPE, no una licencia. El requisito es PSP/CAR.
- **“Depósito exento de IVA”**: no verificado; no afirmar sin dictamen tributario.

---

## 9. Preguntas para abogado y hechos faltantes

### 9.1 Clasificación y licencias

1. ¿RentTrust califica como PSAV por (i) transferencias, (ii) control de wallets, (iii) intercambio de fees, o (iv) varias? ¿Cuál es el análisis artículo por artículo?
2. Si la plataforma solo provee software y el usuario firma con su propia wallet/passkey, ¿se puede evitar la calificación PSAV? ¿Qué grado de control debe tener el usuario?
3. ¿La inscripción PSAV está disponible hoy? ¿Qué formulario, documentación, plazo y costo aplican? ¿SUGEF 11-18 se reformará para 15 quater?
4. ¿Se requiere inscripción separada bajo el artículo 15(d) (administración de recursos) además de 15 quater? ¿Cómo evitar doble registro?
5. ¿La plataforma necesita autorización de PSP del BCCR si solo usa un PSP/anchor? ¿Qué actos exactos la convierten en PSP?
6. ¿Un anchor extranjero puede operar con clientes costarricenses si no toca SINPE? ¿Qué licencia local necesita?
7. ¿La plataforma necesita licencia municipal de patente por la actividad de intermediación/tecnología? (fuera de alcance, pero coordinar).
8. ¿La estructura de fiduciary/escrow agent costarricense reduce el riesgo PSAV/PSP? ¿Qué fiduciario está autorizado y cómo se supervisa?

### 9.2 Custodia y smart contracts

9. ¿La capacidad de firmar XDR por el usuario, sin su presencia, es “control” bajo el artículo 15 quater (iii)? ¿Cambia si la llave está shardeada en Privy?
10. ¿El `releaseSigner` puede ser la plataforma sin ser custodio? ¿Y el `disputeResolver`?
11. ¿El contrato de Trustless Work es “no custodial” bajo ley costarricense? ¿Qué naturaleza jurídica tiene: depósito, mandato, escrow atípico?
12. ¿Quién responde si un bug del smart contract, una actualización o un freeze de Circle causa pérdida?
13. ¿Se puede usar un multisig 2-de-3 con host, guest y mediador? ¿Cómo se documenta?
14. ¿Qué ley aplicable y jurisdicción deben tener los contratos con Trustless Work, Privy y Circle?

### 9.3 AML/CFT y sanciones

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

### 9.4 Fiat, PSP y tarjetas

25. ¿El PSP puede recibir fiat del guest y entregar USDC directo a la wallet del guest, sin que RentTrust toque fiat? ¿Qué contrato se necesita?
26. ¿El procesador de tarjeta puede ser extranjero? ¿Debe registrarse en BCCR bajo RSTP art. 39?
27. ¿RentTrust es “afiliado” o “proveedor de servicio” bajo RSTP/Ley 9831? ¿Quién paga las comisiones?
28. ¿Se puede usar un “merchant of record” para desplazar la custodia y el chargeback? ¿Cómo se documenta?
29. ¿Qué disclosure de tipo de cambio y comisiones se exige?

### 9.5 Hechos faltantes

- Entidad legal costarricense, socios, beneficiarios finales, domicilio.
- Licencias o registros existentes (SUGEF, BCCR, municipal).
- Contratos con Trustless Work, Privy, anchors, PSP, procesador de tarjetas, R2/S3, Resend.
- Política de KYC/AML, oficial de cumplimiento, auditoría, seguro.
- Volumen esperado, ticket promedio, número de hosts/guests, países.
- Fecha de Mainnet, plan de conversión de fees, uso de fiat.
- Si se emitirá algún token, recibo, saldo o yield.
- Si se aceptarán clientes de EE. UU., UE, Reino Unido u otras jurisdicciones.
- Si se usarán datos reales en Testnet.
- Si se contratará un proveedor de screening/travel rule.

---

## 10. Fuentes oficiales y consultadas

**Fecha de consulta:** 6 de diciembre de 2026, salvo indicación.

| # | Norma / documento | Autoridad | Fecha / estado | URL | Nota |
|---|---|---|---|---|---|
| 1 | Ley 7558, Ley Orgánica del BCCR | Asamblea / BCCR | 03-11-1995; vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40928> | Texto verificado vía espejo LANX; SCIJ no respondió. |
| 2 | Ley 1644, Ley Orgánica del Sistema Bancario Nacional | Asamblea / SUGEF | 27-09-1953; vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=9925> | SUGEF la lista en su marco legal. |
| 3 | Ley 5044, empresas financieras no bancarias | Asamblea / SUGEF | 22-09-1972; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | Listada por SUGEF. |
| 4 | Ley 7391, intermediación de cooperativas | Asamblea / SUGEF | 24-04-1994; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | Listada por SUGEF. |
| 5 | Ley 7732, Ley Reguladora del Mercado de Valores | Asamblea / SUGEVAL | 17-12-1997; vigente | <https://www.sugeval.fi.cr/cr/es/normativa/ley-reguladora-del-mercado-de-valores-no-7732.html> | Art. 2. |
| 6 | Ley 8653, Ley Reguladora del Mercado de Seguros | Asamblea / SUGESE | 01-07-2008; vigente | <https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/L/2000-2009/2005-2009/2008/F905/BDDBF.HTML> | Art. 2. |
| 7 | Ley 8956, Ley Reguladora del Contrato de Seguros | Asamblea / SUGESE | 17-06-2011; vigente | <https://www.pgrweb.go.cr/DOCS/NORMAS/1/VIGENTE/L/2010-2019/2010-2014/2011/11598/DD365.HTML> | Art. 1. |
| 8 | Código de Comercio, arts. 633 y ss. | Asamblea / PGR | Vigente | <https://www.pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_articulo.aspx?param1=NRA&nValor1=1&nValor2=6239&nValor3=146107&nValor5=34768> | Fideicomiso. |
| 9 | Ley 7786, estupefacientes y AML/CFT | Asamblea / SUGEF / UIF | 30-04-1998; vigente, reformada | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | Texto consolidado verificado en LANX: <https://lanxlegal.com/codigos/ley-de-estupefacientes-legitimacion-de-capitales-y-financiamiento-al-terrorismo>. |
| 10 | Ley 8204, reforma integral de la Ley 7786 | Asamblea | 26-12-2001; publicada 11-01-2002 | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | SUGEF la cita como “Ley 8204”. |
| 11 | Ley 8719, fortalecimiento contra terrorismo | Asamblea | 04-03-2009; vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | Reforma la Ley 7786; no se localizó enlace directo. |
| 12 | Ley 9449, reformas AML/CFT | Asamblea | 10-05-2017; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente.aspx> | Reforma el 15 bis y adiciona el 15 ter. |
| 13 | Ley 10961, reforma PSAV | Asamblea / SUGEF | 09-06-2026; vigente 19-09-2026 | <https://www.imprentanacional.go.cr/pub/2026/06/19/ALCA78_19_06_2026.pdf> | Alcance 78 a La Gaceta 113; art. 15 quater. |
| 14 | Acuerdo SUGEF 13-19 (v7) | CONASSIF / SUGEF | 11-11-2026; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente/SUGEF%2013-19%20(v7%2011%20de%20noviembre%20de%202026).pdf> | PSAV, KYC, travel rule, sanciones. |
| 15 | Acuerdo SUGEF 11-18 (v12) | CONASSIF / SUGEF | 02-11-2026; vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente/ACUERDO%20SUGEF%2011-18%20(v12%202%20de%20noviembre%20de%202026).pdf> | Solo arts. 15/15bis; no PSAV. |
| 16 | Reglamento del Sistema de Pagos (RSP) | BCCR | Ed. 24; vigencia 12-12-2025 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistema-pagos.pdf> | PSP, CAR, SINPE. |
| 17 | Reglamento del Sistema de Tarjetas de Pago (RSTP) | BCCR | Ed. 6; vigencia 18-12-2025 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/sobre-bccr/gobierno-corporativo/reglamentos/reglamento-sistemas-tarjetas-de-pago.pdf> | Registro de proveedores, PCI. |
| 18 | Ley 9831, comisiones máximas de tarjetas | Asamblea / BCCR | 21-03-2020; vigente | <https://www.imprentanacional.go.cr/pub/2020/03/26/COMP_26_03_2020.html> | La Gaceta 61. |
| 19 | BCCR, “Algunas consideraciones en torno a las monedas digitales y los criptoactivos” | BCCR | 2021 | <https://www.bccr.fi.cr/content/dam/bccr/bccr-espanol/publicaciones/monedas-digitales-criptoactivos-y-fintech/espe-01-2021-algunas-consideraciones-en-torno-monedas-digitales-y-criptoactivos.pdf> | Cripto no es curso legal; uso bajo riesgo. |
| 20 | BCCR, “Adopción de las criptomonedas en Costa Rica” | BCCR | 11-11-2025 | <https://repositorioinvestigaciones.bccr.fi.cr/server/api/core/bitstreams/21a263ae-422e-4595-b4d2-d712aa7c0e94/content> | Documento de investigación; no vinculante. |
| 21 | UIF-ICD, comunicado UIF-018-2026 | ICD / UIF | 19-06-2026 | <https://icd.go.cr/portalicd/images/docs/uif/doc_interes/acerca_uif/ActivosVirtuales.pdf> | Implementación Ley 10961. |
| 22 | SCIJ/SINALEVI, ficha Ley 10961 | PGR | 09-06-2026 | <https://sinalevi.go.cr/ResultadosNormativa/Informacion?param1=107347&param2=151588&param3=1> | Ficha oficial; texto completo no renderizado. |
| 23 | SUGEF, Marco Legal | SUGEF | Vigente | <https://www.sugef.fi.cr/normativa/marcoLegal.aspx> | Lista de leyes. |
| 24 | SUGEF, Normativa Vigente | SUGEF | Vigente | <https://www.sugef.fi.cr/normativa/normativa_vigente.aspx> | Lista de reglamentos. |
| 25 | Ley 9445 | Asamblea | 18-04-2017 | <https://asamblea.go.cr/sd/Lists/Archivo_Leyes/DispForm.aspx?ID=62> | No es financiera; desafectación en Corredores. |
| 26 | Proyecto 24.429, Ley Marco Fintech | Asamblea | En trámite; no vigente | <https://delfino.cr/asamblea/proyecto/24429> | Trackers secundarios; **NO VERIFICADO** en fuente oficial. |
| 27 | OFAC, Sanctions Programs | OFAC | Vigente | <https://ofac.treasury.gov/sanctions-programs-and-country-information> | SDN y programas. |
| 28 | UN Security Council Consolidated List | ONU | Actualizada 20-11-2026 | <https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list> | Lista vinculante. |
| 29 | FATF, Virtual Assets | FATF | Estándar | <https://www.fatf-gafi.org/en/topics/virtual-assets.html> | Rec. 15/16. |
| 30 | FinCEN FIN-2013-G001 | FinCEN | 18-03-2013 | <https://www.fincen.gov/resources/statutes-regulations/guidance/application-fincens-regulations-persons-administering> | MSB y monedas virtuales. |
| 31 | Circle, USDC Terms | Circle | 15-10-2026 | <https://www.circle.com/legal/usdc-terms> | Freeze, no seguro, irreversibilidad. |
| 32 | Privy, Enterprise Terms of Service | Privy | 16-12-2025 | <https://www.privy.io/enterprise-terms-of-service> | Self-custodial, server wallets, NY law. |
| 33 | Privy, Security Overview | Privy | 2026 | <https://docs.privy.io/security/overview> | “Full custody spectrum”. |
| 34 | Trustless Work, Welcome | Trustless Work | 2026 | <https://docs.trustlesswork.com/trustless-work/introduction/readme.md> | EaaS no custodial. |
| 35 | Trustless Work, Escrow Design | Trustless Work | 2026 | <https://docs.trustlesswork.com/trustless-work/introduction/technology-overview.md> | Roles, releaseSigner, disputeResolver. |
| 36 | PCI DSS | PCI SSC | Vigente | <https://www.pcisecuritystandards.org/standards/pci-dss/> | Estándar de tarjetas. |
| 37 | Stellar SEP-24 | Stellar | Vigente | <https://developers.stellar.org/docs/platforms/anchor-platform/sep-guide/sep24> | KYC del anchor. |

---

## 11. Anexos

### A. Glosario mínimo

- **PSAV:** proveedor de servicios de activos virtuales; definición de la Ley 7786, art. 15 quater.
- **PSP:** proveedor de servicios de pago; persona jurídica nacional afiliada al SINPE, definición del RSP, art. 7.
- **CAR:** cuenta de administración de recursos; RSP, arts. 445-447.
- **UIF:** Unidad de Inteligencia Financiera del ICD.
- **PEP:** persona expuesta políticamente; SUGEF 13-19, art. 15.
- **STR:** reporte de operación sospechosa; Ley 7786, art. 25.
- **Travel rule:** obligación de transmitir datos del originador/beneficiario; SUGEF 13-19, art. 21 bis.
- **SEP-24:** estándar de Stellar para depósitos/retiros interactivos con anchor; el anchor hace KYC.
- **Escrow no custodial:** el contrato, no el proveedor, mantiene los fondos; no implica que la wallet del usuario sea autocustodiada.

### B. Árbol de decisión PSAV (preliminar)

1. ¿La plataforma ejecuta o transmite transferencias de activos virtuales?  
   - Sí → prong (ii).  
   - No → seguir.
2. ¿La plataforma puede firmar, liberar, congelar o mover activos virtuales por el usuario?  
   - Sí → prong (iii).  
   - No → seguir.
3. ¿La plataforma convierte activos virtuales por fiat u otros activos, para sí o para terceros, como negocio?  
   - Sí → prong (i).  
   - No → seguir.
4. ¿La plataforma emite, comercia, ofrece o vende activos virtuales o servicios financieros relacionados?  
   - Sí → prong (iv).  
   - No → probablemente fuera de PSAV, pero revisar PSP/PSP-CAR y consumer.
5. ¿La plataforma opera en Costa Rica de forma habitual, aunque sea extranjera?  
   - Sí → SUGEF puede afirmar territorialidad.

### C. Datos mínimos de KYC/AML para el schema

- `Customer` (persona física/jurídica): nombre, tipo, país, fecha de nacimiento/constitución, identificación, domicilio, email, teléfono.
- `BeneficialOwner`: nombre, identificación, país, porcentaje/control, PEP.
- `KycVerification`: documento, método, fecha, resultado, proveedor, nivel de riesgo.
- `Wallet`: dirección, red, titular, origen, propósito, verificación de titularidad.
- `SanctionsScreening`: lista, resultado, fecha, puntaje, disposición, revisor.
- `PepScreening`: resultado, fuente, fecha, aprobación.
- `RiskAssessment`: cliente, factores, nivel, fecha, próxima revisión.
- `TransactionRecord`: activo, monto, USD equivalente, origen, destino, tx hash, propósito.
- `TravelRuleRecord`: originador, beneficiario, datos transmitidos, contraparte, fecha.
- `StrCase`: detección, análisis, decisión, reporte UIF, fecha, responsable.
- `FreezeOrder`: autoridad, lista, activo, dirección, fecha, comunicación UIF.
- `LegalHold`: alcance, motivo, fecha inicio/fin, responsable.
- `ComplianceAudit`: tipo, fecha, hallazgos, plan de acción.

### D. Checklist de contrato con proveedor

- [ ] Identidad legal y jurisdicción del proveedor.
- [ ] Licencias y registros regulatorios.
- [ ] Rol: proveedor, encargado, subencargado, custodio, PSP, VASP.
- [ ] KYC/AML: quién hace qué; responsabilidad indelegable.
- [ ] Sanciones: screening, freeze, reporte.
- [ ] Travel rule: datos, formato, transmisión.
- [ ] Datos: DPA, subprocesadores, transferencia internacional, retención.
- [ ] Seguridad: cifrado, acceso, incidentes, auditoría.
- [ ] SLA y continuidad.
- [ ] Terminación y salida; exportación; recuperación de llaves.
- [ ] Indemnidad y seguro.
- [ ] Ley aplicable y jurisdicción.
- [ ] Resolución de disputas.
- [ ] Cumplimiento regulatorio y cooperación con autoridades.
- [ ] Prohibición de subcontratar sin consentimiento.
- [ ] Force majeure y eventos de blockchain.

### E. Lista de “NO VERIFICADO”

1. Procedimiento/formulario de inscripción PSAV ante SUGEF para el artículo 15 quater.
2. Publicación en La Gaceta del Acuerdo SUGEF 13-19 v7 (fecha exacta y número).
3. Texto consolidado de la Ley 7786 en SCIJ (acceso directo bloqueado; verificado en espejo y Gaceta).
4. Términos de servicio públicos de Trustless Work.
5. Estatus oficial del proyecto 24.429 en la Asamblea (solo trackers secundarios).
6. Aplicación de OFAC a una entidad costarricense sin nexo estadounidense.
7. Tratamiento de Testnet como fuera del régimen PSAV (no hay exención expresa).
8. Calificación de la configuración de Privy como custodial bajo ley costarricense.
9. Calificación del escrow como “administración de recursos” del artículo 15(d) (ambigüedad).
10. Naturaleza jurídica del escrow inteligente bajo Código Civil/Comercial (depósito, mandato, atípico).
11. Régimen de dinero electrónico para saldos prefundidos no bancarios.
12. Tratamiento tributario del depósito, fee y USDC (fuera de alcance).
13. Obligaciones de consumer/data/turismo/arrendamiento (fuera de alcance).
14. Si el anchor/PSP cuenta con autorización BCCR e inscripción SUGEF vigentes (hecho contractual).
15. Si el procesador de tarjetas está registrado en BCCR y es PCI DSS (hecho contractual).

---

## 12. Conclusión operativa

RentTrust tiene un producto jurídicamente defendible solo si separa con claridad tres capas:

1. **Capa de software:** la plataforma no custodia, no firma, no convierte y no mezcla fondos; el usuario controla su wallet y el escrow es no custodial de verdad.
2. **Capa de escrow:** el contrato de Trustless Work mantiene los fondos; el releaseSigner y el disputeResolver son independientes o multisig; hay pausa, auditoría y continuidad.
3. **Capa fiat:** un PSP costarricense autorizado por BCCR y registrado en SUGEF maneja el fiat y la CAR; la plataforma nunca recibe fiat en cuentas propias.

Si alguna de esas capas falla, el riesgo cambia de “software” a “PSAV/PSP/custodia” y aparecen obligaciones de registro, AML/CFT, capital, liquidez, reporte y responsabilidad penal. La decisión de Mainnet debe tomarse después de una opinión de counsel y, idealmente, de una consulta formal a SUGEF y al BCCR. La etiqueta “non-custodial” no debe usarse en público hasta que el código y los contratos la hagan verdadera.
