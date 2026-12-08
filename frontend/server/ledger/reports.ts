import {
  LEDGER_ACCOUNTS,
  LEDGER_ACCOUNT_CODES,
  computeAccountBalanceMicroUnits,
  isLedgerAccount,
  type LedgerAccount,
} from "./accounts.ts";
import {
  LedgerServiceError,
  decimalToMicroUnits,
  fromLedgerMicroUnits,
  resolveLedgerDb,
  type LedgerEntryRecord,
  type LedgerServiceDeps,
} from "./service.ts";

export type AccountBalanceSummary = {
  debit: string;
  credit: string;
  netBalance: string;
};

export type DepositCurrencySummary = {
  totalFunded: string;
  providerFees: string;
  platformFeeRevenue: string;
  networkFeeExpense: string;
  releasedToHost: string;
  releasedToGuest: string;
  paidOutToGuest: string;
  paidOutToHost: string;
  remainingGuestRefundable: string;
  remainingHostPayable: string;
  fiatClearingBalance: string;
  usdcClearingBalance: string;
  totalDebit: string;
  totalCredit: string;
  isBalanced: boolean;
};

export type DepositLedgerReport = {
  depositRequestId: string;
  currencies: string[];
  entryCount: number;
  transactionCount: number;
  isBalanced: boolean;
  balancesByAccountAndCurrency: Record<string, Partial<Record<LedgerAccount, AccountBalanceSummary>>>;
  summaryByCurrency: Record<string, DepositCurrencySummary>;
};

export type PeriodCurrencySummary = {
  platformFeeRevenue: string;
  networkFeeExpense: string;
  providerFeeExpense: string;
  guestRefundableBalance: string;
  hostPayableBalance: string;
  fiatClearingBalance: string;
  usdcClearingBalance: string;
  pendingPayoutTotal: string;
  totalDebit: string;
  totalCredit: string;
  isBalanced: boolean;
};

export type PeriodLedgerReport = {
  periodStart: string;
  periodEnd: string;
  currencies: string[];
  entryCount: number;
  transactionCount: number;
  isBalanced: boolean;
  byCurrency: Record<string, PeriodCurrencySummary>;
};

type CurrencyAccumulator = {
  totalDebit: bigint;
  totalCredit: bigint;
  accounts: Map<LedgerAccount, { debit: bigint; credit: bigint }>;
};

function accumulateEntries(entries: readonly LedgerEntryRecord[]) {
  const byCurrency = new Map<string, CurrencyAccumulator>();
  const txIds = new Set<string>();

  for (const entry of entries) {
    txIds.add(entry.transactionId);
    const currency = entry.currency.trim().toUpperCase();
    let acc = byCurrency.get(currency);
    if (!acc) {
      acc = { totalDebit: 0n, totalCredit: 0n, accounts: new Map() };
      byCurrency.set(currency, acc);
    }

    const debit = decimalToMicroUnits(entry.debit, "entry.debit");
    const credit = decimalToMicroUnits(entry.credit, "entry.credit");
    acc.totalDebit += debit;
    acc.totalCredit += credit;

    if (isLedgerAccount(entry.account)) {
      const prev = acc.accounts.get(entry.account) ?? { debit: 0n, credit: 0n };
      acc.accounts.set(entry.account, {
        debit: prev.debit + debit,
        credit: prev.credit + credit,
      });
    }
  }

  return { byCurrency, txIds };
}

function getNetAccountMicro(acc: CurrencyAccumulator | undefined, account: LedgerAccount): bigint {
  const totals = acc?.accounts.get(account);
  if (!totals) return 0n;
  return computeAccountBalanceMicroUnits(account, totals.debit, totals.credit);
}

/**
 * Generates an exact per-deposit ledger breakdown across accounts and currencies
 * (funded totals, fees, releases/splits, payouts, and remaining refundable/payable balances).
 */
