import {
  LedgerBalanceError,
  assertBalancedLedgerLines,
  toLedgerMicroUnits,
  type LedgerAmountInput,
  type LedgerLineInput,
} from "../../lib/fiat-domain.ts";
import {
  LEDGER_ACCOUNTS,
  isLedgerAccount,
  type LedgerAccount,
} from "./accounts.ts";

const LEDGER_SCALE = 1_000_000n;

export class LedgerServiceError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "LedgerServiceError";
    this.status = status;
  }
}

export class LedgerAccountError extends LedgerServiceError {
  readonly account: string;

  constructor(account: string) {
    super(`Unknown ledger account "${account}".`, 400);
    this.name = "LedgerAccountError";
    this.account = account;
  }
}

export class LedgerConflictError extends LedgerServiceError {
  readonly transactionId: string;

  constructor(transactionId: string) {
    super(
      `Idempotency conflict: transaction "${transactionId}" already exists with different ledger lines.`,
      409,
    );
    this.name = "LedgerConflictError";
    this.transactionId = transactionId;
  }
}

export class LedgerNotFoundError extends LedgerServiceError {
  readonly transactionId: string;

  constructor(transactionId: string) {
    super(`Ledger transaction "${transactionId}" was not found.`, 404);
    this.name = "LedgerNotFoundError";
    this.transactionId = transactionId;
  }
}

export type LedgerEntryRecord = {
  id: string;
  transactionId: string;
  account: string;
  debit: unknown;
  credit: unknown;
  currency: string;
  depositRequestId: string | null;
  paymentIntentId: string | null;
  payoutId: string | null;
  referenceType: string | null;
  referenceId: string | null;
  description: string | null;
  createdAt: Date | string;
};

export interface LedgerEntryTxClient {
  ledgerEntry: {
    findMany(args?: {
      where?: Record<string, unknown>;
      orderBy?: Record<string, "asc" | "desc">;
    }): Promise<LedgerEntryRecord[]>;
    createMany(args: { data: Array<Record<string, unknown>> }): Promise<{ count: number }>;
  };
}

export interface LedgerDb extends LedgerEntryTxClient {
  payout?: {
    findMany(args?: { where?: Record<string, unknown> }): Promise<
      Array<{
        id: string;
        depositRequestId: string;
        amount: unknown;
        currency: string;
        status: string;
        createdAt: Date | string;
      }>
    >;
  };
  $transaction<T>(fn: (tx: LedgerEntryTxClient) => Promise<T>): Promise<T>;
}

export interface LedgerServiceDeps {
  db?: LedgerDb;
}

export type PostLedgerLineInput = LedgerLineInput & {
  depositRequestId?: string | null;
  paymentIntentId?: string | null;
  payoutId?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  description?: string | null;
};

export type PostBalancedEntryInput = {
  transactionId: string;
  lines: readonly PostLedgerLineInput[];
  depositRequestId?: string | null;
  paymentIntentId?: string | null;
  payoutId?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  description?: string | null;
  createdAt?: Date;
};

export type PostBalancedEntryResult = {
  transactionId: string;
  entries: LedgerEntryRecord[];
  idempotentReplay: boolean;
};

export type ReverseTransactionInput = {
  originalTransactionId: string;
  reversalTransactionId?: string;
  description?: string;
  createdAt?: Date;
};

