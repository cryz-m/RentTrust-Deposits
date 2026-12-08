import { computeEscrowFees, splitDistributable } from "./escrow-fees.ts";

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
   * Live escrow balance that was actually distributed (e.g. `resolveEscrowSplit`'s
   * settled balance). Fees are deducted on-chain from this balance, so fee lines use it
   * whenever it differs from `depositAmount` (yield, prior partial release, shortfall).
   * Without it, fees use `depositAmount`, which is exact only when the escrow holds the
   * full deposit.
   */
  settledBalance?: number;
  /**
   * What each party actually received on-chain (e.g. `resolveEscrowSplit`'s
   * hostNet/guestNet). When absent, nets are recomputed with the same split formula
   * and the same settled basis as the fee lines.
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
  const fees = withFees ? computeEscrowFees(settledBalance, input.platformFeePercent!) : null;
  const split = fees && depositAmount > 0
    ? splitDistributable({ balance: settledBalance, platformFeePercent: fees.platformFeePercent, hostGross: retainedAmount, depositGross: depositAmount })
    : null;
  const retainedNetAmount = input.settledNet?.retained ?? split?.hostNet ?? retainedAmount;
  const refundedNetAmount = input.settledNet?.refunded ?? split?.guestNet ?? refundedAmount;

  // Printed fee/net lines must add up to the settled balance at display precision. Each
  // line is rounded on its own, then the last net line absorbs the rounding residual. Only
  // done when the exact figures already reconcile; otherwise lines are printed as-is.
  const printed = { platformFee: fees?.platformFee ?? 0, networkFee: fees?.trustlessWorkFee ?? 0, retainedNet: retainedNetAmount, refundedNet: refundedNetAmount };
  if (fees) {
    const scale = input.currency === "CRC" ? 1 : 100;
    const units = (n: number) => Math.round(n * scale);
    const exactSum = fees.platformFee + fees.trustlessWorkFee + retainedNetAmount + refundedNetAmount;
    if (Math.abs(exactSum - settledBalance) < 1e-6) {
      const platformFee = units(fees.platformFee);
      const networkFee = units(fees.trustlessWorkFee);
      const retainedNet = units(retainedNetAmount);
      const refundedNet = units(refundedNetAmount);
      const residual = units(settledBalance) - platformFee - networkFee - retainedNet - refundedNet;
      printed.platformFee = platformFee / scale;
      printed.networkFee = networkFee / scale;
      printed.retainedNet = (retainedNet + (retainedAmount > 0 ? residual : 0)) / scale;
      printed.refundedNet = (refundedNet + (retainedAmount > 0 ? 0 : residual)) / scale;
    }
  }

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    // Gross claim amounts stay deposit-based; disclose the balance the escrow actually
    // distributed whenever it differs so the fee and net lines reconcile with it.
    ...(settledBalance !== depositAmount
      ? [`Saldo liquidado en escrow: ${formatFiscalAmount(settledBalance, input.currency)}`]
      : []),
    `Monto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice ? [`Monto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`, invoiceNotice] : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(printed.platformFee, input.currency)}`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(printed.networkFee, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(printed.refundedNet, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(printed.retainedNet, input.currency)}`] : []),
        ]
      : []),
  ];

  return {
    custodyLabel, depositAmount, settledBalance, retainedAmount, refundedAmount, currency: input.currency,
    invoiceNotice, invoiceNoticeId, platformFee: fees?.platformFee ?? 0, networkFee: fees?.trustlessWorkFee ?? 0,
    refundedNetAmount, retainedNetAmount, summaryText: lines.join("\n"),
  };
}
