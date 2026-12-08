import {
  computePolicySettlement,
  FX_SETTLEMENT_NOTICE,
  type PolicyPaymentMethod,
} from "./fee-policy.ts";

export const CURRENT_TERMS_VERSION = "2026-12-cr-v1";

export interface ConsentRecord {
  termsVersion: string;
  acceptedAt: string;
  ipAddress: string;
  userAgent: string;
}

export const FISCAL_INVOICE_NOTICE_ID = "cr-invoice-notice-retained-v1";

export interface FiscalReceiptBreakdown {
  custodyLabel: string;
  depositAmount: number;
  /** Balance the escrow actually distributed; equals `depositAmount` when it held the full deposit. */
  settledBalance: number;
  retainedAmount: number;
  refundedAmount: number;
  currency: string;
  invoiceNotice: string | null;
  /** Stable identifier for the invoice notice wording, so an audit row can reproduce it. */
  invoiceNoticeId: string | null;
  /** On-chain fees (platform + Trustless Work 0.3%); zero when no fee percent is given. */
  platformFee: number;
  networkFee: number;
  /** 50/50 split of total escrow fees between guest and host. */
  guestFeeShare: number;
  hostFeeShare: number;
  /** What each party actually receives after their 50% fee share. */
  refundedNetAmount: number;
  retainedNetAmount: number;
  fxNotice: string;
  summaryText: string;
}

export function buildConsentRecord(input: { request: Request; termsVersion?: string }): ConsentRecord {
  const { headers } = input.request;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headers.get("x-real-ip")?.trim();
  const userAgent = headers.get("user-agent")?.trim() || "unknown";

  return {
    termsVersion: input.termsVersion ?? CURRENT_TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
    ipAddress: forwarded || realIp || "unknown",
    userAgent,
  };
}

function formatFiscalAmount(amount: number, currency: string): string {
  const code = currency === "USDC" ? "USD" : currency;
  const formatted = new Intl.NumberFormat(code === "CRC" ? "es-CR" : "en-US", {
    style: "currency",
    currency: code === "CRC" ? "CRC" : "USD",
    maximumFractionDigits: code === "CRC" ? 0 : 2,
  }).format(amount);
  return code === "CRC" ? formatted : `${formatted} USD`;
}

