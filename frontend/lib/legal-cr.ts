import { computeEscrowFees } from "./escrow-fees.ts";

export const CURRENT_TERMS_VERSION = "2026-12-cr-v1";

export interface PostConflictRacNotice {
  leyRef: string;
  optInRequired: true;
  title: string;
  summary: string;
  designatedCenterNotice: string;
}

/**
 * Costa Rica Ley N.º 7727: internal platform review is non-binding and never replaces
 * accredited RAC mediation/arbitration. Post-conflict arbitration requires explicit opt-in.
 */
export const POST_CONFLICT_RAC_NOTICE: PostConflictRacNotice = {
  leyRef: "Ley N.º 7727 (RAC · Costa Rica)",
  optInRequired: true,
  title: "Resolución alterna de conflictos voluntaria (opt-in post-conflicto)",
  summary:
    "La revisión interna de RentTrust no constituye mediación ni arbitraje vinculante. Tras la apelación, el depósito permanece inmovilizado en custodia (DISPUTE_OPEN) y no se ejecutará ninguna liquidación unilateral. Ambas partes pueden acordar voluntariamente acudir a un centro RAC acreditado, firmar un acuerdo mutuo o acudir a la vía judicial.",
  designatedCenterNotice:
    "Centro RAC acreditado y cláusula arbitral opt-in post-conflicto pendientes de designación legal definitiva antes de producción.",
};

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
  const net = fees?.net ?? depositAmount;
  const retainedNetAmount = depositAmount > 0 ? Math.floor((net * retainedAmount * 1e6) / depositAmount) / 1e6 : 0;
  const refundedNetAmount = Math.round((net - retainedNetAmount) * 1e6) / 1e6;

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
