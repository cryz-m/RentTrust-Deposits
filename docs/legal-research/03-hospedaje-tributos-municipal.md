# Depósitos de garantía en hospedaje temporal en Costa Rica

> **Nota sobre rutas (a la fecha de corte, 2026-12-06):** este memo cita `docs/escrow-roles.md`, `docs/payment-rails.md` y `docs/legal-compliance-cr.md`, que eran las rutas vigentes al redactarlo. Esos documentos se movieron y hoy están en [`docs/architecture/escrow-roles.md`](../architecture/escrow-roles.md), [`docs/payments/payment-rails.md`](../payments/payment-rails.md) y [`docs/legal/legal-compliance-cr.md`](../legal/legal-compliance-cr.md). Las citas del memo se conservan sin cambios porque describen el texto de esos documentos en la fecha del memo.

## Nota de investigación legal para revisión de abogado costarricense

**Producto:** RentTrust Deposits — plataforma de depósitos de garantía para hospedaje temporal, con escrow no custodial en Stellar, comisión de plataforma de 100 bps, ventana de revisión, reclamos por daños, retención parcial, mediación y liberación.

**Fecha de corte:** 6 de diciembre de 2026.

**Naturaleza del documento:** investigación documental para que un abogado costarricense la revise. **No es asesoría legal.** No sustituye una opinión jurídica, una consulta tributaria vinculante ni la revisión de contratos y flujos concretos.

**Alcance:** los frentes solicitados: (1) arrendamiento vs. hospedaje; (2) turismo/hospedaje; (3) municipal; (4) tributación; (5) verificación de la afirmación “Garantía en custodia (exenta de IVA)” y factura electrónica por retenciones; (6) obligaciones por actor y Testnet/Mainnet; (7) registros, contabilidad y jurisdicción.

**Normas analizadas:** 23 normas vigentes en la matriz (incluidas dos resoluciones de la DGT) y 2 proyectos de ley no vigentes; se citan además reglamentos de apoyo. El detalle está en la matriz del §3 y en las fuentes del §9.

---

## 1. Resumen ejecutivo

1. **La afirmación de que una estadía con fechas fijas queda automáticamente fuera de la Ley 7527 es demasiado amplia.** La Ley 7527 excluye, en su artículo 7(a), a hoteles, pensiones, hospederías y establecimientos similares “en cuanto a los usuarios de sus servicios”; y en el artículo 7(b), a viviendas y locales con fines turísticos “según los califique el ICT, mediante resolución motivada”, cuando se alquilen por temporadas [S1]. La exclusión no opera solo por poner fechas de check-in y check-out. La norma específica para estancias de 24 horas a 1 año es la Ley 9742 [S2], pero su frontera con la Ley 7527 no está resuelta de forma expresa para estancias de 1 a 12 meses.

2. **El régimen aplicable al hospedaje no tradicional es la Ley 9742, no la “Declaratoria Turística”.** El hospedaje no tradicional (viviendas, apartamentos, villas, chalés, bungalós, cuartos, etc.) por periodos no mayores a un año ni inferiores a 24 horas está regulado por la Ley 9742 y su Reglamento, Decreto 43154-H-TUR [S2][S3]. El anfitrión debe inscribirse en el Registro de Prestatarios del ICT (art. 8.a) y ante la Dirección General de Tributación (art. 8.b), y debe emitir factura digital desglosada (art. 8.c) [S2].

3. **La “Declaratoria Turística” es voluntaria y no es una licencia de operación.** El Reglamento de las Empresas de Hospedaje Turístico, Decreto 44256-MEIC-TUR, se aplica a quienes solicitan voluntariamente la Declaratoria Turística o ya la tienen (art. 1) [S5]. Los incentivos de la Ley 6990 requieren contrato turístico y son opcionales (arts. 4 y 7) [S4]. No se identificó un “Registro Nacional de Turismo” general y obligatorio para todo hospedaje; el registro obligatorio es el de prestatarios de hospedaje no tradicional del ICT [S2][S25].

4. **La plataforma puede calificar como “empresa comercializadora o intermediaria” de la Ley 9742.** La definición comprende a quienes desarrollan “actividades de mediación, promoción, facilitación u organización” de servicios de hospedaje no tradicional, y “pueden intervenir en el cobro de las contraprestaciones” (art. 3.a) [S2]. Si RentTrust promociona propiedades, genera enlaces de depósito y participa en el flujo de pago, el encuadre es plausible. Las obligaciones incluyen registro ante la DGT (art. 9.a), información al Estado (art. 9.b), **retener y pagar impuestos cuando el pago del usuario se realice por medio de la plataforma** (art. 9.c), advertencia a los prestatarios (art. 9.d) y aviso sobre cumplimiento de la Ley 7600 (art. 9.e) [S2].

5. **La retención del art. 9.c es un riesgo de responsabilidad solidaria.** La ley dice que las empresas comercializadoras o intermediarias “serán solidariamente responsables en caso de que dicha retención aplique sin que se realice el pago de dichos impuestos” [S2]. Si RentTrust solo custodia el depósito y no cobra la renta, la aplicación es discutible; pero no debe asumirse que no aplica. Si en el futuro procesa el pago total de la reserva, la obligación es mucho más clara.

6. **Hay una obligación nueva y poco conocida: reporte DPI de plataformas digitales.** La Resolución MH-DGT-RES-0025-2024 de la DGT implementa el estándar OCDE de reporte de ingresos de vendedores en plataformas digitales, incluido el alquiler de bienes inmuebles (arts. 1, 2 y 3) [S19]. Si RentTrust se considera operador de plataforma que facilita el alquiler, debe aplicar debida diligencia, reportar anualmente (a más tardar el 30 de abril del año siguiente) y conservar la información; el incumplimiento se sanciona con el 2% de los ingresos brutos, con mínimo de 3 y máximo de 100 salarios base (art. 7) [S19]. La aplicabilidad al modelo de solo-depósito es una pregunta abierta.

7. **El depósito reembolsable no es “exento de IVA”: está fuera del hecho generador mientras sea una garantía reembolsable.** “Exención” es una categoría legal del artículo 8 de la Ley del IVA; un depósito de garantía que se devuelve no es una prestación de servicios ni una venta [S12]. Decir “exenta” es técnicamente incorrecto y puede inducir a error. Si el depósito se aplica a renta, servicios o consumos, sí hay contraprestación y IVA; si se aplica a una indemnización por daños, la calificación es menos clara y requiere análisis.

8. **La obligación de factura electrónica del host por “cualquier monto retenido” está sobredimensionada.** El host debe emitir factura electrónica por servicios de hospedaje (Ley 9742 art. 8.c; Ley 9416 art. 2; Decreto 44739, art. 3) [S2][S14][S18]. Pero si la retención es una indemnización por daños, no necesariamente hay hecho generador de IVA ni factura. Si es consumo extra, limpieza, late check-out o renta impaga, sí es contraprestación y debe facturarse. La plataforma debería clasificar el reclamo por categoría (DAMAGE, EXTRA_CONSUMPTION, KEYS, OTHER) y no emitir un aviso único para todos.

9. **El hospedaje de corta estancia paga IVA del 13%.** La Ley 9416, artículo 3, considera “servicio afecto al Impuesto General sobre las Ventas” todo arrendamiento de bienes inmuebles de uso habitacional por períodos inferiores a un mes [S14]. La tarifa general del IVA es 13% (Ley 6826, art. 10) [S12]. La comisión de la plataforma también es un servicio gravado si se presta o consume en Costa Rica (Ley 6826, arts. 1 y 2) [S12]. No se identificó una tarifa reducida para hospedaje en la Ley 6826 ni en la guía de Hacienda para hospedajes no tradicionales [S12][S24].

10. **Municipal: la patente está en el artículo 88 del Código Municipal, no en el 79.** La Ley 9542 renumeró el articulado; el artículo 79 actual regula la hipoteca legal por deudas tributarias, y la licencia/patente está en el artículo 88 [S6]. La licencia puede denegarse si la actividad no está permitida por la ubicación (art. 90) y debe suspenderse por incumplimiento o falta de pago (art. 90 bis) [S6]. Cada cantón fija base y tarifa en su ley de patentes; no hay una tarifa nacional uniforme (arts. 77 y 92) [S6].

11. **Salud, bomberos, uso de suelo y condominio son requisitos reales, no formalismos.** La Ley General de Salud prohíbe conceder permiso o patente a hospedajes que no cumplan requisitos sanitarios (art. 317) [S8]. La Ley 8228 obliga a las autoridades a revisar el cumplimiento de prevención de incendios antes de otorgar permisos o patentes (art. 15) [S9]. La Ley 7933 permite que el reglamento de condominio limite el uso y sancione infracciones (arts. 15, 23 y 33) [S10]. El hospedaje debe llevar registro de huéspedes a disposición de la Policía de Migración (Ley 8764, art. 181) [S11].

12. **Testnet no genera obligación tributaria; Mainnet/fiat sí.** En Testnet no hay tokens con valor de mercado ni renta real; si se cobra dinero real por servicios, sí hay ingreso. En Mainnet, las comisiones y los montos retenidos pueden ser renta; los depósitos en custodia son pasivos, no ingresos; el IVA y la renta se calculan en colones al tipo de cambio del BCCR (Ley 6826, art. 15) [S12]. La etiqueta “Testnet” no decide el tratamiento: decide la operación real.

13. **Conservación:** 5 años para duplicados de facturas, comprobantes y registros (Código Tributario, art. 109; Código de Comercio, art. 234.d) [S16][S17]; la prescripción tributaria es de 4 años (art. 51) [S16]; la municipal es de 5 años (Código Municipal, art. 82) [S6]. Para datos personales que puedan afectar al titular, la Ley 8968 fija un límite de 10 años desde los hechos, salvo norma especial (art. 6) [S23].

14. **Riesgo principal:** que una estadía de 1 a 12 meses, o una unidad sin servicios, sea recalificada como arrendamiento de vivienda bajo la Ley 7527, con plazo mínimo de 3 años (art. 70), prórroga tácita (art. 71) y garantías sujetas al régimen (art. 59) [S1]. El producto debe evitar prometer “exclusión automática” y debe segmentar estancias por duración y naturaleza del servicio.

---

## 2. Supuestos, alcance y método

### 2.1 Hechos del producto que se tomaron como base

- RentTrust es una plataforma digital que permite a hosts registrar una propiedad y generar un enlace/QR de depósito; el huésped paga USDC en un escrow no custodial (Trustless Work) en Stellar; hay ventana de revisión, reclamo por daños, retención parcial, mediación y liberación.
- La comisión de plataforma es de 100 bps; el escrow registra `platformFeeBps = 100` [contexto del repositorio: `frontend/prisma/schema.prisma`].
- El flujo actual es Testnet; el producto prevé Mainnet y on/off-ramp fiat vía anchors/procesadores.
- La UI y los términos están en español; la versión de términos es `2026-12-cr-v1`.
- La plataforma no cobra la renta del alojamiento: solo el depósito de garantía. Este supuesto es central para el análisis de la Ley 9742 y del IVA.

### 2.2 Supuestos jurídicos

- RentTrust es una sociedad costarricense o, si es extranjera, con presencia/establecimiento permanente en Costa Rica. Si no es residente, cambian las reglas de IVA transfronterizo, retenciones y DPI.
- Los hosts son personas físicas o jurídicas que ofrecen hospedaje de forma habitual y con ánimo de lucro; no se analiza el caso de alquileres ocasionales sin habitualidad.
- Las propiedades son unidades completas o cuartos, con estancias típicas de 1 a 30 días; no se descartan estancias de hasta 12 meses.
- La plataforma no toma custodia de fiat ni de USDC; el escrow lo hace un tercero. No se analiza la calificación SUGEF/PSAV.
- No hay empleados, seguros, transporte ni actividades turísticas adicionales; no se analiza CCSS, INS, ni licencias de transporte.
- No se revisaron contratos concretos con hosts, anchors o procesadores; el análisis es normativo.

### 2.3 Método y límites

Se consultaron textos oficiales del Sistema Costarricense de Información Jurídica (SCIJ/SINALEVI), del ICT, del Ministerio de Hacienda y de la DGT. Cada afirmación legal lleva una etiqueta `[S#]` que remite a la tabla de fuentes del §9. Las afirmaciones que no pudieron confirmarse en texto oficial se marcan **NO VERIFICADO**. La distinción entre **vigente** y **proyecto** se indica en la matriz y en el §8.