export async function getDepositLedgerReport(
  depositRequestId: string,
  deps?: LedgerServiceDeps,
): Promise<DepositLedgerReport> {
  const normalizedId = depositRequestId?.trim();
  if (!normalizedId) {
    throw new LedgerServiceError("depositRequestId is required.", 400);
  }

  const db = await resolveLedgerDb(deps);
  const entries = await db.ledgerEntry.findMany({
    where: { depositRequestId: normalizedId },
    orderBy: { createdAt: "asc" },
  });

  const { byCurrency, txIds } = accumulateEntries(entries);
  const currencies = [...byCurrency.keys()].sort();
  const balancesByAccountAndCurrency: DepositLedgerReport["balancesByAccountAndCurrency"] = {};
  const summaryByCurrency: DepositLedgerReport["summaryByCurrency"] = {};

  const paidOutGuestByCurrency = new Map<string, bigint>();
  const paidOutHostByCurrency = new Map<string, bigint>();
  const fundedByCurrency = new Map<string, bigint>();
  const releasedHostByCurrency = new Map<string, bigint>();
  const releaseSeenByCurrency = new Set<string>();
  const txReferenceType = new Map<string, string>();

  for (const entry of entries) {
    if (entry.referenceType && entry.referenceType !== "REVERSAL") {
      txReferenceType.set(entry.transactionId, entry.referenceType);
    }
  }

  for (const entry of entries) {
    const currency = entry.currency.trim().toUpperCase();
    const debit = decimalToMicroUnits(entry.debit, "entry.debit");
    const credit = decimalToMicroUnits(entry.credit, "entry.credit");
    const effectiveType =
      entry.referenceType === "REVERSAL" && entry.referenceId
        ? txReferenceType.get(entry.referenceId)
        : entry.referenceType;
    const sign = entry.referenceType === "REVERSAL" ? -1n : 1n;

    if (effectiveType === "FIAT_CONFIRM" && entry.account === LEDGER_ACCOUNTS.GUEST_REFUNDABLE) {
      const delta = sign > 0n ? credit : -debit;
      fundedByCurrency.set(currency, (fundedByCurrency.get(currency) ?? 0n) + delta);
    }
    if (effectiveType === "ESCROW_FUND" && entry.account === LEDGER_ACCOUNTS.USDC_CLEARING) {
      const delta = sign > 0n ? debit : -credit;
      if (delta !== 0n && (sign > 0n ? debit > 0n : credit > 0n)) {
        fundedByCurrency.set(currency, (fundedByCurrency.get(currency) ?? 0n) + delta);
      }
    }
    if (effectiveType === "ESCROW_RELEASE") {
      releaseSeenByCurrency.add(currency);
      if (entry.account === LEDGER_ACCOUNTS.HOST_PAYABLE) {
        const delta = sign > 0n ? credit : -debit;
        releasedHostByCurrency.set(currency, (releasedHostByCurrency.get(currency) ?? 0n) + delta);
      }
    }
    if (effectiveType === "PAYOUT_SETTLE" || (entry.payoutId && entry.referenceType !== "REVERSAL")) {
      if (entry.account === LEDGER_ACCOUNTS.GUEST_REFUNDABLE) {
        const delta = sign > 0n ? debit : -credit;
        paidOutGuestByCurrency.set(currency, (paidOutGuestByCurrency.get(currency) ?? 0n) + delta);
      } else if (entry.account === LEDGER_ACCOUNTS.HOST_PAYABLE) {
        const delta = sign > 0n ? debit : -credit;
        paidOutHostByCurrency.set(currency, (paidOutHostByCurrency.get(currency) ?? 0n) + delta);
      }
    }
  }

  let allBalanced = true;

  for (const currency of currencies) {
    const acc = byCurrency.get(currency)!;
    const isBalanced = acc.totalDebit === acc.totalCredit;
    if (!isBalanced) allBalanced = false;

    const accountMap: Partial<Record<LedgerAccount, AccountBalanceSummary>> = {};
    for (const code of LEDGER_ACCOUNT_CODES) {
      const totals = acc.accounts.get(code);
      if (!totals) continue;
      accountMap[code] = {
        debit: fromLedgerMicroUnits(totals.debit),
        credit: fromLedgerMicroUnits(totals.credit),
        netBalance: fromLedgerMicroUnits(
          computeAccountBalanceMicroUnits(code, totals.debit, totals.credit),
        ),
      };
    }
    balancesByAccountAndCurrency[currency] = accountMap;

    const remainingGuest = getNetAccountMicro(acc, LEDGER_ACCOUNTS.GUEST_REFUNDABLE);
    const remainingHost = getNetAccountMicro(acc, LEDGER_ACCOUNTS.HOST_PAYABLE);
    const paidGuest = paidOutGuestByCurrency.get(currency) ?? 0n;
    const paidHost = paidOutHostByCurrency.get(currency) ?? 0n;
    const releasedGuest = releaseSeenByCurrency.has(currency) ? remainingGuest + paidGuest : 0n;

    summaryByCurrency[currency] = {
      totalFunded: fromLedgerMicroUnits(fundedByCurrency.get(currency) ?? 0n),
      providerFees: fromLedgerMicroUnits(getNetAccountMicro(acc, LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE)),
      platformFeeRevenue: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE),
      ),
      networkFeeExpense: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE),
      ),
      releasedToHost: fromLedgerMicroUnits(releasedHostByCurrency.get(currency) ?? 0n),
      releasedToGuest: fromLedgerMicroUnits(releasedGuest),
      paidOutToGuest: fromLedgerMicroUnits(paidGuest),
      paidOutToHost: fromLedgerMicroUnits(paidHost),
      remainingGuestRefundable: fromLedgerMicroUnits(remainingGuest),
      remainingHostPayable: fromLedgerMicroUnits(remainingHost),
      fiatClearingBalance: fromLedgerMicroUnits(getNetAccountMicro(acc, LEDGER_ACCOUNTS.FIAT_CLEARING)),
      usdcClearingBalance: fromLedgerMicroUnits(getNetAccountMicro(acc, LEDGER_ACCOUNTS.USDC_CLEARING)),
      totalDebit: fromLedgerMicroUnits(acc.totalDebit),
      totalCredit: fromLedgerMicroUnits(acc.totalCredit),
      isBalanced,
    };
  }

  return {
    depositRequestId: normalizedId,
    currencies,
    entryCount: entries.length,
    transactionCount: txIds.size,
    isBalanced: allBalanced,
    balancesByAccountAndCurrency,
    summaryByCurrency,
  };
}

