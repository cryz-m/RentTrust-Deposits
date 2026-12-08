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

export interface FiscalReceiptBreakdown {
  custodyLabel: string;
  depositAmount: number;
  retainedAmount: number;
  refundedAmount: number;
  currency: string;
  invoiceNotice: string | null;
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
}): FiscalReceiptBreakdown {
  const depositAmount = Math.max(0, Number(input.depositAmount) || 0);
  const retainedAmount = Math.min(depositAmount, Math.max(0, Number(input.retainedAmount) || 0));
  const refundedAmount = Math.max(0, depositAmount - retainedAmount);
  const custodyLabel = "Garantía en custodia (exenta de IVA)";
  const invoiceNotice =
    retainedAmount > 0
      ? `El alojamiento debe emitir factura electrónica por el monto retenido (${formatFiscalAmount(retainedAmount, input.currency)}).`
      : null;

  const withFees = input.platformFeePercent !== undefined;
  const settlement = withFees
    ? computePolicySettlement({
        depositGross: depositAmount,
        retainedGross: retainedAmount,
        platformFeePercent: input.platformFeePercent,
        method: input.method,
      })
    : null;
  const fees = settlement?.escrowFees ?? null;
  const guestFeeShare = settlement?.guestEscrowFeeShare ?? 0;
  const hostFeeShare = settlement?.hostEscrowFeeShare ?? 0;
  const retainedNetAmount = settlement ? settlement.hostNet : retainedAmount;
  const refundedNetAmount = settlement ? settlement.guestNet : refundedAmount;

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    `Monto bruto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice ? [`Monto bruto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`, invoiceNotice] : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(fees.platformFee, input.currency)}`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(fees.trustlessWorkFee, input.currency)}`,
          `Comisiones divididas 50/50 — Huésped: ${formatFiscalAmount(guestFeeShare, input.currency)} · Alojamiento: ${formatFiscalAmount(hostFeeShare, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(refundedNetAmount, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(retainedNetAmount, input.currency)}`] : []),
          ...(settlement && settlement.hostFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del alojamiento: ${formatFiscalAmount(settlement.hostFeeReceivable, input.currency)}`]
            : []),
          ...(settlement && settlement.guestFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del huésped: ${formatFiscalAmount(settlement.guestFeeReceivable, input.currency)}`]
            : []),
          FX_SETTLEMENT_NOTICE,
        ]
      : []),
  ];

  return {
    custodyLabel,
    depositAmount,
    retainedAmount,
    refundedAmount,
    currency: input.currency,
    invoiceNotice,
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