Límites importantes:

- No se levantó una muestra de ordenanzas municipales de patentes; las tarifas y bases varían por cantón.
- No se obtuvo una consulta tributaria vinculante sobre depósitos, daños o comisión de plataforma.
- No se revisó el Reglamento de Migración artículo por artículo; el dato específico del registro de huéspedes se marca NO VERIFICADO.
- No se analizó SUGEF/PSAV, AML/CFT, seguros, protección de datos a fondo, ni la validez de cláusulas arbitrales.
- La versión consultada de la Ley 7527 es la versión 10 de 12 (22/08/2022); no se localizaron reformas posteriores al artículo 7, pero no se verificó la versión 12 consolidada.

**Puntos marcados NO VERIFICADO:**

1. El artículo y texto exactos del Reglamento de Migración (Decreto 36769-G) sobre los datos del registro de huéspedes.
2. La existencia y cuantía de tasas turísticas o de hospedaje específicas en cada municipalidad.
3. El criterio oficial de la DGT sobre el IVA de una indemnización por daños.
4. Si RentTrust califica como “empresa comercializadora o intermediaria” de la Ley 9742 y como “operador de plataforma informante” del DPI.
5. El estado exacto de los expedientes 23.766 y 25.910 en la Asamblea Legislativa.
6. La obligación general de póliza de responsabilidad civil para todo hospedaje no tradicional.
7. La validez de prohibiciones absolutas de alquiler de corta estancia en reglamentos de condominio.
8. El régimen de corretaje inmobiliario y la existencia de licencias municipales o colegiaturas específicas.
9. La calificación SUGEF/PSAV y las obligaciones AML/CFT del modelo de escrow no custodial.
10. La versión 12 consolidada de la Ley 7527 y cualquier reforma posterior al artículo 7.

### 2.4 Convenciones

- **Vigente:** norma publicada y en vigor al 2026-12-06.
- **Proyecto:** iniciativa legislativa; no produce obligaciones.
- **Aplica:** H = host; G = huésped; P = plataforma.
- **Riesgo:** Alto = puede impedir operar, generar responsabilidad solidaria o multas relevantes; Medio = requiere corrección o documentación; Bajo = informativo.
- **NO VERIFICADO:** no se encontró texto oficial o la conclusión depende de hechos no probados.

---

## 3. Matriz norma–autoridad–estado–aplicabilidad–riesgo

| # | Norma | Autoridad | Estado | Aplica | Aplicabilidad | Riesgo | Base / artículo |
|---|---|---|---|---|---|---|---|
| 1 | Ley 7527, Ley General de Arrendamientos Urbanos y Suburbanos | Asamblea Legislativa / tribunales | Vigente | H, G, P | Alta | **Alto** | Arts. 4, 7(a)-(b), 59, 70-71 [S1] |
| 2 | Ley 9742, Ley Marco para la Regularización del Hospedaje No Tradicional | Asamblea Legislativa / ICT / DGT | Vigente desde 01/06/2020 | H, P | Alta | **Alto** | Arts. 2, 3, 8, 9, 10-11, 14, 16 [S2] |
| 3 | Decreto 43154-H-TUR, Reglamento a la Ley 9742 | ICT / Hacienda | Vigente desde 21/10/2021 | H, P | Alta | **Alto** | Arts. 4-11 [S3] |
| 4 | Ley 6990, Ley de Incentivos para el Desarrollo Turístico | ICT / Hacienda | Vigente | H | Baja/Media | Bajo/Medio | Arts. 3, 4, 7 [S4] |
| 5 | Decreto 44256-MEIC-TUR, Reglamento de Empresas de Hospedaje Turístico | ICT | Vigente (2023) | H | Media | Medio | Arts. 1, 6-9, 13 [S5] |
| 6 | Ley 7794, Código Municipal | Municipalidades | Vigente | H, P | Alta | **Alto** | Arts. 77, 82, 88, 90, 90 bis, 92 [S6] |
| 7 | Ley 4240, Ley de Planificación Urbana | Municipalidades / INVU | Vigente | H | Media | Medio | Arts. 1-2 (plan regulador, zonificación) [S7] |
| 8 | Ley 5395, Ley General de Salud | Ministerio de Salud | Vigente | H | Alta | **Alto** | Art. 317 [S8] |
| 9 | Ley 8228, Ley del Benemérito Cuerpo de Bomberos | Cuerpo de Bomberos / municipalidades | Vigente | H | Alta | Medio/Alto | Art. 15 [S9] |
| 10 | Ley 7933, Ley Reguladora de la Propiedad en Condominio | Asamblea / administración del condominio | Vigente | H, P | Media | Medio | Arts. 15, 23, 33-34 [S10] |
| 11 | Ley 8764, Ley General de Migración y Extranjería | DGME / Policía de Migración | Vigente | H | Alta | Medio | Arts. 181-182 [S11] |
| 12 | Ley 6826, Ley del Impuesto al Valor Agregado | DGT / Hacienda | Vigente | H, P | Alta | **Alto** | Arts. 1, 2, 3, 8.9, 10, 15 [S12] |
| 13 | Ley 9635, Fortalecimiento de las Finanzas Públicas | DGT / Hacienda | Vigente | H, P | Alta | **Alto** | Título I (IVA), Título II (renta) [S13] |
| 14 | Ley 9416, Ley para Mejorar la Lucha contra el Fraude Fiscal | DGT / Hacienda | Vigente | H, P | Alta | **Alto** | Arts. 2 y 3 [S14] |
| 15 | Ley 7092, Ley del Impuesto sobre la Renta | DGT / Hacienda | Vigente | H, P | Alta | **Alto** | Arts. 15, 23, 27 ter, 29, 31 ter, 59, 81 bis [S15] |
| 16 | Ley 4755, Código de Normas y Procedimientos Tributarios | DGT / Hacienda | Vigente | H, P | Alta | Medio | Arts. 51, 109 [S16] |
| 17 | Ley 3284, Código de Comercio | Registro Nacional / tribunales | Vigente | H, P | Media | Bajo/Medio | Art. 234.d [S17] |
| 18 | Decreto 44739-H, Reglamento de Comprobantes Electrónicos | DGT / Hacienda | Vigente (2024) | H, P | Alta | **Alto** | Arts. 1-3 [S18] |
| 19 | MH-DGT-RES-0025-2024, reporte DPI | DGT / Hacienda | Vigente | P | Media/Alta | **Alto** | Arts. 1-8 [S19] |
| 20 | MH-DGT-RES-0036-2025, formularios de IVA transfronterizo | DGT / Hacienda | Vigente (2025) | P | Media | Medio | Resolución completa [S20] |
| 21 | Ley 7472, Ley de Promoción de la Competencia y Defensa del Consumidor | MEIC | Vigente | H, P | Alta | Medio | Arts. 32(c), 34(b), 35 [S21] |
| 22 | Ley 7600, Igualdad de Oportunidades para Personas con Discapacidad | CONAPDIS / ICT | Vigente | H, P | Media | Bajo/Medio | Arts. 9.e y 15 de Ley 9742 [S2][S22] |
| 23 | Ley 8968, Protección de la Persona frente al Tratamiento de sus Datos Personales | PRODHAB | Vigente | H, P | Media | Medio | Arts. 2, 5, 6, 9 [S23] |
| P1 | Expediente 23.766 (reforma a Ley 9742) | Asamblea Legislativa | **Proyecto** | — | Baja | Vigilar | Reforma en trámite; no vigente [S29] |
| P2 | Expediente 25.910 (impuesto 10% a comisiones de plataformas) | Asamblea Legislativa | **Proyecto** | — | Baja | Vigilar | Presentado nov. 2026; no vigente [S28] |

---

## 4. Análisis detallado

### 4.1 Arrendamiento vs. hospedaje: Ley 7527 y Ley 9742

#### 4.1.1 Lo que dice la Ley 7527

La Ley 7527 regula “todo contrato, verbal o escrito, de arrendamiento de bienes inmuebles” destinados a vivienda o al ejercicio de una actividad comercial, industrial, artesanal, profesional, técnica, asistencial, cultural, docente, recreativa o de servicios públicos (art. 4) [S1]. Es una ley de orden público; los derechos del arrendatario son irrenunciables (arts. 2 y 3) [S1].

El artículo 7 excluye del ámbito:

- **Art. 7(a):** “Los hoteles, las pensiones, las hospederías, los internados y los establecimientos similares, en cuanto a los usuarios de sus servicios.”
- **Art. 7(b):** “Las viviendas y los locales con fines turísticos, ubicados en zonas aptas para ese destino, según los califique el Instituto Costarricense de Turismo, mediante resolución motivada, siempre que se alquilen por temporadas. Esa resolución se publicará en el diario oficial.”
- Otras exclusiones no relevantes: mercados, estacionamientos, publicidad, comodato, viviendas de empleados, fincas agrícolas [S1].

Dos consecuencias:

1. **La exclusión del 7(a) es subjetiva/objetiva:** aplica a hoteles, pensiones, hospederías y “establecimientos similares” en cuanto a los usuarios. Un apartamento privado no es automáticamente un “establecimiento similar”; depende de cómo se opere (recepción, servicios, habitualidad, marca, etc.).
2. **La exclusión del 7(b) no es automática:** requiere calificación del ICT mediante resolución motivada publicada en La Gaceta, y que el inmueble se alquile “por temporadas”. No basta con que el contrato tenga fechas fijas. La redacción no aclara si la calificación es por zona o por inmueble; cualquiera de las dos lecturas exige una resolución y no se satisface solo con fechas.

#### 4.1.2 Lo que dice la Ley 9742

La Ley 9742 define “hospedaje no tradicional” como el “tipo de turismo que consiste en la prestación de servicios turísticos de alquiler de viviendas, apartamentos, villas, chalés, bungalós, cuartos o cualquier otra construcción análoga, que conformen un todo homogéneo e independiente, por periodos no mayores a un año, ni inferiores a las veinticuatro horas” (art. 3.c) [S2]. Su ámbito de aplicación comprende a prestatarios, usuarios y empresas comercializadoras o intermediarias, “por periodos no mayores a un año, ni inferiores a las veinticuatro horas” (art. 2) [S2].

La ley impone al prestatario:

- inscripción en el Registro de Prestatarios del ICT (art. 8.a);
- inscripción ante la DGT (art. 8.b);
- factura digital desglosada (art. 8.c);
- producto adecuado, seguridad, trato no discriminatorio y no cláusulas abusivas (arts. 8.d-g) [S2].

Y declara “funcionamiento ilegal” la comercialización sin inscripción en el registro de prestatarios (art. 14) [S2]. Esto no solo afecta al host: una plataforma que comercia activamente hosts no registrados puede quedar expuesta a la intervención de la DGT, el Ministerio de Salud y la municipalidad, además de riesgos contractuales y de consumo. De ahí la importancia de la habilitación documental. Por otra parte, la ley permite operar en zonas residenciales si no se altera negativamente el entorno (art. 16) [S2].

Además, el servicio debe garantizar condiciones mínimas: limpieza periódica del inmueble, servicios sanitarios con baño e inodoro, mantenimiento de instalaciones, condiciones mínimas de salubridad e higiene y recipientes para separación de residuos (art. 13) [S2]. Esto es relevante para la definición del producto: una unidad sin estos servicios se parece más a un arrendamiento de vivienda que a hospedaje.

#### 4.1.3 La frontera fiscal de un mes

La Ley 9416, artículo 3, establece que “todo arrendamiento de bienes inmuebles de uso habitacional, por períodos inferiores a un mes, se considerará como un servicio afecto al Impuesto General sobre las Ventas” [S14]. Esa regla sigue vigente bajo el IVA: las estancias de menos de un mes son servicio gravado; las de un mes o más pueden ser arrendamiento de vivienda, con el tratamiento del artículo 8.9 de la Ley del IVA (exención si la renta mensual no supera 1,5 salarios base; si supera, IVA sobre el total) [S12].

Esto no resuelve por sí solo la frontera civil. La Ley 9742 llega hasta 1 año; la Ley 7527 no tiene un plazo máximo. Entre 1 mes y 1 año hay una zona gris:

- Si el contrato es de hospedaje, con servicios, duración corta, precio por noche/semana y el huésped no fija residencia, la Ley 9742 es el régimen específico.
- Si el contrato es de vivienda, con precio mensual, servicios básicos, domicilio estable y vocación de permanencia, la Ley 7527 puede aplicar, aunque el contrato se llame “hospedaje” o tenga fechas fijas.
- La Ley 7527 no define “temporada”; la calificación del ICT del 7(b) es un requisito adicional, no una presunción automática.

#### 4.1.4 Riesgo si se usa para vivienda ordinaria

Si una estadía es recalificada como arrendamiento de vivienda:

- **Plazo mínimo de 3 años:** la duración no puede ser inferior a tres años; si se pactó menos o no se fijó plazo, se entiende convenido por tres años (art. 70) [S1].
- **Prórroga tácita:** si el arrendador no notifica con al menos 3 meses de anticipación, hay prórroga por otro período de 3 años (art. 71) [S1].
- **Garantías:** las garantías del contrato responden por alquileres y demás obligaciones, salvo pacto expreso (art. 59) [S1].
- **Irrenunciabilidad:** los derechos del arrendatario son irrenunciables; las cláusulas contrarias son nulas (arts. 2 y 3) [S1].
- **Desalojo:** rigen las reglas de prevención y desalojo de la Ley 7527, no la simple salida al check-out.

El riesgo es mayor si:

- la estadía supera 30 días;
- el huésped usa la unidad como residencia principal o recibe correspondencia;
- el precio se pacta por mes, no por noche;
- no hay servicios de hospedaje (limpieza, ropa de cama, recepción, etc.);
- el host y el huésped se comportan como arrendador y arrendatario (pagos mensuales, depósito de un mes, contrato de vivienda).

#### 4.1.5 Acciones de producto

- **Segmentar por duración:** 1-29 días = hospedaje no tradicional; 30-365 días = revisión legal obligatoria; >365 días = fuera de Ley 9742, tratar como arrendamiento.
- **No afirmar “exclusión automática”** en los términos. Decir que el producto es para hospedaje temporal y que el host es responsable de calificar la relación.
- **Exigir declaración del host** sobre el uso (vivienda temporal vs. residencia) y sobre la duración.
- **Bloquear o marcar** enlaces de depósito para estancias >30 días hasta revisión.
- **Evitar contratos que parezcan de vivienda:** precio por noche/semana, servicios incluidos, check-in/check-out, reglas de casa, no domicilio permanente.
- **Guardar evidencia** de la naturaleza temporal (reserva, tarifa, duración, servicios).

### 4.2 Turismo y hospedaje: Ley 6990, ICT, Declaratoria y registros

#### 4.2.1 Ley 6990: incentivos, no licencia

La Ley 6990 declara de utilidad pública la industria del turismo (art. 1) y establece incentivos para actividades turísticas, incluidos los servicios de hotelería (art. 3) [S4]. Los incentivos se otorgan mediante un **contrato turístico**, previa aprobación de la comisión reguladora (art. 4), y pueden incluir exenciones y beneficios (art. 7) [S4].

Esto significa:

- La Ley 6990 **no es una licencia general de operación**; es un régimen de incentivos.
- El contrato turístico es opcional y requiere cumplir requisitos.
- Un host que no tenga contrato turístico puede operar, pero no recibe los incentivos.

#### 4.2.2 Declaratoria Turística: voluntaria

El Reglamento de las Empresas de Hospedaje Turístico (Decreto 44256-MEIC-TUR) establece “las normas especiales de funcionamiento que deben cumplir las empresas de hospedaje turístico que soliciten de forma voluntaria la declaratoria turística que otorga el ICT, o que cuenten con la misma” (art. 1) [S5]. La Declaratoria:

- es voluntaria;
- clasifica el establecimiento por tipo y categoría (1 a 5 estrellas);
- exige requisitos legales y técnicos;
- no sustituye la patente municipal, el permiso sanitario, la aprobación de bomberos ni el registro de la Ley 9742.

El Decreto 44256 también aclara que las empresas que no reúnan los requisitos mínimos “quedarán bajo la exclusiva responsabilidad de la municipalidad respectiva y del Ministerio de Salud” (art. 6) [S5]. Es decir, no todo hospedaje pequeño es “empresa de hospedaje turístico” con Declaratoria; pero sigue sujeto a las autoridades locales y a la Ley 9742 si es hospedaje no tradicional.

El mismo Reglamento regula el contrato de hospedaje: se perfecciona cuando la empresa acepta que una persona se registre como huésped y debe estar disponible por escrito o electrónico al momento de la reserva (art. 8); la confirmación debe incluir categoría, precios, descripción del servicio, forma de pago, política de cancelación, hora de ingreso y salida y política de devolución (art. 9) [S5]. Esto es útil para los términos de la plataforma y para la transparencia de la ventana de revisión y del depósito.

#### 4.2.3 Registro obligatorio del ICT (Ley 9742)

El registro obligatorio es el **Registro de Prestatarios del Servicio de Hospedaje No Tradicional** del ICT (Ley 9742, arts. 10-11; Reglamento, arts. 3-4) [S2][S3]. La inscripción es digital y simplificada; el Reglamento pide:

- nombre o razón social;
- cédula física o jurídica;
- representante legal, si es persona jurídica;
- domicilio legal;
- provincia, cantón y distrito;
- dirección exacta del inmueble (solo efectos tributarios);
- número de habitaciones;
- número máximo de huéspedes;
- correo para notificaciones;
- página web y teléfono (art. 4) [S3].

El ICT valida la información en 15 días naturales y emite resolución de inscripción; el registro es público en su página web (arts. 4-8 y Anexo Único) [S3]. El incumplimiento del registro o de la actualización “implica el funcionamiento ilegal” (art. 4) [S3]. La ley también obliga al ICT a remitir periódicamente el registro a la DGT (art. 10) [S2].

**Alcance extraterritorial:** la definición de empresa comercializadora o intermediaria comprende a las que “podrían estar domiciliadas o no en Costa Rica” (art. 3.a) [S2]. La ley pretende alcanzar a plataformas extranjeras que intermedian hospedaje en territorio costarricense. Si RentTrust opera desde el exterior, no debe asumir que queda fuera del registro, de las obligaciones del artículo 9 ni del reporte DPI.

**Habitualidad:** la definición de prestatario exige “en nombre propio, de manera habitual y con ánimo de lucro” (art. 3.d) [S2]. Un alquiler ocasional o de una sola vez podría quedar fuera del régimen de registro, pero no de las obligaciones fiscales (IVA/renta) ni de la normativa municipal. La plataforma debería usar la habitualidad como criterio de onboarding: si el host ofrece varias propiedades o reservas recurrentes, tratarlo como prestatario; si es una sola estancia aislada, documentar el análisis y no asumir que no hay obligaciones.

**No se identificó un “Registro Nacional de Turismo” general y obligatorio para todo hospedaje.** El nombre correcto es Registro de Prestatarios de Hospedaje No Tradicional. Si alguien usa “Registro Nacional de Turismo” para referirse a la Declaratoria, es una confusión: la Declaratoria es voluntaria; el registro de la Ley 9742 es obligatorio. **NO VERIFICADO:** podría existir algún registro administrativo interno del ICT con otro nombre; no se encontró una norma que lo cree con carácter general.

#### 4.2.4 Reglamento 43154: obligaciones y datos

El Reglamento 43154-H-TUR desarrolla la Ley 9742. Además del registro, impone:

- actualización de datos dentro del mes siguiente a cualquier cambio (art. 4);
- registro de empresas comercializadoras o intermediarias (art. 6);
- información pública de ambos registros (arts. 5 y 7);
- remisión de información a la DGT (art. 9);
- sujeción a las leyes tributarias (art. 11) [S3].

El artículo 11 aclara que las obligaciones de registro ante la DGT del artículo 8.b de la Ley 9742 y del artículo 9.a “serán exigibles en el tanto sea expresamente requerido por la Ley del Impuesto sobre el Valor Agregado y la Ley del Impuesto sobre la Renta vigentes” [S3]. Es decir, el registro tributario no es autónomo de la ley fiscal; pero si la actividad está gravada, se exige.

#### 4.2.5 Ministerio de Salud

La Ley General de Salud, artículo 317, dispone:

> “Ninguna autoridad podrá conceder permiso o patente a los propietarios o administradores de cualquier local o establecimiento destinado a la vivienda transitoria o permanente de personas, tales como hoteles, pensiones, hospederías, internados y similares que no reúnan los requisitos exigidos por las normas sanitarias que dicte el Poder Ejecutivo.” [S8]

Esto tiene dos efectos:

1. El hospedaje debe cumplir requisitos sanitarios (agua, saneamiento, higiene, residuos, etc.).
2. La municipalidad no debería otorgar la patente sin ese cumplimiento; el permiso sanitario de funcionamiento es el instrumento típico, se regula por reglamento y se solicita ante el Ministerio de Salud. **NO VERIFICADO:** el trámite exacto y la clasificación de riesgo para “hospedaje no tradicional” en cada región.

#### 4.2.6 Bomberos

La Ley 8228, artículo 15, obliga a las autoridades competentes a revisar, al otorgar permisos de funcionamiento, patentes, aprobación de planos o similares, si el administrado cumple los requerimientos técnicos de prevención de incendios del artículo 14 [S9]. El reglamento de la Ley 8228 (Decreto 37615-MP y reformas) desarrolla la normativa NFPA y las inspecciones [S32].

Para hospedaje, esto implica:

- medios de detección y extinción;
- evacuación y señalización;
- mantenimiento de sistemas;
- revisión por el Cuerpo de Bomberos cuando corresponda.

**NO VERIFICADO:** si un cuarto dentro de una vivienda habitada requiere inspección individual o si basta la de la edificación; depende del caso y de la normativa municipal.

#### 4.2.7 Uso de suelo

El Código Municipal permite denegar la licencia cuando la actividad, “en razón de su ubicación física, no esté permitida por las leyes o, en su defecto, por los reglamentos municipales vigentes” (art. 90) [S6]. La Ley 4240 define el Plan Regulador y la zonificación como instrumentos de planificación local (art. 1) [S7]. Por tanto:

- el uso debe ser compatible con el plan regulador o la zonificación municipal;
- el certificado de uso de suelo es el documento típico;
- la Ley 9742 permite operar en zonas residenciales si no se altera negativamente el entorno (art. 16) [S2], pero eso no exime del cumplimiento municipal ni del reglamento de condominio.

Hay una tensión: el artículo 16 de la Ley 9742 parece habilitar el hospedaje en zonas residenciales; el artículo 90 del Código Municipal permite denegar por uso no permitido. La ley específica posterior puede prevalecer, pero el alcance no está claro. **Pregunta para abogado.**

#### 4.2.8 Condominio y propiedad horizontal

La Ley 7933 regula la propiedad en condominio. El artículo 15 obliga a los propietarios a usar su finca “de acuerdo con su destino conforme a la escritura constitutiva” y prohíbe destinarla a usos contrarios a la ley, la moral o las buenas costumbres, “ni hacerla servir a otro objeto que el convenido expresamente”; también prohíbe actos que perturben la tranquilidad de los demás [S10]. El artículo 23 permite sanciones por infracción de la ley o del reglamento; el artículo 33 enumera el contenido mínimo del reglamento; el artículo 34 obliga a los adquirentes a someterse al reglamento inscrito [S10].

Consecuencias:

- Un condominio puede prohibir o limitar el alquiler de corta estancia en su reglamento, si está inscrito y es conforme a la ley.
- El host debe verificar el reglamento y, si es necesario, la autorización de la asamblea o administración.
- La plataforma no puede sustituir esa verificación; puede exigir declaración y copia del reglamento/autorización.

**NO VERIFICADO:** la validez de prohibiciones absolutas de alquiler de corta estancia en reglamentos de condominio; requiere revisión de la escritura constitutiva y jurisprudencia.

#### 4.2.9 Corretaje inmobiliario