const PENDING_PAYOUT_STATUSES = ["CREATED", "PENDING", "PROCESSING"];

/**
 * Generates a period summary across currencies (revenues, fee expenses, custody balances,
 * and pending payouts) over `[from, to]`.
 */
export async function getPeriodLedgerReport(
  input: { from: Date; to: Date },
  deps?: LedgerServiceDeps,
): Promise<PeriodLedgerReport> {
  if (!(input.from instanceof Date) || Number.isNaN(input.from.getTime())) {
    throw new LedgerServiceError("from must be a valid Date.", 400);
  }
  if (!(input.to instanceof Date) || Number.isNaN(input.to.getTime())) {
    throw new LedgerServiceError("to must be a valid Date.", 400);
  }
  if (input.from.getTime() > input.to.getTime()) {
    throw new LedgerServiceError("from must be less than or equal to to.", 400);
  }

  const db = await resolveLedgerDb(deps);
  const entries = await db.ledgerEntry.findMany({
    where: {
      createdAt: {
        gte: input.from,
        lte: input.to,
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const pendingPayoutMicroByCurrency = new Map<string, bigint>();
  if (db.payout?.findMany) {
    const pendingPayouts = await db.payout.findMany({
      where: {
        status: { in: PENDING_PAYOUT_STATUSES },
        createdAt: {
          gte: input.from,
          lte: input.to,
        },
      },
    });
    for (const payout of pendingPayouts) {
      const currency = payout.currency.trim().toUpperCase();
      const amount = decimalToMicroUnits(payout.amount, "payout.amount");
      pendingPayoutMicroByCurrency.set(
        currency,
        (pendingPayoutMicroByCurrency.get(currency) ?? 0n) + amount,
      );
    }
  }

  const { byCurrency: accByCurrency, txIds } = accumulateEntries(entries);
  const allCurrencies = new Set<string>([
    ...accByCurrency.keys(),
    ...pendingPayoutMicroByCurrency.keys(),
  ]);
  const currencies = [...allCurrencies].sort();
  const byCurrency: Record<string, PeriodCurrencySummary> = {};
  let allBalanced = true;

  for (const currency of currencies) {
    const acc = accByCurrency.get(currency);
    const totalDebit = acc?.totalDebit ?? 0n;
    const totalCredit = acc?.totalCredit ?? 0n;
    const isBalanced = totalDebit === totalCredit;
    if (!isBalanced) allBalanced = false;

    byCurrency[currency] = {
      platformFeeRevenue: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE),
      ),
      networkFeeExpense: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE),
      ),
      providerFeeExpense: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE),
      ),
      guestRefundableBalance: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.GUEST_REFUNDABLE),
      ),
      hostPayableBalance: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.HOST_PAYABLE),
      ),
      fiatClearingBalance: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.FIAT_CLEARING),
      ),
      usdcClearingBalance: fromLedgerMicroUnits(
        getNetAccountMicro(acc, LEDGER_ACCOUNTS.USDC_CLEARING),
      ),
      pendingPayoutTotal: fromLedgerMicroUnits(pendingPayoutMicroByCurrency.get(currency) ?? 0n),
      totalDebit: fromLedgerMicroUnits(totalDebit),
      totalCredit: fromLedgerMicroUnits(totalCredit),
      isBalanced,
    };
  }

  return {
    periodStart: input.from.toISOString(),
    periodEnd: input.to.toISOString(),
    currencies,
    entryCount: entries.length,
    transactionCount: txIds.size,
    isBalanced: allBalanced,
    byCurrency,
  };
}