/** Converts an integer micro-unit amount (`10^-6`) to a fixed 6-decimal string (`Decimal(18, 6)`). */
export function fromLedgerMicroUnits(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / LEDGER_SCALE;
  const frac = (abs % LEDGER_SCALE).toString().padStart(6, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/** Parses a number, decimal string, or Prisma Decimal-like object into integer micro-units. */
export function decimalToMicroUnits(value: unknown, fieldName = "amount"): bigint {
  if (typeof value === "number" || typeof value === "string") {
    return toLedgerMicroUnits(value, fieldName);
  }
  if (value !== null && typeof value === "object" && "toString" in value) {
    return toLedgerMicroUnits((value as { toString(): string }).toString(), fieldName);
  }
  throw new LedgerBalanceError(`Ledger ${fieldName} must be a number, string, or Decimal.`);
}

export async function resolveLedgerDb(deps?: LedgerServiceDeps): Promise<LedgerDb> {
  if (deps?.db) return deps.db;
  const mod = await import("@/server/db");
  return mod.prisma as unknown as LedgerDb;
}

type NormalizedLine = {
  account: LedgerAccount;
  debitMicro: bigint;
  creditMicro: bigint;
  currency: string;
  depositRequestId: string | null;
  paymentIntentId: string | null;
  payoutId: string | null;
  referenceType: string | null;
  referenceId: string | null;
  description: string | null;
};

function normalizeNullableString(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function canonicalSignature(
  rows: ReadonlyArray<{
    account: string;
    currency: string;
    debitMicro: bigint;
    creditMicro: bigint;
    depositRequestId: string | null;
    paymentIntentId: string | null;
    payoutId: string | null;
    referenceType: string | null;
    referenceId: string | null;
  }>,
): string[] {
  return rows
    .map((r) =>
      [
        r.account,
        r.currency.trim().toUpperCase(),
        r.debitMicro.toString(),
        r.creditMicro.toString(),
        r.depositRequestId ?? "",
        r.paymentIntentId ?? "",
        r.payoutId ?? "",
        r.referenceType ?? "",
        r.referenceId ?? "",
      ].join("|"),
    )
    .sort();
}

function signaturesEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function validateAndNormalizeLines(input: PostBalancedEntryInput): NormalizedLine[] {
  const normalized: NormalizedLine[] = input.lines.map((line) => {
    const account = line.account.trim();
    if (!isLedgerAccount(account)) {
      throw new LedgerAccountError(account);
    }
    const currency = line.currency.trim().toUpperCase();
    return {
      account,
      debitMicro: toLedgerMicroUnits(line.debit, "debit"),
      creditMicro: toLedgerMicroUnits(line.credit, "credit"),
      currency,
      depositRequestId: normalizeNullableString(line.depositRequestId ?? input.depositRequestId),
      paymentIntentId: normalizeNullableString(line.paymentIntentId ?? input.paymentIntentId),
      payoutId: normalizeNullableString(line.payoutId ?? input.payoutId),
      referenceType: normalizeNullableString(line.referenceType ?? input.referenceType),
      referenceId: normalizeNullableString(line.referenceId ?? input.referenceId),
      description: normalizeNullableString(line.description ?? input.description),
    };
  });

  assertBalancedLedgerLines(
    normalized.map((line) => ({
      account: line.account,
      debit: fromLedgerMicroUnits(line.debitMicro),
      credit: fromLedgerMicroUnits(line.creditMicro),
      currency: line.currency,
    })),
  );

  return normalized;
}

/**
 * Atomically posts an append-only, double-entry balanced transaction batch (`sum(debit) === sum(credit)`
 * in micro-units per currency). Replays existing entries idempotently when `transactionId` matches.
 */
export async function postBalancedEntry(
  input: PostBalancedEntryInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const transactionId = input.transactionId?.trim();
  if (!transactionId) {
    throw new LedgerServiceError("transactionId is required.", 400);
  }

  const normalizedLines = validateAndNormalizeLines(input);
  const incomingSig = canonicalSignature(normalizedLines);
  const db = await resolveLedgerDb(deps);

  return db.$transaction(async (tx) => {
    const existing = await tx.ledgerEntry.findMany({
      where: { transactionId },
      orderBy: { createdAt: "asc" },
    });

    if (existing.length > 0) {
      const existingSig = canonicalSignature(
        existing.map((row) => ({
          account: row.account,
          currency: row.currency,
          debitMicro: decimalToMicroUnits(row.debit, "existing.debit"),
          creditMicro: decimalToMicroUnits(row.credit, "existing.credit"),
          depositRequestId: row.depositRequestId ?? null,
          paymentIntentId: row.paymentIntentId ?? null,
          payoutId: row.payoutId ?? null,
          referenceType: row.referenceType ?? null,
          referenceId: row.referenceId ?? null,
        })),
      );
      if (!signaturesEqual(existingSig, incomingSig)) {
        throw new LedgerConflictError(transactionId);
      }
      return {
        transactionId,
        entries: existing,
        idempotentReplay: true,
      };
    }

    await tx.ledgerEntry.createMany({
      data: normalizedLines.map((line) => ({
        transactionId,
        account: line.account,
        debit: fromLedgerMicroUnits(line.debitMicro),
        credit: fromLedgerMicroUnits(line.creditMicro),
        currency: line.currency,
        depositRequestId: line.depositRequestId,
        paymentIntentId: line.paymentIntentId,
        payoutId: line.payoutId,
        referenceType: line.referenceType,
        referenceId: line.referenceId,
        description: line.description,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      })),
    });

    const created = await tx.ledgerEntry.findMany({
      where: { transactionId },
      orderBy: { createdAt: "asc" },
    });

    return {
      transactionId,
      entries: created,
      idempotentReplay: false,
    };
  });
}

/**
 * Appends a compensating reversal transaction swapping `debit` and `credit` on every entry
 * of `originalTransactionId`. Existing rows are never updated or deleted.
 */
export async function reverseTransaction(
  input: ReverseTransactionInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const originalTransactionId = input.originalTransactionId?.trim();
  if (!originalTransactionId) {
    throw new LedgerServiceError("originalTransactionId is required.", 400);
  }

  const reversalTransactionId = (
    input.reversalTransactionId?.trim() || `rev:${originalTransactionId}`
  ).trim();
  if (reversalTransactionId === originalTransactionId) {
    throw new LedgerServiceError(
      "reversalTransactionId must differ from originalTransactionId.",
      400,
    );
  }

  const db = await resolveLedgerDb(deps);
  const originalEntries = await db.ledgerEntry.findMany({
    where: { transactionId: originalTransactionId },
    orderBy: { createdAt: "asc" },
  });
  if (originalEntries.length === 0) {
    throw new LedgerNotFoundError(originalTransactionId);
  }

  const lines: PostLedgerLineInput[] = originalEntries.map((entry) => ({
    account: entry.account,
    debit: fromLedgerMicroUnits(decimalToMicroUnits(entry.credit, "original.credit")),
    credit: fromLedgerMicroUnits(decimalToMicroUnits(entry.debit, "original.debit")),
    currency: entry.currency,
    depositRequestId: entry.depositRequestId,
    paymentIntentId: entry.paymentIntentId,
    payoutId: entry.payoutId,
    referenceType: "REVERSAL",
    referenceId: originalTransactionId,
    description:
      input.description?.trim() || `Reversal of ledger transaction ${originalTransactionId}`,
  }));

  return postBalancedEntry(
    {
      transactionId: reversalTransactionId,
      lines,
      referenceType: "REVERSAL",
      referenceId: originalTransactionId,
      description:
        input.description?.trim() || `Reversal of ledger transaction ${originalTransactionId}`,
      createdAt: input.createdAt,
    },
    deps,
  );
}

export type RecordFiatIntentConfirmedInput = {
  depositRequestId: string;
  paymentIntentId: string;
  fiatCurrency: string;
  grossFiatAmount: LedgerAmountInput;
  providerFeeAmount?: LedgerAmountInput;
  /** Portion credited to GUEST_REFUNDABLE (defaults to grossFiatAmount; differs under GUEST_PAYS). */
  refundableFiatAmount?: LedgerAmountInput;
  transactionId?: string;
  description?: string;
  createdAt?: Date;
};

/** Records confirmed fiat receipt into `FIAT_CLEARING`, processor fee expense, and guest custody. */
export async function recordFiatIntentConfirmedEntries(
  input: RecordFiatIntentConfirmedInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const fiatCurrency = input.fiatCurrency.trim().toUpperCase();
  const grossMicro = toLedgerMicroUnits(input.grossFiatAmount, "grossFiatAmount");
  const feeMicro = toLedgerMicroUnits(input.providerFeeAmount ?? 0, "providerFeeAmount");
  const refundableMicro =
    input.refundableFiatAmount !== undefined
      ? toLedgerMicroUnits(input.refundableFiatAmount, "refundableFiatAmount")
      : grossMicro;

  if (grossMicro <= 0n || refundableMicro <= 0n) {
    throw new LedgerBalanceError("Confirmed fiat amounts must be positive.");
  }
  const netClearingMicro = grossMicro - feeMicro;
  if (netClearingMicro < 0n) {
    throw new LedgerBalanceError("providerFeeAmount cannot exceed grossFiatAmount.");
  }
  const surchargeRevenueMicro = grossMicro - refundableMicro;
  if (surchargeRevenueMicro < 0n) {
    throw new LedgerBalanceError("refundableFiatAmount cannot exceed grossFiatAmount.");
  }

  const lines: PostLedgerLineInput[] = [];
  if (netClearingMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.FIAT_CLEARING,
      debit: fromLedgerMicroUnits(netClearingMicro),
      credit: "0",
      currency: fiatCurrency,
    });
  }
  if (feeMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE,
      debit: fromLedgerMicroUnits(feeMicro),
      credit: "0",
      currency: fiatCurrency,
    });
  }
  lines.push({
    account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
    debit: "0",
    credit: fromLedgerMicroUnits(refundableMicro),
    currency: fiatCurrency,
  });
  if (surchargeRevenueMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE,
      debit: "0",
      credit: fromLedgerMicroUnits(surchargeRevenueMicro),
      currency: fiatCurrency,
    });
  }

  return postBalancedEntry(
    {
      transactionId: input.transactionId?.trim() || `fiat_confirm:${input.paymentIntentId}`,
      depositRequestId: input.depositRequestId,
      paymentIntentId: input.paymentIntentId,
      referenceType: "FIAT_CONFIRM",
      referenceId: input.paymentIntentId,
      description:
        input.description?.trim() || `Fiat payment confirmed for intent ${input.paymentIntentId}`,
      lines,
      createdAt: input.createdAt,
    },
    deps,
  );
}