No se identificó una ley general que exija licencia obligatoria de corretaje inmobiliario para operar una plataforma de depósitos. La actividad de corredor jurado tiene reglas propias y obligaciones de prevención de legitimación de capitales, pero el corretaje privado no tiene un régimen integral de licenciamiento [S31, fuente secundaria]. Si RentTrust se limita a custodiar un depósito, no actúa como corredor de la compraventa ni del arrendamiento. Si promociona propiedades y cobra comisión por la renta, el encuadre más probable es el de “empresa comercializadora o intermediaria” de la Ley 9742, no el de corredor inmobiliario [S2].

**NO VERIFICADO:** la existencia de licencias municipales o colegiaturas específicas para corretaje; no se encontró una norma general.

#### 4.2.10 Registro de huéspedes

La Ley 8764, artículo 181, obliga a los propietarios, administradores, gerentes, encargados o responsables de hoteles “y de otros sitios de hospedaje” a llevar un registro de las personas que se alojen, a disposición de la Policía de Migración y Extranjería [S11]. El artículo 182 sanciona con multa de 1 a 5 salarios base a quien proporcione dolosamente alojamiento a personas extranjeras sin permanencia legal, con fines lucrativos [S11].

El registro debe incluir al menos nombre y apellidos, nacionalidad, sexo, número de documento, número de habitación, país de procedencia y fechas de ingreso y salida, según una fuente secundaria que cita el artículo 204 del Reglamento de Migración [S30]. **NO VERIFICADO:** no se confirmó el número de artículo ni el texto exacto en el Reglamento (Decreto 36769-G); confirmar antes de implementar.

El Decreto 44256, artículo 7(k), también exige a las empresas de hospedaje turístico declaradas “disponer de un Registro de Huéspedes de acuerdo con las políticas de cada establecimiento” [S5]. Para la Ley 9742 no hay una norma equivalente expresa, pero el artículo 181 de la Ley 8764 aplica a “otros sitios de hospedaje”.

#### 4.2.11 Publicidad de capacidad

La Ley 9742 obliga al prestatario a dar información “suficiente, veraz, ... completa sobre el precio, las condiciones y las características de los servicios turísticos” (art. 5.a) y a ofrecer un producto adecuado (art. 8.d) [S2]. El Reglamento exige declarar número de habitaciones y número máximo de huéspedes (art. 4.g-h) y publica esos datos (art. 5.d) [S3]. La Ley 7472 obliga a informar en español, de manera clara y veraz, las características y el precio (art. 34.b), y responsabiliza al proveedor por información inadecuada o insuficiente (art. 35) [S21].

Por tanto:

- la plataforma debe mostrar la capacidad máxima registrada;
- no debe permitir que el host publique una capacidad mayor a la registrada;
- si el host anuncia “6 huéspedes” pero el registro ICT dice “4”, hay riesgo de publicidad engañosa y de incumplimiento municipal/ICT;
- la plataforma debe advertir que la capacidad es la declarada ante el ICT y la municipalidad.

### 4.3 Municipal: patente, uso de suelo, tasas e inspecciones

#### 4.3.1 Código Municipal: la patente está en el artículo 88

El Código Municipal exige licencia municipal para ejercer cualquier actividad lucrativa; la licencia se obtiene mediante el pago de un impuesto, vencido o por adelantado, y se paga durante todo el tiempo en que se ejerza la actividad o se posea la licencia, aunque no se realice (art. 88) [S6]. La licencia puede denegarse cuando la actividad sea contraria a la ley, la moral o las buenas costumbres, cuando el establecimiento no cumpla requisitos legales o reglamentarios, o cuando la actividad no esté permitida por su ubicación física (art. 90) [S6]. Debe suspenderse por falta de pago de dos o más trimestres, por incumplimiento de requisitos o por infracción de las normas de funcionamiento; hay multa de tres salarios base por ejercer sin licencia o con licencia suspendida (art. 90 bis) [S6].

**Corrección importante:** muchos checklists y blogs citan el “artículo 79” para la patente. Tras la Ley 9542 (2018), el artículo 79 regula la hipoteca legal por deudas tributarias y la patente está en el artículo 88. Citar el 79 es un error de referencia que puede confundir la conversación con la municipalidad [S6].

**Excepción de uso de suelo para actividades en la vivienda:** el artículo 88, párrafo final (adicionado por la Ley 10594 de 2024), permite que actividades lucrativas sin afectación negativa en el entorno, realizadas en la residencia en un espacio no mayor a 30 m², requieran licencia municipal pero no uso de suelo, siempre que el municipio las incluya en una lista taxativa por reglamento [S6]. Esto podría aplicar a un cuarto o una habitación, pero no a una unidad completa ni a un condominio; confirmar con la municipalidad.

#### 4.3.2 Base y tarifa: cada cantón

El Código Municipal permite a la municipalidad proponer sus tributos a la Asamblea Legislativa y fijar tasas y precios de servicios (art. 77) [S6]. El impuesto de patentes y la licencia de licores se regulan por una ley especial (art. 92) [S6]. En la práctica, cada cantón tiene su propia “ley de patentes” o reglamento, con:

- base imponible (a menudo ingresos brutos, capital invertido o una combinación);
- tarifa (porcentaje o monto fijo);
- periodicidad (mensual, trimestral, semestral o anual);
- mínimos y recargos;
- requisitos de uso de suelo, salud y bomberos.

**NO VERIFICADO:** no se levantó una muestra de ordenanzas cantonales; no se puede afirmar una tarifa única. La plataforma debe configurar la regla por cantón y validar con la municipalidad correspondiente.

#### 4.3.3 Uso de suelo y licencia

El artículo 90 del Código Municipal permite denegar la licencia si la actividad no está permitida por la ubicación [S6]. El Plan Regulador y la zonificación son los instrumentos que definen los usos permitidos (Ley 4240, art. 1) [S7]. El certificado de uso de suelo es el documento que acredita compatibilidad.

La Ley 9742, artículo 16, permite operar en zonas residenciales si no se altera negativamente el entorno [S2]. Esto no elimina:

- la necesidad de cumplir el plan regulador y las ordenanzas;
- la posibilidad de que el condominio restrinja;
- la necesidad de permiso sanitario y bomberos;
- la patente municipal.

#### 4.3.4 Tasas, inspecciones y sanciones

El Código Municipal permite cobrar tasas y precios por servicios (art. 83) y contribuciones especiales (art. 86) [S6]. Las municipalidades son administraciones tributarias y tienen facultades de fiscalización (art. 77 bis) [S6]. La licencia puede suspenderse y hay multa por operar sin licencia (art. 90 bis) [S6]. Los tributos municipales prescriben en cinco años (art. 82) [S6].

Además, la municipalidad debe coordinar con Salud y Bomberos:

- Salud: Ley 5395, art. 317, impide otorgar patente sin requisitos sanitarios [S8].
- Bomberos: Ley 8228, art. 15, obliga a revisar prevención de incendios antes de otorgar patente [S9].

#### 4.3.5 Diferencias por municipalidad

Las diferencias prácticas más relevantes:

- **Base y tarifa:** no hay una tarifa nacional; varía por cantón.
- **Uso de suelo:** algunos cantones tienen planes reguladores actualizados; otros aplican regulaciones generales o criterios discrecionales.
- **Requisitos de patente:** algunos piden certificado de uso de suelo, permiso sanitario, bomberos, inscripción CCSS/INS y declaración de actividad; otros tienen ventanillas únicas.
- **Inspecciones:** la frecuencia y el rigor varían.
- **Tasas turísticas:** algunos cantones cobran tasas específicas por hospedaje o por actividad turística; **NO VERIFICADO** cuáles y en qué cuantía.
- **Condominios:** el régimen de propiedad horizontal y el reglamento interno pueden añadir restricciones.

#### 4.3.6 Qué debe exigir la plataforma al host y qué puede verificar

**Exigir (documentación y declaración):**

1. Cédula física o jurídica y representación legal.
2. Inscripción en el Registro de Prestatarios del ICT (Ley 9742) y número de registro.
3. Inscripción ante la DGT/RUT y actividad económica correcta.
4. Patente municipal vigente, con nombre del titular, dirección del inmueble y actividad.
5. Certificado de uso de suelo o documento municipal equivalente.
6. Permiso sanitario de funcionamiento vigente.
7. Constancia/certificado de Bomberos o declaración de cumplimiento, según el cantón.
8. Si es condominio: reglamento interno y, si aplica, autorización de la administración/asamblea.
9. Póliza de responsabilidad civil (recomendada; **NO VERIFICADO** si es obligatoria para todo hospedaje no tradicional).
10. Declaración de capacidad máxima (habitaciones/huéspedes) coherente con ICT y anuncios.
11. Declaración de que la estancia es temporal y no de vivienda.
12. Compromiso de registro de huéspedes y conservación.

**Verificar (lo que la plataforma puede comprobar):**

- **ICT:** consulta del registro público de prestatarios (nombre, propiedad, habitaciones, huéspedes). Es la verificación más factible.
- **DGT:** consulta pública de situación tributaria y actividad económica, con consentimiento del host.
- **Municipal:** consulta en el portal de la municipalidad o solicitud de certificación; no todos los cantones tienen API.
- **Documentos:** vigencia, nombre, dirección y actividad; coherencia con la propiedad.
- **Condominio:** revisión documental del reglamento; no se puede verificar la validez sin abogado.
- **Salud/Bomberos:** verificar el documento emitido por la autoridad; no sustituir la inspección.

**No puede verificar sin inspección:** condiciones sanitarias reales, instalaciones eléctricas, rutas de evacuación, extintores, capacidad estructural. Por eso debe exigir certificados oficiales y declaración del host, con indemnidad y causa de suspensión si se detecta falsedad.

### 4.4 Tributación

#### 4.4.1 IVA: hecho generador, lugar y tarifa

La Ley del IVA (Ley 6826, reformada por el Título I de la Ley 9635) grava la venta de bienes y la prestación de servicios realizados en el territorio de la República, de forma habitual, por contribuyentes (arts. 1 y 2) [S12][S13]. Se entienden realizados en Costa Rica, entre otros:

- los servicios prestados por un contribuyente ubicado en Costa Rica (art. 1.2.b.i);
- los servicios cuyo destinatario sea un contribuyente ubicado en Costa Rica, con independencia de dónde esté el prestador (art. 1.2.b.ii);
- los servicios relacionados con bienes inmuebles situados en Costa Rica (art. 1.2.b.iii);
- los servicios digitales o de telecomunicaciones (art. 1.2.c.ii) [S12].

La tarifa general es 13% (art. 10) [S12]. No se identificó una tarifa reducida para hospedaje en las fuentes consultadas [S12][S24]. La base imponible en moneda distinta al colón se determina al tipo de cambio de venta del BCCR vigente al momento del hecho generador (art. 15) [S12].

#### 4.4.2 Hospedaje y depósito

- **Hospedaje de menos de un mes:** es servicio afecto al IVA por regla expresa de la Ley 9416, art. 3 [S14]. El host debe facturar y declarar.
- **Hospedaje de un mes o más:** puede ser arrendamiento de vivienda; si la renta mensual no supera 1,5 salarios base, está exento (Ley 6826, art. 8.9); si supera, el IVA se aplica sobre el total [S12]. La exención exige que el inmueble esté destinado “exclusivamente a viviendas”; si se prestan servicios de hospedaje, la tesis conservadora —**NO VERIFICADO**— es que la exención no aplica y el servicio es gravado. La calificación civil (Ley 7527 vs. Ley 9742) y la fiscal no son idénticas; hay que analizar caso por caso.
- **Depósito de garantía reembolsable:** no es contraprestación por un servicio; es una garantía. Mientras se mantenga en custodia y se devuelva, no hay hecho generador de IVA. No es “exento” en el sentido del artículo 8; es **no sujeto** o fuera del ámbito. La diferencia es técnica y relevante: una exención supone una operación gravada que la ley libera; la no sujeción supone que no hay operación gravada.
- **Depósito aplicado a renta o servicios:** en el momento en que se aplica, hay contraprestación; el IVA se devenga y el host debe facturar. Si el depósito se aplica a renta de hospedaje <1 mes, IVA 13%; si se aplica a servicios adicionales, IVA 13%; si se aplica a renta de vivienda exenta, no.
- **Depósito aplicado a daños:** si es una indemnización compensatoria, la tesis defendible es que no hay prestación de servicios ni venta, por lo que no hay IVA. Pero no hay una exclusión expresa en la ley; la calificación depende de la naturaleza del pago. Si el monto remunera una reparación, limpieza o consumo, sí hay servicio. **NO VERIFICADO:** no se encontró criterio oficial de la DGT sobre este punto.

