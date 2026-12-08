export const SUPPORTED_ESCROW_CURRENCY = "USDC" as const;

export class UnsupportedEscrowCurrencyError extends Error {
  readonly status = 422;
  readonly currency: string;

  constructor(currency: string | null | undefined) {
    const normalized =
      typeof currency === "string" && currency.trim() ? currency.trim() : "desconocida";
    super(
      `La moneda "${normalized}" no está soportada para escrow. Los depósitos actualmente requieren ${SUPPORTED_ESCROW_CURRENCY} hasta que la cotización FX esté habilitada.`,
    );
    this.name = "UnsupportedEscrowCurrencyError";
    this.currency = normalized;
  }
}

export function isSupportedEscrowCurrency(
  currency: unknown,
): currency is typeof SUPPORTED_ESCROW_CURRENCY {
  return typeof currency === "string" && currency.trim() === SUPPORTED_ESCROW_CURRENCY;
}

export function assertSupportedEscrowCurrency(currency: unknown): typeof SUPPORTED_ESCROW_CURRENCY {
  if (!isSupportedEscrowCurrency(currency)) {
    throw new UnsupportedEscrowCurrencyError(
      typeof currency === "string" ? currency : String(currency ?? ""),
    );
  }
  return SUPPORTED_ESCROW_CURRENCY;
}