export type RecordEscrowFundedInput = {
  depositRequestId: string;
  paymentIntentId?: string | null;
  escrowRecordId?: string | null;
  fiatCurrency?: string;
  fiatClearedAmount?: LedgerAmountInput;
  usdcFundedAmount: LedgerAmountInput;
  networkFeeAmount?: LedgerAmountInput;
  transactionId?: string;
  description?: string;
  createdAt?: Date;
};

/** Records USDC escrow funding (and optional fiat-to-USDC FX clearing and network gas fee). */
export async function recordEscrowFundedEntries(
  input: RecordEscrowFundedInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const usdcMicro = toLedgerMicroUnits(input.usdcFundedAmount, "usdcFundedAmount");
  const networkFeeMicro = toLedgerMicroUnits(input.networkFeeAmount ?? 0, "networkFeeAmount");
  if (usdcMicro <= 0n) {
    throw new LedgerBalanceError("usdcFundedAmount must be positive.");
  }

  const lines: PostLedgerLineInput[] = [];
  const fiatCurrency = input.fiatCurrency?.trim().toUpperCase();
  if (fiatCurrency && fiatCurrency !== "USDC") {
    const fiatClearedMicro = toLedgerMicroUnits(
      input.fiatClearedAmount ?? input.usdcFundedAmount,
      "fiatClearedAmount",
    );
    if (fiatClearedMicro <= 0n) {
      throw new LedgerBalanceError("fiatClearedAmount must be positive when fiatCurrency is set.");
    }
    lines.push(
      {
        account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
        debit: fromLedgerMicroUnits(fiatClearedMicro),
        credit: "0",
        currency: fiatCurrency,
      },
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: "0",
        credit: fromLedgerMicroUnits(fiatClearedMicro),
        currency: fiatCurrency,
      },
    );
  }

  if (fiatCurrency !== "USDC") {
    lines.push(
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: fromLedgerMicroUnits(usdcMicro),
        credit: "0",
        currency: "USDC",
      },
      {
        account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
        debit: "0",
        credit: fromLedgerMicroUnits(usdcMicro),
        currency: "USDC",
      },
    );
  }

  if (networkFeeMicro > 0n) {
    lines.push(
      {
        account: LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE,
        debit: fromLedgerMicroUnits(networkFeeMicro),
        credit: "0",
        currency: "USDC",
      },
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: "0",
        credit: fromLedgerMicroUnits(networkFeeMicro),
        currency: "USDC",
      },
    );
  }

  const refId = input.escrowRecordId ?? input.depositRequestId;
  const transactionId = input.transactionId?.trim() || `escrow_fund:${input.depositRequestId}`;
  if (lines.length === 0) {
    return { transactionId, entries: [], idempotentReplay: false };
  }

  return postBalancedEntry(
    {
      transactionId,
      depositRequestId: input.depositRequestId,
      paymentIntentId: input.paymentIntentId ?? null,
      referenceType: "ESCROW_FUND",
      referenceId: refId,
      description:
        input.description?.trim() || `Escrow funded for deposit ${input.depositRequestId}`,
      lines,
      createdAt: input.createdAt,
    },
    deps,
  );
}