#### 4.4.3 Comisión de la plataforma

La comisión de 100 bps es contraprestación por un servicio de plataforma/escrow/mediación. Si el servicio se presta o se consume en Costa Rica, está sujeto al IVA del 13% (Ley 6826, arts. 1, 2 y 10) [S12]. La plataforma debe:

- emitir factura electrónica por la comisión;
- separar la comisión del depósito (no facturar el depósito como ingreso propio);
- calcular el IVA sobre la comisión, no sobre el depósito;
- si la comisión se cobra en USDC, convertir a colones al tipo de cambio del BCCR (art. 15) [S12].

Si la plataforma es extranjera y cobra a usuarios costarricenses, el servicio puede calificar como digital transfronterizo; aplican las reglas de percepción/retención del artículo 30 y la Resolución MH-DGT-RES-0036-2025 [S12][S20]. **NO VERIFICADO:** el encuadre exacto de “escrow como servicio digital” vs. “servicio financiero” y el lugar de consumo.

**Matiz sobre servicios financieros:** el artículo 8.5 de la Ley del IVA exime ciertas transferencias y comisiones de entidades financieras fiscalizadas por SUGEF, y el artículo 8.6 exime avales y garantías otorgadas por entidades bancarias [S12]. En el modelo actual, RentTrust no es una entidad financiera fiscalizada y el escrow es no custodial; la tesis conservadora es que la comisión es un servicio tecnológico/administrativo gravado al 13%, no un servicio financiero exento. Si se pretendiera la exención, habría que sostener que la plataforma es una entidad financiera o que el servicio encaja en una exención específica; no se recomienda asumirlo sin opinión legal.

#### 4.4.4 Monto retenido por daños

Hay que distinguir cinco supuestos:

| Supuesto | ¿Hay IVA? | ¿Factura electrónica? | Comentario |
|---|---|---|---|
| Daño al inmueble/mobiliario (indemnización) | Probablemente no | Probablemente no; documento de liquidación | Si es compensación de un daño, no es contraprestación de servicio. NO VERIFICADO. |
| Consumo extra (minibar, llamadas, late check-out) | Sí, 13% | Sí | Es servicio/consumo adicional. |
| Limpieza extraordinaria | Sí, 13% | Sí | Es servicio de limpieza. |
| Renta impaga | Sí, 13% (si hospedaje <1 mes) | Sí | Es contraprestación de hospedaje. |
| Penalidad por cancelación/no-show | Depende | Depende | Si compensa un servicio de reserva, puede ser gravada; si es cláusula penal, analizar. |

La plataforma no debería emitir un aviso único “emita factura por todo monto retenido”. Debe clasificar el reclamo por categoría (DAMAGE, EXTRA_CONSUMPTION, KEYS, OTHER) y aplicar la regla correspondiente. Para daños, el host debe documentar el costo real (factura de reparación, cotización, evidencia fotográfica) y emitir un documento de liquidación; si el huésped es contribuyente y necesita crédito fiscal, se debe analizar la factura de compra o el comprobante aplicable.

#### 4.4.5 Factura electrónica

La Ley 9416, artículo 2, obliga a todos los obligados tributarios a contar con medios electrónicos para registrar transacciones y emitir comprobantes; la factura electrónica es el instrumento idóneo [S14]. El Reglamento de Comprobantes Electrónicos (Decreto 44739-H, 2024) obliga al uso de comprobantes electrónicos a los contribuyentes de la Ley del IVA y de la Ley del Impuesto sobre la Renta (art. 3) [S18]. La Ley 9742, artículo 8.c, obliga al prestatario a “expedir la factura digital desglosada con los servicios prestados” [S2].

Por tanto:

- el host debe emitir factura electrónica por el hospedaje;
- la plataforma debe emitir factura electrónica por su comisión;
- el host debe emitir factura por consumos/servicios adicionales;
- para daños, si no hay hecho generador, no hay obligación de factura de IVA; se usa un documento de liquidación/reconocimiento.

#### 4.4.6 Impuesto sobre la renta

La Ley 7092 grava las rentas de fuente costarricense. Para el host:

- **Renta de capital inmobiliario:** el artículo 27 ter incluye “las provenientes del arrendamiento, subarrendamiento, así como de la constitución o cesión de derechos o facultades de uso o goce de bienes inmuebles” [S15]. La renta imponible es la diferencia entre renta bruta y gastos deducibles; se puede aplicar una reducción del 15% del ingreso bruto sin prueba (art. 29); la tarifa es 15% (art. 31 ter) [S15]. La guía de Hacienda para hospedajes no tradicionales usa este esquema para una casa alquilada por 20 días [S24].
- **Actividad lucrativa:** si el host organiza factores de producción, presta servicios, tiene habitualidad y ánimo de lucro, puede tributar como actividad lucrativa del Título I, con tarifa de 30% para personas jurídicas o escala progresiva para personas físicas (art. 15) [S15]. La frontera entre “renta de capital” y “actividad” es discutible; depende de servicios, habitualidad y organización. **NO VERIFICADO:** el criterio que aplicaría la DGT a un host de Airbnb con servicios.

Para la plataforma:

- la comisión es ingreso de fuente costarricense si el servicio se presta/consume en Costa Rica;
- la sociedad costarricense tributa sobre su renta neta (30% o régimen de MIPYME, según corresponda) [S15];
- los depósitos en custodia son pasivos, no ingresos;
- los montos retenidos que queden en poder de la plataforma (si alguna vez los retiene) podrían ser ingresos o pasivos, según el título jurídico.

#### 4.4.7 Retenciones y servicios transfronterizos

- **Pagos al exterior por servicios:** el artículo 23(e)(iii) de la Ley 7092 prevé retención de 20% (sin representante permanente) o 3% (con representante) para los servicios enumerados en el artículo 11: transporte, comunicaciones, reaseguros, películas, noticias y similares. **No es una retención general para todo servicio tecnológico.** Para honorarios, comisiones y prestaciones de servicios personales sin relación de dependencia, el artículo 59(c) prevé 25%; para intereses, comisiones y gastos financieros, el artículo 59(h) prevé 15% [S15]. La calificación del servicio (tecnológico, financiero, publicidad, soporte) es clave.
- **Remesas al exterior:** el artículo 23(d) remite al artículo 59 para remesas o créditos a favor de beneficiarios domiciliados en el exterior [S15].
- **IVA transfronterizo:** el artículo 30 de la Ley del IVA faculta a la Administración a cobrar el IVA de servicios internacionales por medio de proveedores, intermediarios o emisores de tarjetas; la Resolución MH-DGT-RES-0036-2025 regula los formularios [S12][S20]. La antigua DGT-R-013-2020 fue derogada; no citarla como vigente [S20].
- **Ley 9742, art. 9.c:** si la plataforma procesa el pago del usuario, debe retener y pagar los impuestos de la actividad; es solidariamente responsable si no lo hace [S2]. Si solo procesa el depósito, la aplicación es discutible.

#### 4.4.8 Precios de transferencia

El artículo 81 bis de la Ley 7092 obliga a los contribuyentes que celebren operaciones con partes vinculadas, residentes en Costa Rica o en el exterior, a determinar ingresos, costos y deducciones conforme al principio de libre competencia [S15]. Aplica solo si hay vinculación (matriz, subsidiaria, partes relacionadas) y la valoración produce menor tributación o diferimiento. Si RentTrust contrata servicios con una entidad vinculada extranjera (tecnología, marca, soporte), debe documentar el precio de transferencia. Si no hay partes vinculadas, no aplica.

#### 4.4.9 Reporte DPI de plataformas digitales

La Resolución MH-DGT-RES-0025-2024 implementa el “Modelo de Reglas de Reporte” de la OCDE para operadores de plataformas digitales. Define:

- **Servicio relevante:** alquiler de bienes inmuebles, servicios personales o alquiler de medios de transporte (art. 2.E.5) [S19].
- **Operador de plataforma informante:** el que facilita la prestación de servicios relevantes o la venta de bienes, y es residente, constituido o gestionado en Costa Rica, o no residente que facilita servicios de vendedores residentes en Costa Rica o alquiler de inmuebles situados en Costa Rica (art. 2.C.4) [S19].
- **Vendedor reportable:** el vendedor activo que reside en Costa Rica o en una jurisdicción reportable, o que presta servicios de alquiler de inmuebles situados en Costa Rica (art. 2.D.3) [S19].
- **Debida diligencia:** identificar, verificar y determinar la residencia del vendedor; recopilar la dirección de cada listado de inmuebles (art. 4) [S19].
- **Reporte:** a más tardar el 30 de abril del año siguiente, por el sistema SIIF, con contraprestación trimestral, comisiones retenidas, número de servicios y días de alquiler (art. 5) [S19]. El **31 de enero** es el plazo para brindar al vendedor la información que le corresponde, no el plazo del reporte anual. El plazo del primer reporte (periodo 2025) se extendió del 6 de abril al 6 de mayo de 2026 por la Resolución MH-DGT-RES-0004-2026 [S19].
- **Sanción:** 2% de los ingresos brutos, mínimo 3 y máximo 100 salarios base (art. 7) [S19].
- **Registro:** no hay registro específico; si el operador considera que no está sujeto, debe comunicarlo a la DGT con solicitud firmada y prueba (art. 8) [S19].

**Aplicabilidad a RentTrust:** si la plataforma se limita a custodiar un depósito y no facilita la reserva, el alquiler o el contacto entre host y huésped, podría argumentarse que no es “operador de plataforma” de servicios relevantes. Pero si promociona propiedades, genera enlaces de depósito y participa en el flujo de la reserva, el encuadre es plausible. **NO VERIFICADO:** no se encontró pronunciamiento de la DGT sobre un modelo de solo-depósito. Es una de las preguntas más importantes para el abogado.

#### 4.4.10 Tributos municipales y tasas turísticas

- **Patente municipal:** impuesto por actividad lucrativa, con base y tarifa del cantón (Código Municipal, arts. 88 y 92) [S6].
- **Tasas por servicios municipales:** pueden incluir recolección de residuos, limpieza, seguridad, etc. (art. 83) [S6].
- **Contribuciones especiales:** por obras que beneficien al inmueble (art. 86) [S6].
- **Tasas turísticas:** no se identificó un impuesto nacional específico sobre habitaciones distinto del IVA. Algunos cantones podrían cobrar tasas o contribuciones específicas; **NO VERIFICADO**. La propuesta del Expediente 25.910 (impuesto del 10% a comisiones de plataformas) es un proyecto, no una norma vigente [S28].

#### 4.4.11 Testnet vs. Mainnet/fiat

**Testnet:**

- Los tokens de prueba no tienen valor de mercado ni respaldo; no generan renta ni IVA por sí mismos.
- Si la plataforma cobra dinero real por servicios prestados en Testnet (setup, suscripción, pilotos), ese ingreso sí es gravable.
- Si la plataforma recibe tokens de prueba y luego los convierte en dinero real, el ingreso se realiza al convertir o al recibir el valor.
- No hay obligación de facturar por “depósitos” en Testnet si no hay contraprestación real.

**Mainnet/fiat:**

- Los USDC son un activo con valor; las comisiones y los montos retenidos pueden ser renta.
- Los depósitos en custodia son pasivos; no se reconocen como ingreso hasta que se aplican o se liberan.
- El IVA y la renta se calculan en colones al tipo de cambio del BCCR (Ley 6826, art. 15) [S12].
- El on/off-ramp fiat lo hacen anchors/procesadores regulados; sus obligaciones de KYC/AML son propias. La plataforma debe asignar contractualmente responsabilidades y no asumir que el proveedor cubre todo.
- Si la plataforma procesa el pago del hospedaje, puede activarse la retención del art. 9.c de la Ley 9742 [S2] y el reporte DPI [S19].
- La etiqueta “Mainnet” no crea la obligación; la crea la operación real con valor.

### 4.5 Verificación de la afirmación “Garantía en custodia (exenta de IVA)”

**Texto actual en `frontend/lib/legal-cr.ts`:**

