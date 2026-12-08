import { computeEscrowFees } from "./escrow-fees.ts";

export const CURRENT_TERMS_VERSION = "2026-12-cr-v1";

export const CLAIM_CATEGORIES = ["DAMAGE", "KEYS", "EXTRA_CONSUMPTION", "UNPAID_RENT"] as const;
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

export const CLAIM_CATEGORY_LABELS: Record<ClaimCategory, string> = {
  DAMAGE: "Daños físicos",
  KEYS: "Reposición de llaves / accesos",
  EXTRA_CONSUMPTION: "Consumo extra",
  UNPAID_RENT: "Renta o estadía pendiente",
};

export const CUSTODY_NON_SUBJECT_LABEL =
  "Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea reembolsable)";

export function isClaimCategory(value: unknown): value is ClaimCategory {
  return typeof value === "string" && (CLAIM_CATEGORIES as readonly string[]).includes(value);
}

export function getClaimCategoryLabel(category: ClaimCategory): string {
  return CLAIM_CATEGORY_LABELS[category];
}

export function parseClaimCategory(reason: string, fallback: ClaimCategory = "DAMAGE"): ClaimCategory {
  const match = /^\[([A-Z_]+)\]/.exec(reason.trim());
  const candidate = match?.[1];
  return isClaimCategory(candidate) ? candidate : fallback;
}

export function resolveClaimCategory(claim?: { category?: unknown; reason?: string | null } | null): ClaimCategory {
  if (!claim) return "DAMAGE";
  if (isClaimCategory(claim.category)) return claim.category;
  return parseClaimCategory(claim.reason ?? "", "DAMAGE");
}

export interface ConsentRecord {
  termsVersion: string;
  acceptedAt: string;
  ipAddress: string;
  userAgent: string;
}

export interface FiscalReceiptBreakdown {
  custodyLabel: string;
  claimCategory: ClaimCategory;
  claimCategoryLabel: string;
  depositAmount: number;
  retainedAmount: number;
  refundedAmount: number;
  currency: string;
  invoiceNotice: string | null;
  /** On-chain fees (platform + Trustless Work 0.3%); zero when no fee percent is given. */
  platformFee: number;
  /** Net base of platform commission after backing out inclusive IVA: `platformFee / (1 + platformFeeIvaRate)`. */
  platformFeeSubtotal: number;
  /** 13% Costa Rica IVA component extracted from the inclusive platform commission: `platformFee - platformFeeSubtotal`. */
  platformFeeIva: number;
  platformFeeIvaRate: number;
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

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

function buildCategoryInvoiceNotice(
  claimCategory: ClaimCategory,
  retainedAmount: number,
  currency: string,
): string | null {
  if (retainedAmount <= 0) return null;
  const formattedRetained = formatFiscalAmount(retainedAmount, currency);
  const label = getClaimCategoryLabel(claimCategory);

  if (claimCategory === "EXTRA_CONSUMPTION" || claimCategory === "UNPAID_RENT") {
    return `Categoría: ${label}. El alojamiento debe emitir comprobante electrónico ante el Ministerio de Hacienda con IVA del 13% sobre el monto retenido por consumo o hospedaje (${formattedRetained}).`;
  }

  const detail = claimCategory === "DAMAGE" ? "daños físicos" : "reposición de llaves/accesos";
  return `Categoría: ${label}. Esta retención corresponde a indemnización o reposición (${detail}) y no a un servicio de hospedaje; el alojamiento debe verificar con su asesor fiscal si corresponde emitir comprobante electrónico por servicios de reparación o reposición (${formattedRetained}).`;
}

/**
 * Builds the Costa Rica fiscal breakdown for a security deposit and optional retention.
 *
 * Platform commission IVA uses an **inclusive** decomposition of the on-chain platform fee:
 * `platformFeeSubtotal = round6(platformFee / (1 + platformFeeIvaRate))` and
 * `platformFeeIva = round6(platformFee - platformFeeSubtotal)` (default `platformFeeIvaRate = 0.13`),
 * so `platformFeeSubtotal + platformFeeIva === platformFee` deducted on-chain.
 */
export function buildFiscalReceiptBreakdown(input: {
  depositAmount: number;
  retainedAmount: number;
  currency: string;
  claimCategory?: ClaimCategory;
  platformFeePercent?: number;
  platformFeeIvaRate?: number;
}): FiscalReceiptBreakdown {
  const depositAmount = Math.max(0, Number(input.depositAmount) || 0);
  const retainedAmount = Math.min(depositAmount, Math.max(0, Number(input.retainedAmount) || 0));
  const refundedAmount = Math.max(0, depositAmount - retainedAmount);
  const claimCategory: ClaimCategory = isClaimCategory(input.claimCategory) ? input.claimCategory : "DAMAGE";
  const claimCategoryLabel = getClaimCategoryLabel(claimCategory);
  const custodyLabel = CUSTODY_NON_SUBJECT_LABEL;
  const invoiceNotice = buildCategoryInvoiceNotice(claimCategory, retainedAmount, input.currency);

  const rawRate = input.platformFeeIvaRate;
  const platformFeeIvaRate =
    rawRate !== undefined && Number.isFinite(Number(rawRate)) ? Math.max(0, Number(rawRate)) : 0.13;

  const withFees = input.platformFeePercent !== undefined;
  const fees = withFees ? computeEscrowFees(depositAmount, input.platformFeePercent!) : null;
  const platformFee = fees?.platformFee ?? 0;
  const platformFeeSubtotal = fees ? round6(platformFee / (1 + platformFeeIvaRate)) : 0;
  const platformFeeIva = fees ? round6(platformFee - platformFeeSubtotal) : 0;
  const ivaPercentLabel = Math.round(platformFeeIvaRate * 10_000) / 100;

  const net = fees?.net ?? depositAmount;
  const retainedNetAmount = depositAmount > 0 ? Math.floor((net * retainedAmount * 1e6) / depositAmount) / 1e6 : 0;
  const refundedNetAmount = Math.round((net - retainedNetAmount) * 1e6) / 1e6;

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    `Monto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice
      ? [
          `Categoría de retención: ${claimCategoryLabel}`,
          `Monto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`,
          invoiceNotice,
        ]
      : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(platformFee, input.currency)} (subtotal: ${formatFiscalAmount(platformFeeSubtotal, input.currency)} + IVA ${ivaPercentLabel}% incluido: ${formatFiscalAmount(platformFeeIva, input.currency)})`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(fees.trustlessWorkFee, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(refundedNetAmount, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(retainedNetAmount, input.currency)}`] : []),
        ]
      : []),
  ];

  return {
    custodyLabel,
    claimCategory,
    claimCategoryLabel,
    depositAmount,
    retainedAmount,
    refundedAmount,
    currency: input.currency,
    invoiceNotice,
    platformFee,
    platformFeeSubtotal,
    platformFeeIva,
    platformFeeIvaRate,
    networkFee: fees?.trustlessWorkFee ?? 0,
    refundedNetAmount,
    retainedNetAmount,
    summaryText: lines.join("\n"),
  };
}