export type RecordEscrowReleasedOrSplitInput = {
  depositRequestId: string;
  referenceId?: string;
  currency?: string;
  fundedUsdcAmount: LedgerAmountInput;
  guestRefundAmount: LedgerAmountInput;
  hostPayableAmount: LedgerAmountInput;
  platformFeeAmount: LedgerAmountInput;
  networkFeeAmount?: LedgerAmountInput;
  feeAllocationMode?: "WITHHELD_FROM_ESCROW" | "PLATFORM_ABSORBED";
  transactionId?: string;
  description?: string;
  createdAt?: Date;
};

/**
 * Records escrow release or dispute split across `GUEST_REFUNDABLE`, `HOST_PAYABLE`,
 * `PLATFORM_FEE_REVENUE`, and `NETWORK_FEE_EXPENSE`, balanced to the micro-unit.
 */
export async function recordEscrowReleasedOrSplitEntries(
  input: RecordEscrowReleasedOrSplitInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const currency = (input.currency ?? "USDC").trim().toUpperCase();
  const fundedMicro = toLedgerMicroUnits(input.fundedUsdcAmount, "fundedUsdcAmount");
  const guestRefundMicro = toLedgerMicroUnits(input.guestRefundAmount, "guestRefundAmount");
  const hostPayableMicro = toLedgerMicroUnits(input.hostPayableAmount, "hostPayableAmount");
  const platformFeeMicro = toLedgerMicroUnits(input.platformFeeAmount, "platformFeeAmount");
  const networkFeeMicro = toLedgerMicroUnits(input.networkFeeAmount ?? 0, "networkFeeAmount");
  const mode = input.feeAllocationMode ?? "WITHHELD_FROM_ESCROW";

  const expectedSum =
    mode === "WITHHELD_FROM_ESCROW"
      ? guestRefundMicro + hostPayableMicro + platformFeeMicro + networkFeeMicro
      : guestRefundMicro + hostPayableMicro + platformFeeMicro;

  if (expectedSum !== fundedMicro) {
    throw new LedgerBalanceError(
      `Escrow release/split allocations (${expectedSum}) do not equal fundedUsdcAmount (${fundedMicro}).`,
    );
  }

  const guestReductionMicro = fundedMicro - guestRefundMicro;
  const grossFeeRevenueMicro =
    mode === "WITHHELD_FROM_ESCROW" ? platformFeeMicro + networkFeeMicro : platformFeeMicro;

  const lines: PostLedgerLineInput[] = [];
  if (guestReductionMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
      debit: fromLedgerMicroUnits(guestReductionMicro),
      credit: "0",
      currency,
    });
  }
  if (hostPayableMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.HOST_PAYABLE,
      debit: "0",
      credit: fromLedgerMicroUnits(hostPayableMicro),
      currency,
    });
  }
  if (grossFeeRevenueMicro > 0n) {
    lines.push({
      account: LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE,
      debit: "0",
      credit: fromLedgerMicroUnits(grossFeeRevenueMicro),
      currency,
    });
  }
  if (networkFeeMicro > 0n) {
    lines.push(
      {
        account: LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE,
        debit: fromLedgerMicroUnits(networkFeeMicro),
        credit: "0",
        currency,
      },
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: "0",
        credit: fromLedgerMicroUnits(networkFeeMicro),
        currency,
      },
    );
  }

  const refId = input.referenceId?.trim() || input.depositRequestId;
  const transactionId =
    input.transactionId?.trim() || `escrow_release:${input.depositRequestId}:${refId}`;

  if (lines.length === 0) {
    return { transactionId, entries: [], idempotentReplay: false };
  }

  return postBalancedEntry(
    {
      transactionId,
      depositRequestId: input.depositRequestId,
      referenceType: "ESCROW_RELEASE",
      referenceId: refId,
      description:
        input.description?.trim() ||
        `Escrow release/split settled for deposit ${input.depositRequestId}`,
      lines,
      createdAt: input.createdAt,
    },
    deps,
  );
}

