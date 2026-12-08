# Cómo Funciona RentTrust — Guía en Lenguaje Simple ("Para Dummies")

> **English version:** [How RentTrust Works (Plain-Language Guide)](how-renttrust-works-en.md)  
> **Documentos técnicos y legales de referencia:** [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) · [Roles del Escrow](../architecture/escrow-roles.md) · [Rieles de Pago](../payments/payment-rails.md) · [Análisis PSAV](../legal/psav-regulatory-analysis.md)

Esta guía explica **todas las decisiones de arquitectura y regulación** de RentTrust en español simple, con analogías cotidianas, cero jerga sin explicar y respuestas directas a cada pregunta abierta.

---

## El resumen en 30 segundos

RentTrust gestiona **depósitos de garantía para alquileres temporales** (como el depósito que deja un huésped al alquilar una casa vacacional por si se rompe algo).

En lugar de guardar ese dinero en una cuenta bancaria propia de RentTrust, el dinero se guarda en una **"caja fuerte digital" (un escrow on-chain)** en la blockchain de Stellar usando **USDC** (un dólar digital que siempre vale ~\$1 USD).

- Si la estadía termina bien, la caja fuerte le devuelve el depósito al huésped.
- Si algo se daña, el anfitrión puede hacer un reclamo parcial; el huésped tiene 48 horas para aceptar o disputar, y un mediador decide el reparto justo.
- **Hoy estamos en Stellar Testnet** (dinero de prueba para el piloto en Costa Rica). Antes de salir a **Mainnet** (dinero real), abogados locales deben confirmar varios puntos listados abajo.

---

## Parte 1: Las 3 preguntas y decisiones clave de arquitectura (ADR 0001)

[ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) plantea tres preguntas fundamentales. Aquí está cada pregunta, la decisión exacta que tomamos y **por qué**.

### Pregunta 1: ¿Quién provee la caja fuerte digital (escrow) — Trustless Work o nuestro propio contrato en Soroban?

- **Respuesta corta (Aceptada — Decisión D1):** **Usar Trustless Work. NO construir nuestro propio contrato.**
- **En español simple:**
  - Un "contrato en Soroban" sería programar nuestra propia caja fuerte digital desde cero en la blockchain de Stellar.
  - **Trustless Work** es un proveedor especializado que ya construyó y probó exactamente este tipo de caja fuerte digital, con roles, pasos de depósito/liberación y resolución de disputas.
- **Por qué elegimos Trustless Work:**
  - Construir nuestro propio contrato toma meses, exige pagar una auditoría externa de seguridad muy costosa y requiere mantenimiento permanente.
  - **Un solo error de programación en un contrato propio podría hacer que se pierda el dinero real de los usuarios.**
- **El costo / compromiso (trade-off):**
  - Dependemos de que Trustless Work esté disponible y cobra una comisión de protocolo del **0.3%** (adicional a la comisión de RentTrust).
  - Solo reconsideraríamos hacer un contrato propio si Trustless Work no pudiera soportar alguna regla que necesitemos o se convirtiera en un riesgo de negocio.

---

### Pregunta 2: ¿Qué llaves secretas tiene la plataforma y qué puede hacer cada una?

- **Respuesta corta (Aceptada — Decisión D2):** El servidor (backend) de RentTrust guarda **4 llaves secretas**. Cada llave tiene un poder distinto — y una de ellas (el secreto de la app de billeteras) hoy es muchísimo más poderosa que las demás.