export function buildFiscalReceiptBreakdown(input: {
  depositAmount: number;
  retainedAmount: number;
  currency: string;
  platformFeePercent?: number;
  method?: PolicyPaymentMethod;
  /**
   * Live escrow balance that was actually distributed (e.g. `resolveEscrowSplit`'s
   * settled balance). Fees are deducted on-chain from this balance, so fee lines use it
   * whenever it differs from `depositAmount` (yield, prior partial release, shortfall).
   * Without it, fees use `depositAmount`, which is exact only when the escrow holds the
   * full deposit.
   */
  settledBalance?: number;
  /**
   * What each party actually receives under the 50/50 policy (e.g. `resolveEscrowSplit`'s
   * hostPayoutAmount/guestPayoutAmount). When absent, nets are recomputed with the same 50/50
   * policy formula and the same settled basis as the fee lines.
   */
  settledNet?: { retained: number; refunded: number };
}): FiscalReceiptBreakdown {
  const depositAmount = Math.max(0, Number(input.depositAmount) || 0);
  const retainedAmount = Math.min(depositAmount, Math.max(0, Number(input.retainedAmount) || 0));
  const refundedAmount = Math.max(0, depositAmount - retainedAmount);
  const settledBalance = input.settledBalance === undefined
    ? depositAmount
    : Math.max(0, Number(input.settledBalance) || 0);
  const custodyLabel = "Garantía en custodia (exenta de IVA)";
  const invoiceNotice =
    retainedAmount > 0
      ? `El alojamiento debe emitir factura electrónica por el monto retenido (${formatFiscalAmount(retainedAmount, input.currency)}).`
      : null;
  const invoiceNoticeId = invoiceNotice ? FISCAL_INVOICE_NOTICE_ID : null;

  const withFees = input.platformFeePercent !== undefined;
  const settledRetained =
    settledBalance === depositAmount
      ? retainedAmount
      : depositAmount > 0
        ? Math.round(((settledBalance * retainedAmount) / depositAmount) * 1e6) / 1e6
        : 0;
  const settlement = withFees
    ? computePolicySettlement({
        depositGross: settledBalance,
        retainedGross: settledRetained,
        platformFeePercent: input.platformFeePercent,
        method: input.method,
      })
    : null;
  const fees = settlement?.escrowFees ?? null;
  const guestFeeShare = settlement?.guestEscrowFeeShare ?? 0;
  const hostFeeShare = settlement?.hostEscrowFeeShare ?? 0;
  const retainedNetAmount = input.settledNet?.retained ?? settlement?.hostNet ?? retainedAmount;
  const refundedNetAmount = input.settledNet?.refunded ?? settlement?.guestNet ?? refundedAmount;
  const hostFeeReceivable = settlement?.hostFeeReceivable ?? 0;
  const guestFeeReceivable = settlement?.guestFeeReceivable ?? 0;
  const advanceTotal = input.settledNet
    ? Math.max(0, Math.round(((fees ? fees.platformFee + fees.trustlessWorkFee : 0) + retainedNetAmount + refundedNetAmount - settledBalance) * 1e6) / 1e6)
    : Math.round((hostFeeReceivable + guestFeeReceivable) * 1e6) / 1e6;

  // Printed fee/net lines must add up to the settled balance (plus any RentTrust fee advance) at
  // display precision. Each line is rounded on its own, then the last net line absorbs the rounding
  // residual. Only done when the exact figures already reconcile; otherwise lines are printed as-is.
  const printed = {
    platformFee: fees?.platformFee ?? 0,
    networkFee: fees?.trustlessWorkFee ?? 0,
    retainedNet: retainedNetAmount,
    refundedNet: refundedNetAmount,
  };
  if (fees) {
    const scale = input.currency === "CRC" ? 1 : 100;
    const units = (n: number) => Math.round(n * scale);
    const exactSum = fees.platformFee + fees.trustlessWorkFee + retainedNetAmount + refundedNetAmount;
    const expectedTotal = settledBalance + advanceTotal;
    if (Math.abs(exactSum - expectedTotal) < 1e-6) {
      const platformFee = units(fees.platformFee);
      const networkFee = units(fees.trustlessWorkFee);
      const retainedNet = units(retainedNetAmount);
      const refundedNet = units(refundedNetAmount);
      const expectedUnits = units(settledBalance) + units(hostFeeReceivable) + units(guestFeeReceivable);
      const residual = expectedUnits - platformFee - networkFee - retainedNet - refundedNet;
      printed.platformFee = platformFee / scale;
      printed.networkFee = networkFee / scale;
      printed.retainedNet = (retainedNet + (retainedNetAmount > 0 ? residual : 0)) / scale;
      printed.refundedNet = (refundedNet + (retainedNetAmount > 0 ? 0 : residual)) / scale;
    }
  }

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    // Gross claim amounts stay deposit-based; disclose the balance the escrow actually
    // distributed whenever it differs so the fee and net lines reconcile with it.
    ...(settledBalance !== depositAmount
      ? [`Saldo liquidado en escrow: ${formatFiscalAmount(settledBalance, input.currency)}`]
      : []),
    `Monto bruto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice ? [`Monto bruto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`, invoiceNotice] : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(printed.platformFee, input.currency)}`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(printed.networkFee, input.currency)}`,
          `Comisiones divididas 50/50 — Huésped: ${formatFiscalAmount(guestFeeShare, input.currency)} · Alojamiento: ${formatFiscalAmount(hostFeeShare, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(printed.refundedNet, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(printed.retainedNet, input.currency)}`] : []),
          ...(hostFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del alojamiento: ${formatFiscalAmount(hostFeeReceivable, input.currency)}`]
            : []),
          ...(guestFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del huésped: ${formatFiscalAmount(guestFeeReceivable, input.currency)}`]
            : []),
          FX_SETTLEMENT_NOTICE,
        ]
      : []),
  ];

  return {
    custodyLabel,
    depositAmount,
    settledBalance,
    retainedAmount,
    refundedAmount,
    currency: input.currency,
    invoiceNotice,
    invoiceNoticeId,
    platformFee: fees?.platformFee ?? 0,
    networkFee: fees?.trustlessWorkFee ?? 0,
    guestFeeShare,
    hostFeeShare,
    refundedNetAmount,
    retainedNetAmount,
    fxNotice: FX_SETTLEMENT_NOTICE,
    summaryText: lines.join("\n"),
  };
}