export type RecordPayoutSettledInput = {
  depositRequestId: string;
  payoutId: string;
  beneficiaryRole: "GUEST" | "HOST";
  usdcAmount: LedgerAmountInput;
  payoutCurrency?: string;
  payoutAmount?: LedgerAmountInput;
  providerFeeAmount?: LedgerAmountInput;
  settlementAccount?: "FIAT_CLEARING" | "USDC_CLEARING";
  transactionId?: string;
  description?: string;
  createdAt?: Date;
};

/** Records a settled off-ramp or USDC payout, extinguishing `GUEST_REFUNDABLE` or `HOST_PAYABLE`. */
export async function recordPayoutSettledEntries(
  input: RecordPayoutSettledInput,
  deps?: LedgerServiceDeps,
): Promise<PostBalancedEntryResult> {
  const custodyAccount =
    input.beneficiaryRole === "GUEST"
      ? LEDGER_ACCOUNTS.GUEST_REFUNDABLE
      : LEDGER_ACCOUNTS.HOST_PAYABLE;

  const usdcMicro = toLedgerMicroUnits(input.usdcAmount, "usdcAmount");
  const payoutCurrency = (input.payoutCurrency ?? "USDC").trim().toUpperCase();
  const payoutMicro = toLedgerMicroUnits(input.payoutAmount ?? input.usdcAmount, "payoutAmount");
  const providerFeeMicro = toLedgerMicroUnits(input.providerFeeAmount ?? 0, "providerFeeAmount");

  if (usdcMicro <= 0n || payoutMicro <= 0n) {
    throw new LedgerBalanceError("Settled payout amounts must be positive.");
  }

  const lines: PostLedgerLineInput[] = [];
  if (payoutCurrency === "USDC") {
    const settlementAccount = input.settlementAccount ?? LEDGER_ACCOUNTS.USDC_CLEARING;
    lines.push({
      account: custodyAccount,
      debit: fromLedgerMicroUnits(usdcMicro),
      credit: "0",
      currency: "USDC",
    });
    if (providerFeeMicro > 0n) {
      lines.push({
        account: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE,
        debit: fromLedgerMicroUnits(providerFeeMicro),
        credit: "0",
        currency: "USDC",
      });
    }
    lines.push({
      account: settlementAccount,
      debit: "0",
      credit: fromLedgerMicroUnits(usdcMicro + providerFeeMicro),
      currency: "USDC",
    });
  } else {
    const settlementAccount = input.settlementAccount ?? LEDGER_ACCOUNTS.FIAT_CLEARING;
    lines.push(
      {
        account: custodyAccount,
        debit: fromLedgerMicroUnits(usdcMicro),
        credit: "0",
        currency: "USDC",
      },
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: "0",
        credit: fromLedgerMicroUnits(usdcMicro),
        currency: "USDC",
      },
      {
        account: LEDGER_ACCOUNTS.USDC_CLEARING,
        debit: fromLedgerMicroUnits(payoutMicro),
        credit: "0",
        currency: payoutCurrency,
      },
    );
    if (providerFeeMicro > 0n) {
      lines.push({
        account: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE,
        debit: fromLedgerMicroUnits(providerFeeMicro),
        credit: "0",
        currency: payoutCurrency,
      });
    }
    lines.push({
      account: settlementAccount,
      debit: "0",
      credit: fromLedgerMicroUnits(payoutMicro + providerFeeMicro),
      currency: payoutCurrency,
    });
  }

  return postBalancedEntry(
    {
      transactionId: input.transactionId?.trim() || `payout_settle:${input.payoutId}`,
      depositRequestId: input.depositRequestId,
      payoutId: input.payoutId,
      referenceType: "PAYOUT_SETTLE",
      referenceId: input.payoutId,
      description:
        input.description?.trim() ||
        `Payout ${input.payoutId} settled for ${input.beneficiaryRole.toLowerCase()}`,
      lines,
      createdAt: input.createdAt,
    },
    deps,
  );
}
