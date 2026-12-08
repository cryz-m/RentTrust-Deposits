# Política de Fees, Refunds, Cancelación y Chargebacks

> **Estado:** Borrador para aprobación de Producto y Legal (Issue #73 · Epic #57)  
> **Última actualización:** 2026-12-07  
> **Fuente de verdad en código:** `frontend/lib/fee-policy.ts`, `frontend/lib/escrow-fees.ts`, `frontend/lib/legal-cr.ts`

Esta política define una única regla de negocio para comisiones (*fees*), devoluciones (*refunds*), cancelaciones y contracargos (*chargebacks*), de modo que **servidor, ledger, recibos, correos, UI y términos legales muestren siempre el mismo monto neto**.

---

## 1. Matriz de Fees (Comisiones)

**Regla general:** Todas las comisiones de procesamiento y escrow se dividen **50% huésped / 50% anfitrión** en todos los escenarios (liberación normal, auto-release, cancelación, reclamo aceptado y disputa resuelta). Los usuarios que eligen **SINPE** reciben un **descuento de on-ramp** (comisión de entrada `0%` en SINPE frente a `2.9% + $0.30` con tarjeta).

| Concepto | Tasa / Costo de referencia | Quién paga | Notas operativas |
| :--- | :--- | :--- | :--- |
| **On-ramp SINPE (descuento)** | `0%` (descuento frente a tarjeta) | 50% huésped / 50% anfitrión (`$0`) | Incentivo de método local; si el proveedor regulado cobra un monto fijo en producción, se divide 50/50. |
| **On-ramp Tarjeta** | `2.9% + $0.30 USD` | 50% huésped / 50% anfitrión | Se informa antes de pagar; se muestra el ahorro al elegir SINPE. |
| **Off-ramp (salida a banco/SINPE)** | Según tarifa del proveedor regulado (referencia `0%` SINPE / tarifa fija bancaria) | 50% huésped / 50% anfitrión | Aplicado al liquidar USDC → CRC/USD. |
| **Comisión de plataforma RentTrust** | `1.0%` (`TRUSTLESS_WORK_PLATFORM_FEE_PERCENT`, default `1`) | 50% huésped (`0.5%`) / 50% anfitrión (`0.5%`) | Deducida on-chain en la liberación/resolución del escrow. |
| **Protocolo Trustless Work** | `0.3%` (`TRUSTLESS_WORK_FEE_PERCENT`) | 50% huésped (`0.15%`) / 50% anfitrión (`0.15%`) | Deducida on-chain por el contrato de Trustless Work. |
| **Red Stellar (gas / XLM)** | Fracciones de centavo (`~0.00001 XLM` por operación) | **100% RentTrust (plataforma)** | Absorbido como costo operativo; nunca se traslada al usuario. |

### Liquidación técnica del 50/50 en escrow on-chain
Trustless Work v1 descuenta el `1.3%` total (`1.0%` plataforma + `0.3%` protocolo) directamente del saldo del escrow al liberar fondos:
- **En reclamos/disputas con split:** el total de fees se divide **50/50 exacto** entre huésped y anfitrión (`guestFeeShare = totalFees / 2`, `hostFeeShare = totalFees / 2`). Si la porción bruta del anfitrión fuera menor que su 50% de fees, su neto se acota a `0`: RentTrust adelanta esa diferencia off-chain a la otra parte y la registra como cuenta por cobrar a quien no cubrió su 50% (`hostFeeReceivable` / `guestFeeReceivable`). Las distribuciones on-chain se calculan con `computeOnChainPolicySplit` para que el neto de cada parte coincida con el 50/50.
- **En liberación 100% al huésped (auto-release o cancelación reembolsable):** el contrato deduce `1.3%` del saldo del escrow; la mitad (`0.65%`) corresponde al huésped y la otra mitad (`0.65%`) corresponde al anfitrión. Como el contrato paga al huésped neto del `1.3%` completo, RentTrust le adelanta off-chain el `0.65%` del anfitrión (`guestTopUp`) y lo registra como cuenta por cobrar al anfitrión. El payout al huésped es igual al neto del recibo.

---

## 2. Reglas de Refunds (Devoluciones) y Cancelación

| Escenario | Regla de devolución | División de fees | Tratamiento fiscal (CR) |
| :--- | :--- | :--- | :--- |
| **Cancelación del huésped con 48 horas o más antes del check-in, o cancelación del anfitrión/mediación en cualquier momento** | **Se devuelve al huésped.** | 50% huésped / 50% anfitrión | Depósito reembolsable: **no sujeto a IVA** (fuera del hecho generador). |
| **Cancelación del huésped con menos de 48 horas antes del check-in** | **No se devuelve al huésped.** Se retiene como penalidad por cancelación tardía a favor del anfitrión. | 50% huésped / 50% anfitrión | Retención definitiva: **sujeta a 13% IVA**; el alojamiento debe emitir factura electrónica por el monto retenido. |
| **Auto-release (sin reclamo al vencer ventana)** | Se libera automáticamente al huésped. | 50% huésped / 50% anfitrión | **No sujeto a IVA.** |
| **Reclamo aceptado por el huésped** | Se paga el monto reclamado al anfitrión y el remanente al huésped. | **50% huésped / 50% anfitrión siempre** (no proporcional) | Monto devuelto: no sujeto a IVA. Monto retenido por el alojamiento: sujeto a factura electrónica / IVA según concepto. |
| **Disputa resuelta por mediador** | Se ejecuta el split determinado por el mediador. | **50% huésped / 50% anfitrión siempre** | Igual que reclamo aceptado. |
| **Chargeback** | Depósito y payout congelados hasta resolución bancaria. | RentTrust asume pérdida si el banco falla en contra | Ajuste contable en cuenta de reserva de chargebacks. |

### Moneda y Tipo de Cambio (FX)
- El resguardo on-chain opera en **USDC**.
- Al ejecutar cualquier devolución o payout en **CRC** o **USD**, la conversión se realiza al **tipo de cambio vigente del momento de la liquidación** (*spot/quote* del proveedor regulado).
- El riesgo cambiario entre la fecha del depósito y la fecha de devolución corresponde a la parte receptora y se comunica de forma visible antes de pagar y en el comprobante.

---

## 3. Política de Chargebacks (Contracargos de Tarjeta)

Cuando un huésped paga con tarjeta y abre un contracargo ante su banco emisor:

1. **Hold / Reserva automática:**
   - Al recibirse el webhook o notificación de contracargo, el sistema crea de inmediato un **hold de cumplimiento (`CHARGEBACK`)** sobre el depósito.
   - Todo payout pendiente (manual, auto-release, cancelación o split) queda **congelado** hasta la resolución definitiva.
   - RentTrust mantiene una **reserva de chargebacks** en el ledger para cubrir posibles pérdidas de cobros con tarjeta.
2. **Paquete de evidencia (Representment):**
   - Se recopila y sube automáticamente el expediente completo al procesador de pagos:
     - Comprobante de depósito y desglose de fees aceptado.
     - Registro de consentimiento `TERMS_ACCEPTED` (versión de términos, timestamp UTC, IP y `user-agent`).
     - Evidencia fotográfica de llegada (`CHECKIN_ARRIVAL`) y salida (`CHECKOUT_CLAIM` / `DISPUTE_RESPONSE`).
     - Logs de check-in y trazabilidad del depósito.
3. **Deadline (Plazos):**
   - Armado interno de evidencia: **≤ 48 horas** desde la notificación.
   - Envío formal al procesador/adquirente: **≤ 72 horas** (siempre antes del vencimiento de la red de tarjetas, normalmente 7–15 días calendario).
4. **Impacto en payout y asunción de pérdida:**
   - Mientras el contracargo esté abierto, **no se ejecuta payout**.
   - Si el contracargo se **gana**: se levanta el hold y el flujo continúa normalmente.
   - Si el contracargo se **pierde** (el banco falla en contra): **RentTrust asume la pérdida** con cargo a la cuenta de reserva de chargebacks, evitando saldo negativo no cubierto en el escrow.

### Reflejo contable en Ledger de Doble Partida (referencia para #65)

| Evento | Cuenta Débito | Cuenta Crédito | Efecto |
| :--- | :--- | :--- | :--- |
| **Alerta de chargeback (Hold)** | `ESCROW_LIABILITY` (o `PAYOUT_PENDING`) | `CHARGEBACK_HOLD_SUSPENSE` | Congela el saldo mientras se disputa. |
| **Chargeback ganado** | `CHARGEBACK_HOLD_SUSPENSE` | `ESCROW_LIABILITY` | Restaura el flujo normal y habilita payout. |
| **Chargeback perdido (asume RentTrust)** | `CHARGEBACK_LOSS_RESERVE` (gasto/reserva RentTrust) | `PAYMENT_PROVIDER_CLEARING` | RentTrust cubre el débito bancario. |
| **Fee bancario de contracargo** | `CHARGEBACK_FEE_EXPENSE` | `PAYMENT_PROVIDER_CLEARING` | Gasto operativo asumido por RentTrust. |

---

## 4. Ejemplos Numéricos

### Ejemplo 1: Liberación normal o Auto-release con SINPE (`$500.00 USD`)
- **Depósito bruto:** `$500.00`
- **On-ramp SINPE (con descuento):** `$0.00`
- **Fee plataforma RentTrust (1.0%):** `$5.00`
- **Fee protocolo Trustless Work (0.3%):** `$1.50`
- **Total fees:** `$6.50`
- **Distribución 50/50 de fees:**
  - Huésped paga (50%): **`$3.25`**
  - Anfitrión paga (50%): **`$3.25`**
- **Neto política para el huésped:** `$500.00 - $3.25 = $496.75`
- **Neto liberado on-chain desde escrow (antes de compensación del 50% del host):** `$500.00 - $6.50 = $493.50`

### Ejemplo 2: Depósito con Tarjeta vs SINPE (`$500.00 USD`)
- **Con Tarjeta:**
  - On-ramp tarjeta (`2.9% + $0.30`): `$14.80` → 50/50 = `$7.40` huésped / `$7.40` anfitrión.
  - Escrow on-chain (`1.3%`): `$6.50` → 50/50 = `$3.25` huésped / `$3.25` anfitrión.
  - **Total fees tarjeta:** `$21.30` (`$10.65` huésped / `$10.65` anfitrión).
- **Con SINPE (descuento):**
  - On-ramp SINPE: `$0.00`.
  - Escrow on-chain (`1.3%`): `$6.50` → 50/50 = `$3.25` huésped / `$3.25` anfitrión.
  - **Ahorro total usando SINPE:** **`$14.80`** (`$7.40` por cada parte).

### Ejemplo 3: Reclamo aceptado / Disputa resuelta (`$500.00 USD`, host reclama `$100.00 USD`, SINPE)
- **Depósito bruto:** `$500.00` (Host bruto `$100.00`, Huésped bruto `$400.00`).
- **Total fees on-chain (`1.3%`):** `$6.50` (`$5.00` plataforma + `$1.50` Trustless Work).
- **División 50/50 siempre:**
  - Parte de fees del huésped: **`$3.25`**
  - Parte de fees del anfitrión: **`$3.25`**
- **Netos reales:**
  - **Huésped recibe:** `$400.00 - $3.25 = $396.75`
  - **Anfitrión recibe:** `$100.00 - $3.25 = $96.75`
  - **Verificación de cuadre:** `$396.75 + $96.75 + $6.50 = $500.00` (cuadra exacto al centavo).

### Ejemplo 4: Cancelación antes del check-in (`₡250,000 CRC`, SINPE)
- **Caso A — Cancela 3 días antes del check-in (48 horas o más):**
  - **Reembolsable al huésped.**
  - Total fees (`1.3%`): `₡3,250` → 50/50 = `₡1,625` huésped / `₡1,625` anfitrión.
  - Si se liquidó en USDC y el tipo de cambio del momento varía, se convierte al **tipo de cambio vigente del día de devolución**.
  - IVA: **No sujeto a IVA.**
- **Caso B — Cancela 1 día antes del check-in (menos de 48 horas, cancela el huésped):**
  - **No reembolsable al huésped.**
  - Monto retenido para el anfitrión: `₡250,000` bruto menos su parte de fees (`₡1,625`) y la parte del huésped (`₡1,625` deducidos on-chain = `₡246,750` neto on-chain).
  - IVA: **Sujeto a 13% IVA** (factura electrónica emitida por el alojamiento).

### Ejemplo 5: Chargeback perdido (`$500.00 USD`, Tarjeta)
- Banco revierte `$500.00` + cobra fee de contracargo `$15.00`.
- Payout al host estaba congelado por hold `CHARGEBACK`.
- RentTrust absorbe la pérdida desde `CHARGEBACK_LOSS_RESERVE` (`$500.00`) + `CHARGEBACK_FEE_EXPENSE` (`$15.00`).

---

## 5. Consistencia Obligatoria (UI, Recibos, Emails y Términos)

1. Ninguna pantalla, comprobante o correo puede afirmar **"sin cargos"** ni **"de forma íntegra"** cuando existan comisiones aplicables.
2. El cálculo del neto en:
   - `GuestPaymentFlow` (pantalla de pago, estado protegido/devuelto y comprobante descargable),
   - `GuestClaimResponseCard` (propuesta de cobro parcial),
   - `cancelDepositBeforeCheckIn` (`lifecycle.ts`),
   - `buildFiscalReceiptBreakdown` (`legal-cr.ts`), y
   - correos transaccionales (`release.ts`, `mediation.ts`, `claim-response.ts`)
   debe provenir de la misma función de política (`frontend/lib/fee-policy.ts`).
3. Los tests automatizados (`frontend/tests/fee-policy-consistency.test.ts`) verifican que el cálculo del servidor coincida exactamente con el cálculo mostrado en UI y recibos.