```ts
const custodyLabel = "Garantía en custodia (exenta de IVA)";
```

**Texto actual en `frontend/app/legal/terms/page.tsx`:**

> “**Garantía en custodia (exenta de IVA):** los fondos depositados permanecen en resguardo temporal como garantía reembolsable y no constituyen ingreso gravable ni pago por servicios de hospedaje mientras se mantengan en custodia o sean devueltos al huésped.”

**Evaluación:**

1. **“Exenta de IVA” es incorrecto como categoría.** La exención está en el artículo 8 de la Ley del IVA y supone una operación que, en principio, está gravada pero la ley libera. Un depósito reembolsable no es una operación gravada: es una garantía. Lo correcto es “no sujeto a IVA mientras se mantenga como depósito reembolsable” o “fuera del hecho generador”.
2. **“No constituyen ingreso gravable” es correcto mientras sean un pasivo reembolsable.** Pero si el depósito se aplica a renta, servicios o daños, deja de ser un pasivo y puede convertirse en ingreso/contraprestación. La frase “mientras se mantengan en custodia o sean devueltos” es aceptable, pero no cubre el momento de la retención.
3. **La retención por daños no siempre es “pago por servicios de hospedaje”.** Si es indemnización, no es contraprestación de hospedaje; si es consumo extra, sí. La generalización es incompleta.
4. **El aviso de factura electrónica es demasiado amplio.** “El alojamiento debe emitir factura electrónica por el monto retenido” no distingue daños de servicios. Es correcto para consumo extra/renta; es discutible para daños.

**Redacción sugerida (para revisión legal, no implementada):**

- Etiqueta: `Depósito de garantía reembolsable — no sujeto a IVA mientras permanezca en custodia`.
- Aviso: `Si la retención corresponde a servicios o consumos adicionales, el alojamiento debe emitir factura electrónica. Si corresponde a una indemnización por daños, se emitirá un documento de liquidación del reclamo; consulte el tratamiento fiscal aplicable.`
- En el recibo: separar `Depósito`, `Comisión de plataforma`, `IVA de la comisión`, `Monto retenido`, `Monto devuelto`, `Tratamiento del monto retenido`.

### 4.6 Obligaciones por actor

| Obligación | Host | Huésped | Plataforma |
|---|---|---|---|
| Registro ICT de hospedaje no tradicional | Sí, si es prestatario habitual (Ley 9742, art. 8.a) | No | Si es empresa comercializadora/intermediaria, registro en el registro de empresas (arts. 10-11) [S2] |
| Registro DGT | Sí (art. 8.b) | No | Sí, si es intermediaria (art. 9.a) [S2] |
| Factura electrónica | Sí, por hospedaje y servicios (art. 8.c; Ley 9416; Decreto 44739) | No | Sí, por su comisión (Ley 9416; Decreto 44739) [S2][S14][S18] |
| IVA | Sí, sobre hospedaje <1 mes y servicios; depósito no sujeto mientras reembolsable | No, salvo que sea contribuyente | Sí, sobre comisión; posible IVA transfronterizo [S12] |
| Renta | Sí, sobre utilidad; capital inmobiliario o actividad | No | Sí, sobre comisión [S15] |
| Patente municipal | Sí (Código Municipal, art. 88) | No | No, salvo que tenga establecimiento propio |
| Uso de suelo | Sí (art. 90) | No | Debe exigir/verificar |
| Permiso sanitario | Sí (Ley 5395, art. 317) | No | Debe exigir |
| Bomberos | Sí (Ley 8228, art. 15) | No | Debe exigir |
| Condominio | Sí (Ley 7933, arts. 15, 23, 33) | Sí, respetar reglamento | Debe advertir/verificar |
| Registro de huéspedes | Sí (Ley 8764, art. 181) | Sí, proporcionar identificación para el registro | Puede facilitar plantilla; no sustituye al host |
| Capacidad/publicidad | Sí (Ley 9742, arts. 5.a, 8.d; Ley 7472, art. 34.b) | No | Sí, no permitir anuncios inconsistentes |
| Reporte DPI | No | No | Sí, si califica como operador de plataforma [S19] |
| Retención de impuestos de la actividad | No | No | Sí, si procesa el pago del usuario (Ley 9742, art. 9.c) [S2] |
| Aviso Ley 7600 | No | No | Sí, indicar si cumple o no (art. 9.e) [S2] |
| Datos personales | Sí, para su registro | Sí, derechos | Sí, responsable de sus bases [S23] |
| Consumidor | Sí, información veraz | Sí, pago y cuidado | Sí, información veraz y no cláusulas abusivas [S21] |

### 4.7 Registros, contabilidad y jurisdicción

**Conservación:**

- **Facturas, comprobantes y registros:** 5 años para duplicados (Código Tributario, art. 109) [S16].
- **Libros de contabilidad, correspondencia, facturas y comprobantes:** 5 años desde la fecha o desde el cierre del negocio; si hay juicio pendiente, hasta que termine (Código de Comercio, art. 234.d) [S17].
- **Prescripción tributaria:** 4 años para determinar y exigir el tributo (Código Tributario, art. 51) [S16]. Guardar 5 años cubre el período de prescripción.
- **Prescripción municipal:** 5 años (Código Municipal, art. 82) [S6].
- **Datos personales:** la Ley 8968 permite conservar mientras sean pertinentes; para datos que puedan afectar al titular, no más de 10 años desde los hechos, salvo norma especial (art. 6) [S23]. El registro de huéspedes y las fotos de evidencia deben tener plazo y base legal.

**Contabilidad:**

- El depósito debe registrarse como pasivo/escrow, no como ingreso.
- La comisión debe registrarse como ingreso por servicios, con IVA.
- Las retenciones deben registrarse según su naturaleza (indemnización, servicio, renta).
- Los pagos on-chain deben conciliarse con los registros contables (tx hash, contrato, moneda, tipo de cambio).
- Las facturas electrónicas deben archivarse en XML y representación gráfica.
- Los reportes DPI deben conservarse con la debida diligencia del vendedor.

**Jurisdicción:**

- **Civil/comercial:** tribunales costarricenses; la Ley 7527 tiene reglas propias de competencia y procedimiento.
- **Consumidor:** MEIC y tribunales; los derechos del consumidor son irrenunciables (Ley 7472, art. 32) [S21].
- **Tributario:** DGT, Tribunal Fiscal Administrativo y contencioso administrativo.
- **Municipal:** municipalidad, con recursos administrativos y contencioso.
- **Arbitraje:** una cláusula arbitral debe evaluarse con abogado; no se analizó. Para consumidores, no se debería imponer una jurisdicción extranjera ni renunciar a la jurisdicción costarricense.
- **Mediación:** la plataforma puede ofrecer mediación, pero no debe presentarla como arbitraje vinculante ni como instancia judicial. El huésped conserva su derecho a acudir a MEIC/tribunales.

---

## 5. Acciones de producto y onboarding

### 5.1 Onboarding de anfitriones (habilitación)

1. **Identidad y representación:** cédula física/jurídica, personería, correo, teléfono, dirección.
2. **Registro ICT:** número de inscripción, nombre del prestatario, dirección, habitaciones, máximo de huéspedes. Verificar en el registro público.
3. **DGT/RUT:** situación tributaria, actividad económica (551001, 701001 o 702002, según corresponda), régimen de IVA/renta.
4. **Patente municipal:** número, cantón, actividad, vigencia, dirección. Verificar en portal municipal si existe.
5. **Uso de suelo:** certificado o documento equivalente; validar dirección y uso.
6. **Salud:** permiso sanitario de funcionamiento vigente; validar establecimiento y actividad.
7. **Bomberos:** certificado/constancia o declaración de cumplimiento, según cantón.
8. **Condominio:** reglamento y autorización, si aplica.
9. **Seguro:** póliza de responsabilidad civil (recomendada; **NO VERIFICADO** si es obligatoria para todo hospedaje no tradicional).
10. **Declaración de temporalidad:** tipo de estancia, duración máxima, servicios incluidos.
11. **Si invoca la exclusión del art. 7(b) de la Ley 7527:** solicitar la resolución del ICT publicada en La Gaceta; no aceptar solo la afirmación del host.
12. **Capacidad:** habitaciones y huéspedes, coherente con ICT y anuncios.
13. **Registro de huéspedes:** política y plantilla.
14. **Consentimiento de datos:** finalidad, base legal, plazo, transferencias.
15. **Aceptación de términos y anexo de cumplimiento:** con indemnidad y causa de suspensión.

**Regla de habilitación:** no permitir que se genere un enlace de depósito para una propiedad sin los documentos mínimos. Se puede permitir un modo “borrador” con advertencia, pero no permitir el fondeo.

### 5.2 Listado y publicidad

- Mostrar `N.° de registro ICT`, `capacidad máxima`, `habitaciones`, `tipo de propiedad`, `servicios`, `política de cancelación`, `tiempo de respuesta`, `si cumple Ley 7600`.
- No permitir que el host publique “huéspedes ilimitados” o una capacidad mayor a la registrada.
- Advertir que la capacidad y el uso deben coincidir con la patente, el ICT y el condominio.
- Incluir un aviso de que la plataforma no es el arrendador ni el hotel; solo facilita el depósito.
- Evitar lenguaje de “alquiler de vivienda” si el producto es hospedaje temporal; usar “estancia”, “reserva”, “check-in/check-out”.

### 5.3 Flujo de depósito y reclamos

- Separar `depósito`, `comisión`, `IVA de la comisión`, `monto retenido`, `monto devuelto`.
- En el reclamo, exigir categoría (DAMAGE, EXTRA_CONSUMPTION, KEYS, OTHER), evidencia y monto.
- Asignar tratamiento fiscal por categoría:
  - DAMAGE/KEYS: documento de liquidación; sin IVA salvo que sea reparación/servicio.
  - EXTRA_CONSUMPTION: IVA 13% + factura.
  - OTHER: revisión caso a caso.
- No liberar el depósito al host sin documento de liquidación y evidencia.
- Si hay mediación, el mediador debe aplicar la misma clasificación y dejar constancia.

### 5.4 Fiscalidad y comprobantes

- Motor de IVA para comisión (13%) y para hospedaje cuando corresponda.
- Factura electrónica de la plataforma por comisión; integración con proveedor de facturación.
- Recibo de custodia del depósito (no factura de venta), con monto, moneda, tx hash y política de devolución.
- Aviso condicional al host: “emita factura por servicios/consumos; para daños, documento de liquidación”.
- Recibo de escrow con moneda, tipo de cambio, tx hash y desglose.
- Reporte mensual de IVA y renta para hosts (opcional, valor agregado).
- Calendario de obligaciones: D-104 mensual, D-101 anual, patente municipal, ICT.

### 5.5 DPI y reportes

- Evaluar si RentTrust es “operador de plataforma informante” [S19].
- Si lo es: identificar vendedores reportables, aplicar debida diligencia, recopilar dirección de listados, contraprestación trimestral, comisiones, días de alquiler; reportar por SIIF antes del 30 de abril.
- Si no lo es: documentar la posición y, si se quiere certeza, presentar la solicitud de exclusión del artículo 8 al correo `Info-DPI@hacienda.go.cr` [S19].
- Conservar la evidencia de la debida diligencia y los reportes.

### 5.6 Términos y consentimiento

- Actualizar los términos para:
  - describir la naturaleza temporal del hospedaje;
  - no afirmar “exclusión automática” de la Ley 7527;
  - explicar la Ley 9742 y el registro ICT;
  - explicar el tratamiento del depósito (no sujeto mientras reembolsable; puede ser gravado si se aplica);
  - explicar la comisión y su IVA;
  - explicar la facturación por retenciones;
  - explicar la mediación y la jurisdicción;
  - explicar datos personales y evidencia.
- Mantener el registro de consentimiento (`termsVersion`, `acceptedAt`, IP, user agent), que ya existe.
- Evitar cláusulas abusivas o renuncias de derechos del consumidor (Ley 9742, art. 8.g; Ley 7472, art. 32) [S2][S21].

### 5.7 Datos y evidencia

