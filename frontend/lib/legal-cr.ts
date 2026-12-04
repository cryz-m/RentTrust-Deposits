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
}): FiscalReceiptBreakdown {
  const depositAmount = Math.max(0, Number(input.depositAmount) || 0);
  const retainedAmount = Math.min(depositAmount, Math.max(0, Number(input.retainedAmount) || 0));
  const refundedAmount = Math.max(0, depositAmount - retainedAmount);
  const custodyLabel = "Garantía en custodia (exenta de IVA)";
  const invoiceNotice =
    retainedAmount > 0
      ? `El alojamiento debe emitir factura electrónica por el monto retenido (${formatFiscalAmount(retainedAmount, input.currency)}).`
      : null;

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    `Monto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice ? [`Monto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`, invoiceNotice] : []),
  ];

  return { custodyLabel, depositAmount, retainedAmount, refundedAmount, currency: input.currency, invoiceNotice, summaryText: lines.join("\n") };
}
