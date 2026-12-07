import { computeEscrowFees, splitDistributable } from "./escrow-fees.ts";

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
  /** What each party actually receives after fees. */
  refundedNetAmount: number;
  retainedNetAmount: number;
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
  /**
   * What each party actually received on-chain (e.g. `resolveEscrowSplit`'s
   * hostNet/guestNet). Without it, nets come from the same split formula the
   * escrow uses, so the receipt never differs from the settlement.
   */
  settledNet?: { retained: number; refunded: number };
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
  const fees = withFees ? computeEscrowFees(depositAmount, input.platformFeePercent!) : null;
  const split = fees && depositAmount > 0
    ? splitDistributable({ balance: depositAmount, platformFeePercent: fees.platformFeePercent, hostGross: retainedAmount, depositGross: depositAmount })
    : null;
  const retainedNetAmount = input.settledNet?.retained ?? split?.hostNet ?? retainedAmount;
  const refundedNetAmount = input.settledNet?.refunded ?? split?.guestNet ?? refundedAmount;

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    `Monto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice ? [`Monto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`, invoiceNotice] : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(fees.platformFee, input.currency)}`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(fees.trustlessWorkFee, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(refundedNetAmount, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(retainedNetAmount, input.currency)}`] : []),
        ]
      : []),
  ];

  return {
    custodyLabel, depositAmount, retainedAmount, refundedAmount, currency: input.currency, invoiceNotice,
    platformFee: fees?.platformFee ?? 0, networkFee: fees?.trustlessWorkFee ?? 0, refundedNetAmount, retainedNetAmount,
    summaryText: lines.join("\n"),
  };
}