- Política de privacidad con base legal, finalidad, plazo y destinatarios.
- Consentimiento para fotos de evidencia y registro de huéspedes.
- Minimización: no pedir datos que no se usan.
- Seguridad: cifrado, control de acceso, auditoría.
- Retención: 5 años para defensa/obligaciones; para datos que puedan afectar al titular, 10 años máximo salvo norma especial.
- Procedimiento de derechos (acceso, rectificación, supresión).

### 5.8 Matriz “exigir vs. verificar”

| Documento | Exigir | Verificar | Medio |
|---|---|---|---|
| Cédula/RUT | Sí | Formato y titularidad | Documento + consulta DGT |
| Registro ICT | Sí | Registro público | ICT |
| Patente municipal | Sí | Portal/certificado | Municipalidad |
| Uso de suelo | Sí | Documento y dirección | Municipalidad |
| Permiso sanitario | Sí | Documento y vigencia | Ministerio de Salud |
| Bomberos | Sí | Documento/declaración | Cuerpo de Bomberos |
| Condominio | Sí, si aplica | Reglamento/autorización | Documento |
| Seguro | Recomendado | Póliza vigente | Documento |
| Capacidad | Sí | Coherencia ICT/anuncio | ICT + anuncio |
| Registro de huéspedes | Sí | Plantilla/procedimiento | Documento |

---

## 6. Correcciones a documentos actuales

| Archivo | Texto actual / sección | Problema | Corrección propuesta |
|---|---|---|---|
| `docs/legal-compliance-cr.md` | §2, bullet 2: “Validate property stays are short-term / tourist lodging with fixed check-in and check-out dates (Ley N.º 7527 exclusion).” | Sugiere que las fechas fijas bastan para excluir la Ley 7527. No es así: el art. 7(a) exige “establecimiento similar”; el 7(b) exige calificación del ICT y alquiler “por temporadas”. | Reescribir: “Verificar que la estancia califique como hospedaje no tradicional (Ley 9742, 24 h–1 año) y que no sea arrendamiento de vivienda (Ley 7527). Las fechas fijas no son suficientes. Segmentar 1–29 días, 30–365 días y >365 días.” |
| `docs/legal-compliance-cr.md` | §3, bullet 1: “Keep security deposits segregated as **Garantía en custodia (exenta de IVA)** — never book principal deposits as platform revenue.” | “Exenta” es una categoría incorrecta; el depósito reembolsable está fuera del hecho generador, no exento. | “Mantener los depósitos como pasivo de escrow. Mientras sean reembolsables, no son contraprestación ni hecho generador de IVA. No usar la palabra ‘exenta’; usar ‘no sujeta / fuera del hecho generador’.” |
| `docs/legal-compliance-cr.md` | §3, bullet 3: “Notify lodging hosts in settlement receipts that they must issue a *Factura Electrónica* to the guest for any retained claim amount.” | Es demasiado amplio: no toda retención es contraprestación de servicio. Daños vs. consumo extra vs. renta tienen tratamientos distintos. | “Distinguir: (a) daños/indemnización: documento de liquidación, sin IVA salvo reparación/servicio; (b) consumo extra/limpieza/renta: IVA 13% + factura electrónica; (c) otros: analizar. Incluir la categoría del reclamo en el recibo.” |
| `frontend/lib/legal-cr.ts` | `custodyLabel = "Garantía en custodia (exenta de IVA)"` | Etiqueta fiscal incorrecta y visible al usuario. | `Depósito de garantía reembolsable — no sujeto a IVA mientras permanezca en custodia`. |
| `frontend/lib/legal-cr.ts` | `invoiceNotice`: “El alojamiento debe emitir factura electrónica por el monto retenido...” | No distingue la naturaleza del monto retenido. | Hacer el aviso condicional por categoría; para daños, “documento de liquidación del reclamo”; para consumo extra, “factura electrónica”. |
| `frontend/app/legal/terms/page.tsx` | §1: “...excluido del régimen de arrendamiento de vivienda ordinaria conforme a la Ley N.º 7527.” | Afirmación legal absoluta que puede ser incorrecta para estancias largas o unidades sin servicios. | “El servicio se ofrece para hospedaje temporal. El host declara que la estancia no constituye arrendamiento de vivienda. La calificación depende de la duración, servicios y uso; no se garantiza exclusión automática.” |
| `frontend/app/legal/terms/page.tsx` | §3: “Garantía en custodia (exenta de IVA) ... no constituyen ingreso gravable ni pago por servicios de hospedaje mientras se mantengan en custodia o sean devueltos.” | “Exenta” incorrecto; “no ingreso” correcto solo mientras sea pasivo; no cubre la retención. | “Depósito reembolsable no sujeto a IVA mientras se mantenga en custodia. Si se aplica a renta, servicios o consumos, puede ser gravado. Si se aplica a daños, se analizará su naturaleza indemnizatoria.” |
| `docs/escrow-roles.md` | Roles y lifecycle | No menciona obligaciones de Ley 9742, IVA, facturación, DPI o retención. No es un error legal, pero es una omisión relevante. | Añadir una sección “Cumplimiento” con las obligaciones del host/plataforma y la clasificación fiscal del reclamo. |
| `docs/payment-rails.md` | Rails y fee absorption | No menciona IVA de la comisión, retenciones, DPI ni responsabilidad del art. 9.c. | Añadir “Cumplimiento fiscal y regulatorio” con IVA 13%, factura, retención y DPI. |

**Nota:** no se editó ningún archivo de código ni otro documento; las correcciones son propuestas para revisión.

---

## 7. Preguntas para el abogado

1. **Ley 7527 vs. Ley 9742:** ¿cuál es la frontera para estancias de 1 a 12 meses? ¿La Ley 9742 desplaza la Ley 7527 por especialidad, o la Ley 7527 sigue aplicando si hay vocación de vivienda? ¿Basta el artículo 16 de la Ley 9742 para operar en zona residencial?
2. **“Establecimiento similar” del art. 7(a):** ¿un apartamento operado como Airbnb califica como “establecimiento similar” aunque no tenga recepción? ¿Qué hechos son determinantes?
3. **Art. 7(b):** ¿la calificación del ICT sigue siendo necesaria después de la Ley 9742? ¿La inscripción en el registro de hospedaje no tradicional sustituye la “resolución motivada” del 7(b)?
4. **Plataforma como intermediaria:** ¿RentTrust es “empresa comercializadora o intermediaria” del art. 3.a de la Ley 9742 si solo custodia el depósito y no cobra la renta? ¿Debe inscribirse en el registro de empresas del ICT (arts. 10-11)?
5. **Retención del art. 9.c:** ¿se activa si la plataforma solo recibe el depósito? ¿Qué impuestos debe retener y sobre qué base? ¿Cómo se evita la responsabilidad solidaria?
6. **DPI:** ¿RentTrust es “operador de plataforma informante” bajo la Resolución MH-DGT-RES-0025-2024? ¿La sola generación de un enlace de depósito “facilita” el alquiler? ¿Cómo se solicita la exclusión del art. 8?
7. **Depósito:** ¿es “no sujeto” o “exento” de IVA? ¿Qué documento debe emitir la plataforma al recibirlo y al devolverlo? ¿Cómo se registra contablemente?
8. **Daños:** ¿la retención por daños es indemnización no sujeta a IVA o contraprestación de servicio? ¿Qué documento debe emitir el host? ¿Qué pasa si el huésped es empresa y necesita crédito fiscal?
9. **Comisión:** ¿la comisión de 100 bps está sujeta a IVA 13%? Si la plataforma es extranjera, ¿aplica IVA transfronterizo, retención o ambas? ¿Quién es el contribuyente?
10. **Renta del host:** ¿renta de capital inmobiliario (15%) o actividad lucrativa (30%/escala)? ¿Qué hechos inclinan la balanza? ¿Cómo se deducen comisiones, limpieza, suministros y depreciación?
11. **Municipal:** ¿qué documentos exige el cantón para una patente de hospedaje no tradicional? ¿El certificado de uso de suelo es obligatorio en todos los cantones? ¿Cómo se coordina con Salud y Bomberos?
12. **Condominio:** ¿puede el reglamento prohibir el alquiler de corta estancia? ¿Qué mayoría se requiere? ¿La plataforma puede ser responsable por facilitar una operación prohibida?
13. **Migración:** ¿el registro de huéspedes del art. 181 de la Ley 8764 aplica a un cuarto en vivienda habitada? ¿Qué datos exactos exige el reglamento? ¿Por cuánto tiempo se conservan?
14. **Consumidor:** ¿la cláusula de mediación es oponible al huésped? ¿Cómo se redacta sin renunciar a MEIC/tribunales? ¿La plataforma responde solidariamente por información del host?
15. **Datos:** ¿cómo se documenta el consentimiento para fotos de evidencia y registro de huéspedes? ¿Se pueden transferir datos a proveedores fuera de Costa Rica? ¿Qué plazo de conservación aplica?
16. **Testnet/Mainnet:** ¿cómo se valora el USDC para IVA/renta? ¿Qué pasa si el token no tiene mercado? ¿La comisión en USDC se factura en colones?
17. **SUGEF/AML:** ¿la custodia no custodial y la mediación de disputas requieren registro o autorización? (fuera del alcance de este memo; confirmar).
18. **Seguros:** ¿se exige póliza de responsabilidad civil para hospedaje no tradicional? ¿Qué cobertura recomienda?
19. **Proyectos:** ¿cómo afectaría el Expediente 25.910 (10% a comisiones) si se aprobara? ¿Y el 23.766?
20. **Prueba:** ¿qué evidencia debe conservar la plataforma para defender una retención por daños ante MEIC/tribunales?

---

## 8. Proyectos de ley y desarrollos no vigentes

| Iniciativa | Contenido | Estado | Efecto si se aprueba | Fuente |
|---|---|---|---|---|
| Expediente 23.766 | Reforma integral a la Ley 9742; según la prensa, busca corregir el registro y las sanciones | En trámite; no vigente | Podría cambiar registro, sanciones y obligaciones de plataformas | [S29] (secundaria) |
| Expediente 25.910 | Impuesto especial del 10% sobre comisiones, tarifas y otros ingresos de plataformas que intermedian hospedaje; registro de plataformas extranjeras; posibles límites municipales | Presentado en nov. 2026; no vigente | Aumentaría el costo fiscal de la comisión y crearía nuevas obligaciones | [S28] (secundaria) |

**Advertencia:** no se verificó el estado exacto en comisión ni la numeración de ambos expedientes en el sistema de la Asamblea Legislativa. No deben citarse como derecho vigente. No existe un impuesto nacional específico del 10% sobre comisiones; aplican el IVA (13%) y, si corresponde, el régimen de renta.

---

## 9. Fuentes oficiales

Todas las fuentes fueron consultadas el **6 de diciembre de 2026**. Las URLs de SCIJ/SINALEVI pueden redirigir; se conserva la referencia oficial.