| # | Nombre de la llave (y variable) | Analogía simple | Qué SÍ puede hacer | Qué NO puede hacer |
| --- | --- | --- | --- | --- |
| 1 | **Release signer** (`TRUSTLESS_WORK_RELEASE_SIGNER_SECRET`) | **El botón de devolver el depósito** | Liberar el dinero al huésped cuando el anfitrión aprueba el checkout o vence el plazo de revisión. | Cambiar quién recibe el dinero ni el monto en una liberación normal. Sí puede abrir una disputa. |
| 2 | **Dispute resolver** (`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`) | **El árbitro / mediador** | Solo cuando existe una disputa abierta, firmar el reparto final (ej. 30% anfitrión, 70% huésped). El contrato le permite pagar a **cualquier dirección**. | Mover un depósito antes de que haya una disputa abierta. |
| 3 | **Sponsor** (`STELLAR_SPONSOR_SECRET_KEY`) | **El que paga los sellos / comisiones** | Pagar las micro-comisiones de la red Stellar y patrocinar cuentas/trustlines de USDC para que huéspedes y anfitriones nunca tengan que comprar cripto (XLM). | Tocar o mover el dinero del depósito. |
| 4 | **Wallet app secret** (`EMBEDDED_WALLET_APP_SECRET`) | **La llave maestra (la más poderosa hoy)** | Firmar *cualquier* transacción en blockchain *como si fuera cualquier usuario* a través de Privy (`raw_sign`). | **Nada la limita** más allá de lo que puede hacer la propia billetera del usuario. |

- **Por qué importa esto:**
  - Como la llave #4 puede firmar en nombre tanto del huésped como del anfitrión, **tener las 4 llaves juntas le da a la plataforma control práctico sobre todo el flujo de fondos**.
  - **Las llaves #1 y #2 juntas alcanzan para desviar un depósito:** la #1 abre una disputa y la #2 envía el dinero a cualquier dirección, sin firma del huésped ni del anfitrión.
  - **Cómo deben protegerse (decidido en el ADR 0001, D2; aún no implementado):** Guardar las 4 en un gestor de secretos seguro, nunca usar copias compartidas de desarrollo en producción, tener un plan de rotación y registrar un log de auditoría cada vez que se usan. La decisión está tomada. El almacenamiento de secretos, la rotación y el log de auditoría siguen pendientes (ver Parte 4).
  - La llave #4 solo deja de ser una "llave maestra de usuarios" cuando pasemos la firma al propio usuario (ver Pregunta 3).

---

### Pregunta 3: ¿Podemos llamar al producto "no custodial" (non-custodial) si usamos billeteras de servidor de Privy?

- **Respuesta corta:** **NO — hoy NO podemos llamar a RentTrust "no custodial".**
- **Qué significa realmente "no custodial":**
  - "No custodial" es una **clasificación legal**, no una etiqueta de marketing ni de tecnología. Significa: *"Solo el usuario tiene la llave de su billetera; la empresa literalmente no puede mover su dinero sin su aprobación directa."*