| ID | Norma / documento | Autoridad | URL | Uso en este memo |
|---|---|---|---|---|
| S1 | Ley 7527, Ley General de Arrendamientos Urbanos y Suburbanos | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=23655&nValor3=132422 | Arts. 4, 7, 59, 70-71 |
| S2 | Ley 9742, Ley Marco para la Regularización del Hospedaje No Tradicional | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=90073 | Arts. 2, 3, 8-11, 14, 16 |
| S3 | Decreto 43154-H-TUR, Reglamento a la Ley 9742 | ICT / Hacienda | https://www.ict.go.cr/no_tradicional/Decreto-43154-H-TUR%20Reglamento%20LMHNT.PDF | Arts. 4-11 |
| S4 | Ley 6990, Ley de Incentivos para el Desarrollo Turístico | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=1388 | Arts. 3, 4, 7 |
| S5 | Decreto 44256-MEIC-TUR, Reglamento de Empresas de Hospedaje Turístico | ICT | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=100937 | Arts. 1, 6-9, 13 |
| S6 | Ley 7794, Código Municipal | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=40197 | Arts. 77, 82, 88, 90, 90 bis, 92 |
| S7 | Ley 4240, Ley de Planificación Urbana | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=35669 | Arts. 1-2 |
| S8 | Ley 5395, Ley General de Salud | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=6581 | Art. 317 |
| S9 | Ley 8228, Ley del Benemérito Cuerpo de Bomberos | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?nValor1=1&nValor2=48308&nValor3=51437 | Art. 15 |
| S10 | Ley 7933, Ley Reguladora de la Propiedad en Condominio | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=31131&nValor3=86472 | Arts. 15, 23, 33-34 |
| S11 | Ley 8764, Ley General de Migración y Extranjería | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=66139 | Arts. 181-182 |
| S12 | Ley 6826, Ley del Impuesto al Valor Agregado | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=32526&nValor3=143566 | Arts. 1, 2, 3, 8.9, 10, 15 |
| S13 | Ley 9635, Fortalecimiento de las Finanzas Públicas | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=87720 | Títulos I y II |
| S14 | Ley 9416, Ley para Mejorar la Lucha contra el Fraude Fiscal | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=83186 | Arts. 2 y 3 |
| S15 | Ley 7092, Ley del Impuesto sobre la Renta | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=10969 | Arts. 15, 23, 27 ter, 29, 31 ter, 59, 81 bis |
| S16 | Ley 4755, Código de Normas y Procedimientos Tributarios | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=6530 | Arts. 51, 109 |
| S17 | Ley 3284, Código de Comercio | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=6239 | Art. 234.d |
| S18 | Decreto 44739-H, Reglamento de Comprobantes Electrónicos | Hacienda / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=103206 | Arts. 1-3 |
| S19 | MH-DGT-RES-0025-2024, reporte DPI | DGT / Hacienda / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=103181 | Arts. 1-8 |
| S20 | MH-DGT-RES-0036-2025, formularios de IVA transfronterizo | DGT / Hacienda / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=105248 | Resolución completa |
| S21 | Ley 7472, Ley de Promoción de la Competencia y Defensa Efectiva del Consumidor | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=26481 | Arts. 32(c), 34(b), 35 |
| S22 | Ley 7600, Igualdad de Oportunidades para las Personas con Discapacidad | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=23261 | Referencia de accesibilidad |
| S23 | Ley 8968, Protección de la Persona frente al Tratamiento de sus Datos Personales | Asamblea Legislativa / SCIJ | https://pgrweb.go.cr/scij/Busqueda/Normativa/Normas/nrm_texto_completo.aspx?param1=NRTC&nValor1=1&nValor2=70975 | Arts. 2, 5, 6, 9 |
| S24 | Deberes tributarios sobre hospedajes no tradicionales (guía 2024) | Ministerio de Hacienda / DGT | https://www.hacienda.go.cr/docs/DeberestributariosHospedajesNoTradicionales.pdf | Códigos 551001, IVA 13%, D-104, renta |
| S25 | Registro de Hospedaje No Tradicional | ICT | https://www.ict.go.cr/es/servicios-institucionales/registro-de-hospedaje-no-tradicional.html | Requisitos, registro público, actualización |
| S26 | Declaratoria Turística | ICT | https://www.ict.go.cr/es/servicios-institucionales/declaratoria-turistica.html | Requisitos y naturaleza voluntaria |
| S27 | Consulta DGT MH-DGT-DNTI-DCN-CONS-00000038-2026 (copia secundaria) | DGT / firma privada | https://arayayduran.com/2026/10/15/mh-dgt-dnti-dcn-cons-00000038-2026/ | Criterio sobre comisión de intermediación digital; **NO VERIFICADO en fuente oficial** |
| S28 | “Frente Amplio propone reformar la legislación para los hospedajes turísticos no tradicionales” (nov. 2026) | Delfino.cr | https://delfino.cr/2026/11/frente-amplio-propone-reformar-la-legislacion-para-los-hospedajes-turisticos-no-tradicionales | Expediente 25.910; fuente secundaria |
| S29 | “Ley 9742: qué exige para alquilar por Airbnb en Costa Rica” (2026) | Entre Anfitriones | https://www.entreanfitriones.org/blog/ley-9742-airbnb-costa-rica | Expediente 23.766; fuente secundaria |
| S30 | “Registro obligatorio para quienes dan hospedaje a personas extranjeras” | López y Valverde Abogados | https://lopezyvalverde.com/registro-obligatorio | Datos del registro de huéspedes; fuente secundaria |
| S31 | “El auge inmobiliario y la falta de regulación de los agentes de bienes raíces en Costa Rica” (jun. 2026) | Delfino.cr | https://delfino.cr/2026/06/el-auge-inmobiliario-y-la-falta-de-regulacion-de-los-agentes-de-bienes-raices-en-costa-rica | Corretaje inmobiliario; fuente secundaria |
| S32 | “Servicios de Prevención” (Reglamento de la Ley 8228) | Cuerpo de Bomberos de Costa Rica | https://www.bomberos.go.cr/inicio/servicios/prevencion | Decreto 37615-MP, NFPA, inspecciones |

**Nota sobre S27:** la consulta de la DGT es interesante porque sostiene que la comisión por intermediación digital está sujeta al IVA cuando se consume en Costa Rica, pero el PDF oficial no estaba disponible al momento del corte (sitio de la firma suspendido). No se usa como base de una afirmación legal; se lista como referencia a verificar.

---

## 10. Anexo: textos clave

### 10.1 Ley 7527, artículo 7 (exclusiones)

> “Se excluyen del ámbito de aplicación de esta ley:
> a) Los hoteles, las pensiones, las hospederías, los internados y los establecimientos similares, en cuanto a los usuarios de sus servicios.
> b) Las viviendas y los locales con fines turísticos, ubicados en zonas aptas para ese destino, según los califique el Instituto Costarricense de Turismo, mediante resolución motivada, siempre que se alquilen por temporadas. Esa resolución se publicará en el diario oficial.” [S1]

### 10.2 Ley 7527, artículo 70 (plazo mínimo)

> “La duración del arrendamiento no podrá ser inferior a tres años. Se entenderán convenidos por el plazo de tres años, los arrendamientos para los que se haya estipulado una duración inferior o no se haya fijado el plazo de duración.” [S1]

### 10.3 Ley 9742, artículo 8 (obligaciones del prestatario)

> “a) Realizar la inscripción como prestatario del servicio de hospedaje no tradicional ante el Instituto Costarricense de Turismo (ICT).
> b) Inscribirse ante la Dirección General de Tributación como contribuyente, para el pago de los impuestos establecidos por ley.
> c) Expedir la factura digital desglosada con los servicios prestados, de acuerdo con los precios pactados o convenidos.” [S2]

### 10.4 Ley 9742, artículo 9 (obligaciones de la plataforma)

> “a) Inscribirse ante la Dirección General de Tributación, para el pago de los impuestos establecidos por ley.
> b) Facilitar la información requerida, por instituciones del Estado, sobre prestatarios...
> c) Retener y pagar a la Dirección General de Tributación en caso de que el pago del usuario se realice por medio de su plataforma de servicio, lo correspondiente a los impuestos establecidos por ley para desarrollar la actividad comercial. Las empresas comercializadoras o intermediarias serán solidariamente responsables en caso de que dicha retención aplique sin que se realice el pago de dichos impuestos.
> d) Advertir, por medio de un aviso en sus plataformas de intermediación, a los prestatarios... del cumplimiento de las obligaciones señaladas en el artículo 8.
> e) Especificar, en sus plataformas de intermediación, si los servicios de hospedaje no tradicional ofrecidos cumplen o no con la Ley N.º 7600...” [S2]

### 10.5 Ley 9416, artículo 3 (hospedaje <1 mes)

> “Todo arrendamiento de bienes inmuebles de uso habitacional, por períodos inferiores a un mes, se considerará como un servicio afecto al Impuesto General sobre las Ventas, Ley N.º 6826...” [S14]

### 10.6 Ley 6826, artículo 8.9 (arrendamiento de vivienda)

> “Los arrendamientos de inmuebles destinados exclusivamente a viviendas... siempre y cuando el monto de la renta mensual sea igual o inferior al uno coma cinco (1,5) del salario base. Cuando el monto de la renta mensual exceda del uno coma cinco (1,5) del salario base, el impuesto se aplicará al total de la renta.” [S12]

### 10.7 Código Municipal, artículo 88 (patente)

> “Para ejercer cualquier actividad lucrativa, los interesados deberán contar con la licencia municipal respectiva, la cual se obtendrá mediante el pago de un impuesto, sea vencido o por adelantado. Dicho impuesto se pagará durante todo el tiempo en que se haya ejercido la actividad lucrativa o por el tiempo que se haya poseído la licencia, aunque la actividad no se haya realizado.” [S6]

### 10.8 Código Municipal, artículo 90 (denegación)

> “La licencia municipal referida en el artículo anterior solo podrá ser denegada cuando la actividad sea contraria a la ley, la moral o las buenas costumbres, cuando el establecimiento no haya llenado los requisitos legales y reglamentarios o cuando la actividad, en razón de su ubicación física, no esté permitida por las leyes o, en su defecto, por los reglamentos municipales vigentes.” [S6]

### 10.9 Ley General de Salud, artículo 317

> “Ninguna autoridad podrá conceder permiso o patente a los propietarios o administradores de cualquier local o establecimiento destinado a la vivienda transitoria o permanente de personas, tales como hoteles, pensiones, hospederías, internados y similares que no reúnan los requisitos exigidos por las normas sanitarias que dicte el Poder Ejecutivo.” [S8]

### 10.10 Ley 8228, artículo 15

> “Las autoridades competentes, en el momento de verificar los requisitos para otorgar permisos de funcionamiento, realización de actividades, ejercicio del comercio, patentes, aprobación de planos o diseños y otros de similar naturaleza, revisarán si el administrado cumple lo dispuesto en el artículo anterior.” [S9]

### 10.11 Ley 7933, artículo 15

> “Los propietarios de fincas filiales podrán establecer a su costa servicios para su uso exclusivo... Usarán su propiedad de acuerdo con su destino conforme a la escritura constitutiva... No podrán destinarla a usos contrarios a la ley, la moral o las buenas costumbres, ni hacerla servir a otro objeto que el convenido expresamente. No podrán efectuar acto ni incurrir en omisión que perturbe la tranquilidad de los demás propietarios...” [S10]

### 10.12 Ley 8764, artículo 181

> “Salvo disposición expresa en contrario, los propietarios, administradores, gerentes, encargados o responsables de hoteles y de otros sitios de hospedaje deberán llevar un registro de las personas que se alojen en sus establecimientos. Este registro estará a disposición de la Policía de Migración y Extranjería... Los datos que dicho registro deberá contener se determinarán por reglamento.” [S11]

### 10.13 Código Tributario, artículo 109 (conservación)

> “Los contribuyentes o los responsables deberán conservar los duplicados de estos documentos por un plazo de cinco años.” [S16]

### 10.14 Código de Comercio, artículo 234.d

> “Conservar los libros de contabilidad desde que se inician hasta cinco años después del cierre del negocio y conservar igualmente la correspondencia, las facturas y los demás comprobantes, por un período no menor de cinco años, contado a partir de sus respectivas fechas, salvo que hubiera juicio pendiente en que esos documentos se hubieran ofrecido como prueba.” [S17]

---

## 11. Conclusión operativa

RentTrust puede operar un depósito de garantía no custodial para hospedaje temporal, pero el modelo actual mezcla tres regímenes que no son intercambiables:

1. **Hospedaje no tradicional (Ley 9742):** registro ICT, registro DGT, factura, avisos, posible retención y reporte DPI.
2. **Arrendamiento de vivienda (Ley 7527):** plazo mínimo, prórroga, garantías y derechos irrenunciables si la estancia se recalifica.
3. **Consumo/turismo (IVA, Ley 9416, Ley 7472):** IVA 13%, factura electrónica, información veraz y responsabilidad por publicidad.

Antes de Mainnet, las tres decisiones más urgentes son:

1. **Definir y documentar la frontera 1–29 / 30–365 / >365 días** y bloquear los casos que parezcan arrendamiento de vivienda.
2. **Resolver si RentTrust es intermediaria de la Ley 9742 y operador DPI**, con opinión legal y, si aplica, registro y reporte.
3. **Corregir la etiqueta “exenta de IVA”** y el aviso de factura por retenciones, distinguiendo daños, consumos y renta.

---

**Descargo final:** este memo es un insumo de investigación, no una opinión legal. Las conclusiones deben ser validadas por un abogado costarricense con acceso a los hechos completos, los contratos y las autoridades competentes. Las normas y criterios pueden cambiar después del 6 de diciembre de 2026.