- **Qué hace nuestro código hoy** (`frontend/server/wallet/embedded-wallet.ts`):
  - Cuando un huésped o anfitrión se registra, RentTrust le crea una **billetera de servidor en Privy**.
  - Esa billetera se crea **sin** una llave de autorización controlada por el usuario.
  - Cuando hay que firmar una transacción, nuestro backend llama a Privy (`raw_sign`) usando la llave maestra (#4) y firma **automáticamente por el usuario**, sin pedirle aprobación en cada firma.
- **Decisión D3a — Qué decimos hoy (Aceptada — aplica de inmediato):**
  - **Nunca usar la palabra "no custodial" / "non-custodial"** en la interfaz, marketing, términos legales ni documentación.
  - En su lugar, describir el modelo exactamente como es:
    > *"Los depósitos se mantienen en un escrow on-chain; RentTrust tiene las llaves que los liberan y resuelven las disputas."*
  - Solo podremos reconsiderar este texto cuando pasemos la firma al usuario **y** los abogados confirmen la clasificación.
- **Decisión D3b — Qué hacemos antes de Mainnet / dinero real (Propuesta — pendiente de abogados):**
  - Mantener las billeteras de servidor de Privy **únicamente para el piloto en Testnet** (dinero de prueba).
  - Antes de lanzar en **Mainnet** (dinero real), elegir uno de estos 3 caminos junto con asesoría legal:

| Opción | ¿Quién aprueba cada transacción? | Esfuerzo técnico | Experiencia para usuarios normales | Panorama legal / regulatorio |
| --- | --- | --- | --- | --- |
| **A. Mantener firma en servidor (actual)** | El backend de RentTrust | Ninguno | La más fácil | **Máximo riesgo.** Probablemente tratado como custodial / regulado bajo Ley N.º 7786 (SUGEF). |
| **B. Firma autorizada por el usuario en Privy (Recomendada)** | La sesión o dispositivo del propio usuario | Medio | Fluida (sin instalar wallets cripto) | **El argumento más fuerte para ser "no custodial".** Objetivo recomendado antes de Mainnet. |
| **C. Billetera externa (Freighter, passkey)** | La billetera externa del usuario | Medio–Alto | La más difícil (la mayoría de viajeros no usa wallets cripto) | La más limpia legalmente, pero peor experiencia de registro. |

---

## Parte 2: Cómo fluye el dinero, los depósitos y las comisiones

### 1. Cómo entra y sale el dinero real (Colones / USD) sin que RentTrust toque dinero fiat

RentTrust **nunca guarda dinero fiat** (colones o dólares tradicionales en una cuenta bancaria propia). Terceros regulados hacen la conversión:

- **Entrada de dinero (On-ramp: Banco/Tarjeta → USDC):**
  - **Costa Rica (SINPE / bancos locales):** Un *Anchor* regulado en Stellar recibe CRC/USD por SINPE y deposita USDC directamente en la billetera del huésped.
  - **Tarjetas (Visa/Mastercard):** Un proveedor regulado (como MoonPay o Ramp Network) procesa la tarjeta bajo su propio KYC/PCI-DSS y entrega USDC directamente en la billetera del huésped.
- **Salida de dinero (Off-ramp: USDC → Banco/SINPE):**
  - Cuando el escrow libera el dinero, el anchor o riel de pago convierte los USDC de vuelta a CRC/USD y los envía a la cuenta bancaria o SINPE del huésped o del anfitrión.
- **Hoy en Testnet:** `TestnetMockRailProvider` simula 0% de comisión en SINPE y 2.9% + \$0.30 en tarjetas usando USDC de prueba.

### 2. El ciclo de vida de un depósito en 5 pasos

1. **Crear y fondear (Deploy & Fund):** El huésped acepta los términos legales, paga por SINPE o tarjeta, y los USDC quedan bloqueados en el escrow de Trustless Work. Los roles (quién es anfitrión, quién es huésped, quién es mediador) quedan **fijos una vez que el escrow tiene fondos**. Eso no protege un depósito en disputa: las llaves de RentTrust todavía pueden enviarlo a cualquier dirección.
2. **Checkout limpio (Camino feliz):** Termina la estadía sin daños. El anfitrión aprueba (`approveMilestone`) y el **Release signer** de RentTrust libera el depósito completo (menos comisiones on-chain) de vuelta al huésped. Si el anfitrión no responde antes de que venza la ventana de revisión, una tarea automática (*cron*) libera el dinero al huésped automáticamente.
3. **Reclamo parcial por daños (Reloj de 48 horas):** Si el anfitrión reporta un daño, el huésped tiene **48 horas** para responder:
   - **El huésped acepta:** Se abre formalmente la disputa (requisito de Trustless Work para poder dividir fondos) y la plataforma ejecuta el reparto acordado.
   - **El huésped rechaza / disputa:** Un mediador humano revisa las pruebas, decide el reparto y el **Dispute resolver** de RentTrust firma ese reparto final on-chain.
   - **El huésped no responde en 48h:** El cron automático escala el reclamo a mediación.
4. **Cancelación antes del check-in:** Se libera el monto completo al huésped, menos comisiones on-chain.
5. **Comisiones:**
   - **Comisión de protocolo de Trustless Work:** `0.3%`
   - **Comisión de RentTrust:** `1%` por defecto (configurable con `TRUSTLESS_WORK_PLATFORM_FEE_PERCENT`)
   - **Comisión de red Stellar:** La paga la llave **Sponsor** de RentTrust para que los usuarios nunca necesiten XLM.
   - **¿Quién paga las comisiones de SINPE / tarjeta?** Configurable por política:
     - `HOST_ABSORBS`: El anfitrión asume la comisión; el huésped paga solo el monto exacto del depósito.
     - `GUEST_PAYS`: El huésped paga depósito + comisión; el anfitrión paga 0.
     - `PLATFORM_ABSORBS`: RentTrust absorbe la comisión.

---

## Parte 3: Regulación en Costa Rica (Ley 10961 / PSAV / SUGEF) — Para Dummies

> **Aviso importante:** Este es un resumen en lenguaje simple de [psav-regulatory-analysis.md](../legal/psav-regulatory-analysis.md) para alinear al equipo. **NO es asesoría legal.** Abogados en Costa Rica deben confirmar todas las conclusiones antes de salir a Mainnet.

### ¿Qué es la Ley 10961 y qué es un "PSAV"?

- **PSAV** significa **Proveedor de Servicios de Activos Virtuales** (en simple: cualquier negocio que maneja criptoactivos o stablecoins como USDC para terceros).
- La **Ley N.º 10961** (que agrega el **artículo 15 quater** a la ley contra el lavado de dinero, **Ley N.º 7786**) obliga a los PSAV que operan como negocio en Costa Rica a **inscribirse ante la SUGEF** y cumplir reglas de prevención de lavado de dinero (AML) y conocimiento del cliente (KYC).
- **Dato clave:** La inscripción ante SUGEF **NO es una licencia de operación**, sino un registro de supervisión. Sin embargo, **los bancos y entidades reguladas tienen prohibido por ley mantener relaciones comerciales con un PSAV no inscrito** (multas de 0.5% a 2% del patrimonio del banco). En la práctica: si RentTrust es considerado PSAV y no se inscribe, **nos pueden cortar el acceso a bancos, SINPE y anchors**.

### ¿Por qué RentTrust podría clasificarse como PSAV hoy?

La ley cubre a cualquier negocio que realice alguna de estas 4 actividades:
1. Intercambio entre cripto y dinero tradicional (*Riesgo bajo para nosotros*, porque lo hacen los anchors/tarjetas, no RentTrust).
2. Transferencias de activos virtuales (*Riesgo medio a alto*, porque nuestro backend firma y envía las transacciones de fondeo, liberación y disputa).
3. **"Custodia, depósito, administración o control, por cualquier medio, de activos virtuales"** (*Riesgo ALTO hoy*, porque nuestro backend tiene el Release signer, el Dispute resolver y la llave maestra de Privy que firma por todos los usuarios).
4. Emisión o venta de activos virtuales (*No aplica* — no emitimos ningún token).

**Postura de trabajo actual:** Tratar a RentTrust como **un probable PSAV** mientras sigamos usando firma en servidor (Opción A).

### Las 6 preguntas abiertas para abogados — Explicadas y respondidas con nuestra postura actual

En [psav-regulatory-analysis.md](../legal/psav-regulatory-analysis.md#7-questions-for-counsel) hay 6 preguntas legales abiertas. Aquí explicamos qué significa cada una en español simple y cuál es nuestra postura técnica de trabajo hasta que un abogado las cierre:

| # | Pregunta para abogados | Qué significa en español simple | Nuestra postura técnica actual (mientras los abogados confirman) |
| --- | --- | --- | --- |
| **1** | ¿El release signer, el dispute resolver y la firma en servidor cuentan como *"control, por cualquier medio"* (inciso iii)? | El dinero está en un contrato inteligente, pero nuestras llaves pueden desviarlo. ¿Tener las llaves de liberación/árbitro + firmar por los usuarios hace que la ley diga que "controlamos" el dinero? | **Asumir que SÍ por ahora.** Un regulador mira quién puede mover los fondos en la práctica, no solo el diseño del contrato. Pasar a la Opción B (firma del usuario) reduce mucho este riesgo. |
| **2** | Si pasamos a firma autorizada por el usuario (Opción B), ¿sigue aplicando el inciso ii (*transferencias de activos virtuales*) porque nuestro backend envía las transacciones? | Aunque el usuario apruebe cada firma desde su propio teléfono/sesión, ¿el hecho de que nuestro servidor reenvíe la transacción a Stellar nos sigue convirtiendo en PSAV? | **Posiblemente SÍ — deben confirmarlo abogados.** Pasar a Opción B elimina nuestra "llave maestra de usuario" (inciso iii), pero no elimina automáticamente el inciso ii. |
| **3** | ¿Debemos inscribirnos ante SUGEF como PSAV desde ya por precaución, dado que no es una licencia? | ¿Conviene registrarnos preventivamente para que bancos, SINPE y anchors no nos cierren las puertas? | **Inclinarse por inscribirse si los abogados confirman que entramos en alcance** (o si los socios bancarios lo exigen). Habilita relaciones bancarias, aunque trae obligaciones completas de AML/KYC. |
| **4** | ¿Necesitamos un oficial de cumplimiento dedicado, o puede la SUGEF autorizar una estructura más pequeña para nuestro volumen inicial? | ¿Un equipo pequeño en etapa piloto puede tener una estructura de cumplimiento más liviana autorizada por SUGEF en vez de contratar un oficial tiempo completo desde el día 1? | **Consultar con abogados y SUGEF.** La ley permite una estructura proporcional al riesgo autorizada por SUGEF, lo cual podría encajar con un piloto pequeño. |
| **5** | ¿Cómo aplican los umbrales, el *Travel Rule* y el plazo de adecuación de 6 meses del Acuerdo SUGEF 13-19 (v7, 11 nov 2026), y cuál es el trámite de inscripción PSAV (dado que SUGEF 11-18 v12 aún omite el art. 15 quater)? | El reglamento AML de CONASSIF ya está vigente (**SUGEF 13-19 v7**): **clientes habituales** (anfitriones) requieren KYC completo; **clientes ocasionales** (huéspedes) activan KYC desde **US\$1,000** (único o acumulado en el mes), con trazabilidad mínima (*Travel Rule*) aun debajo de US\$1,000 (distinto de los US\$10,000 del art. 81). El formulario operativo de inscripción PSAV aún falta en SUGEF 11-18. | **Diseñar para KYC habitual (anfitriones) + suma mensual de US\$1,000 (huéspedes) + trazabilidad bajo umbral.** Confirmar con abogados/SUGEF cómo opera el *Travel Rule* junto al anchor regulado, la fecha exacta de adecuación (~mayo 2027) y el canal de registro PSAV. |
| **6** | ¿Cómo cumplimos la obligación legal de *congelar de inmediato* activos de personas sancionadas si el dinero ya está bloqueado en un escrow on-chain? | Si el gobierno ordena congelar hoy el depósito de una persona investigada, nuestro escrow actual en Trustless Work no tiene botón de "congelar" (abrir una disputa bloquea la liberación normal, pero no lo diseñamos ni probamos como congelamiento). ¿Cómo cumplimos la ley? | **Requiere un nuevo ADR y guía legal.** Hoy no tenemos una forma probada de congelar un escrow ya fondeado; debemos diseñar un mecanismo de retención/congelamiento AML antes de Mainnet. |

---

## Parte 4: Qué ya está decidido vs. Qué falta antes de Mainnet

### Ya decidido (Aceptado)
- [x] **Usar Trustless Work** para los escrows en vez de programar un contrato Soroban propio (ADR 0001, D1).
- [x] **Documentar las 4 llaves de la plataforma y decidir cómo deben protegerse** (Release signer, Dispute resolver, Sponsor, Wallet app secret) (ADR 0001, D2). Esto registra solo la decisión. La protección en sí aún no está implementada (ver la lista de pendientes).
- [x] **Nunca llamar a RentTrust "no custodial"** en UI, marketing ni docs mientras exista firma en servidor (ADR 0001, D3a).
- [x] **Bloquear el fondeo si no se aceptaron los términos legales** (registro `TERMS_ACCEPTED`) e incluir recordatorios fiscales de Costa Rica (*Factura Electrónica*) en los correos de liquidación.

### Pendiente antes de Mainnet (Dinero real)
- [ ] **Opinión escrita de abogados** sobre la clasificación PSAV (preguntas 1 a 3 arriba) y alcance ante SUGEF.
- [ ] **Decidir el modelo de firma de billeteras para Mainnet** (Opción B — firma autorizada por el usuario en Privy — es la recomendada; hacer prueba técnica en Testnet).
- [ ] **Verificar inscripción vigente ante SUGEF** de cada anchor y proveedor de tarjetas (SINPE, MoonPay, Ramp, etc.) antes de salir a producción.
- [ ] **Implementar controles KYC/AML** alineados al Acuerdo SUGEF 13-19 v7 (KYC de cliente habitual para anfitriones, suma mensual de US\$1,000 para huéspedes, trazabilidad *Travel Rule*, retención AML de 5 años y bloqueo de fondeo sin KYC).
- [ ] **Implementar la protección de las 4 llaves de la plataforma:** almacenamiento de secretos, plan de rotación y log de auditoría de cada uso (ADR 0001, D2 y consecuencia 3).
- [ ] **Escribir un ADR sobre congelamiento / retenciones AML** para fondos ya bloqueados en escrows on-chain.
- [ ] **Publicar términos legales definitivos en español** en `/legal/terms` (Ley 7472 protección al consumidor, Ley 8968 PRODHAB privacidad, Ley 7527 exclusión de hospedaje turístico corto).

---

## Parte 5: Glosario para Dummies

| Término | Significado en español simple |
| --- | --- |
| **Escrow** | Caja fuerte digital con reglas fijas. Ni el huésped ni el anfitrión pueden sacar el dinero cuando quieran; la caja solo libera fondos si se cumplen las reglas acordadas. |
| **Stellar / Soroban** | **Stellar** es la red blockchain rápida y barata que usamos. **Soroban** es el motor de contratos inteligentes de Stellar (el código que hace funcionar la caja fuerte). |
| **USDC** | Una "stablecoin" regulada (dólar digital) diseñada para valer siempre \$1.00 USD. |
| **XLM** | La moneda nativa de Stellar usada para pagar micro-comisiones de red. El **Sponsor** de RentTrust paga esto para que los usuarios nunca necesiten comprar ni ver XLM. |
| **Fee bump / Sponsor** | Función de Stellar que permite a RentTrust pagar la comisión de red de una transacción en nombre del usuario. |
| **Trustline** | En Stellar, una cuenta debe "activar" explícitamente que acepta un token como USDC. Esa activación se llama trustline (la paga nuestro Sponsor). |
| **Billetera de servidor Privy** | Billetera cripto creada y administrada en los servidores de Privy para que el usuario entre con correo o Google sin guardar frases semilla. Hoy nuestro backend firma por ella vía `raw_sign`. |
| **No custodial vs. Custodial** | **No custodial** = solo el usuario controla sus llaves y aprueba mover fondos. **Custodial** = una empresa guarda o controla las llaves/fondos por el usuario (normalmente regulado). |
| **On-ramp / Off-ramp (Anchor)** | Puente regulado que convierte dinero tradicional de banco/tarjeta (CRC/USD) a USDC (**on-ramp**) y de USDC de vuelta a banco/SINPE (**off-ramp**). |
| **Testnet vs. Mainnet** | **Testnet** = red de pruebas con dinero ficticio (donde corre hoy nuestro piloto). **Mainnet** = red real de producción con dinero verdadero. |
| **PSAV** | *Proveedor de Servicios de Activos Virtuales* — categoría legal en Costa Rica creada por la Ley 10961 (reforma a la Ley 7786). |
| **SUGEF / CONASSIF** | El regulador financiero de Costa Rica (**SUGEF**) y el consejo que dicta los reglamentos detallados (**CONASSIF**). |
| **KYC / AML** | **Know Your Customer** (verificar identidad del cliente, ej. cédula) y **Anti-Money Laundering** (controles contra lavado de dinero y reporte de operaciones sospechosas). |
| **ADR** | *Architecture Decision Record* — documento corto que deja registro de **por qué** el equipo técnico tomó una decisión importante. |
