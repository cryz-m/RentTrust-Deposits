import type { LedgerAmountInput } from "../../lib/fiat-domain.ts";
import { captureServerError } from "../observability/logger.ts";
import { LEDGER_ACCOUNTS, computeAccountBalanceMicroUnits } from "./accounts.ts";
import {
  LedgerServiceError,
  decimalToMicroUnits,
  fromLedgerMicroUnits,
  type LedgerEntryRecord,
} from "./service.ts";

export type ProviderSettlementKind = "PAYMENT_INTENT" | "PAYOUT";

export type ProviderSettlementItem = {
  kind: ProviderSettlementKind;
  providerRefId: string;
  internalId?: string;
  status: string;
  amount: LedgerAmountInput;
  currency: string;
  settledAt?: Date | string;
};

export type OnChainEscrowSnapshot = {
  depositRequestId: string;
  contractId?: string;
  currency?: string;
  onChainBalance: LedgerAmountInput;
  fundedAmount?: LedgerAmountInput;
  releasedToGuestAmount?: LedgerAmountInput;
  releasedToHostAmount?: LedgerAmountInput;
  feesWithheldAmount?: LedgerAmountInput;
};

export type ReconciliationMismatchType =
  | "MISSING_IN_DB"
  | "MISSING_IN_PROVIDER"
  | "STATUS_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "MISSING_ESCROW_RECORD"
  | "ESCROW_BALANCE_MISMATCH"
  | "ESCROW_FUNDED_MISMATCH"
  | "ESCROW_RELEASE_MISMATCH"
  | "LEDGER_ESCROW_MISMATCH";

export type ReconciliationMismatch = {
  category: "PROVIDER_SETTLEMENT" | "ON_CHAIN_ESCROW";
  type: ReconciliationMismatchType;
  referenceId: string;
  kind?: ProviderSettlementKind;
  depositRequestId?: string;
  currency?: string;
  expected?: string;
  actual?: string;
  details: string;
};

export type ReconPaymentIntentRecord = {
  id: string;
  depositRequestId: string;
  provider: string;
  providerIntentId: string | null;
  fiatCurrency: string;
  fiatAmount: unknown;
  usdcAmount: unknown;
  status: string;
  confirmedAt: Date | string | null;
  createdAt: Date | string;
};

export type ReconPayoutRecord = {
  id: string;
  depositRequestId: string;
  provider: string;
  providerPayoutId: string | null;
  currency: string;
  amount: unknown;
  status: string;
  paidAt: Date | string | null;
  createdAt: Date | string;
};

export type ReconEscrowRecord = {
  id: string;
  depositRequestId: string;
  contractId: string;
  fundedAmount: unknown;
  releasedToGuestAmount: unknown;
  releasedToHostAmount: unknown;
  feesWithheldAmount: unknown;
};

export type ReconciliationRunRecord = {
  id: string;
  periodStart: Date | string;
  periodEnd: Date | string;
  provider: string;
  status: string;
  expectedCount: number;
  matchedCount: number;
  mismatchCount: number;
  totalsJson: unknown;
  mismatchesJson: unknown;
  completedAt: Date | string | null;
  createdAt: Date | string;
};

export interface ReconciliationDb {
  paymentIntent: {
    findMany(args?: { where?: Record<string, unknown> }): Promise<ReconPaymentIntentRecord[]>;
  };
  payout: {
    findMany(args?: { where?: Record<string, unknown> }): Promise<ReconPayoutRecord[]>;
  };
  escrowRecord: {
    findMany(args?: { where?: Record<string, unknown> }): Promise<ReconEscrowRecord[]>;
  };
  ledgerEntry: {
    findMany(args?: { where?: Record<string, unknown> }): Promise<LedgerEntryRecord[]>;
  };
  reconciliationRun: {
    create(args: { data: Record<string, unknown> }): Promise<ReconciliationRunRecord>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<ReconciliationRunRecord>;
  };
}

export interface DailyReconciliationDeps {
  db?: ReconciliationDb;
  fetchProviderSettlements?: (input: {
    provider: string;
    periodStart: Date;
    periodEnd: Date;
  }) => Promise<ProviderSettlementItem[]>;
  fetchOnChainEscrows?: (input: {
    depositRequestIds: string[];
  }) => Promise<OnChainEscrowSnapshot[]>;
  captureError?: (
    error: unknown,
    context?: Record<string, unknown>,
  ) => Promise<{ logged: true; sentrySent: boolean }>;
}

export type RunDailyReconciliationInput = {
  provider: string;
  periodStart: Date;
  periodEnd: Date;
  providerSettlements?: ProviderSettlementItem[];
  onChainEscrows?: OnChainEscrowSnapshot[];
  /** Allowed absolute difference in micro-units for fiat settlements (defaults to 0n). */
  fiatToleranceMicroUnits?: bigint;
  now?: Date;
};

export type DailyReconciliationResult = {
  runId: string;
  provider: string;
  periodStart: string;
  periodEnd: string;
  status: "MATCHED" | "MISMATCHED";
  expectedCount: number;
  matchedCount: number;
  mismatchCount: number;
  mismatches: ReconciliationMismatch[];
  totals: {
    providerSettlementCount: number;
    dbIntentCount: number;
    dbPayoutCount: number;
    onChainEscrowCount: number;
    providerTotalsByCurrency: Record<string, string>;
    dbTotalsByCurrency: Record<string, string>;
  };
  completedAt: string;
};

const SETTLED_INTENT_STATUSES = new Set(["CONFIRMED", "REFUNDED"]);
const SETTLED_PAYOUT_STATUSES = new Set(["PAID", "RETURNED"]);

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function normalizeProviderStatus(kind: ProviderSettlementKind, rawStatus: string): string {
  const upper = rawStatus.trim().toUpperCase();
  if (kind === "PAYMENT_INTENT") {
    if (upper === "SUCCEEDED" || upper === "COMPLETED" || upper === "PAID") return "CONFIRMED";
    return upper;
  }
  if (upper === "COMPLETED" || upper === "SETTLED") return "PAID";
  return upper;
}

function addCurrencyMicro(map: Map<string, bigint>, currency: string, amount: bigint): void {
  const norm = currency.trim().toUpperCase();
  map.set(norm, (map.get(norm) ?? 0n) + amount);
}

function formatCurrencyMap(map: Map<string, bigint>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of [...map.keys()].sort()) {
    out[key] = fromLedgerMicroUnits(map.get(key)!);
  }
  return out;
}

async function resolveReconDb(deps?: DailyReconciliationDeps): Promise<ReconciliationDb> {
  if (deps?.db) return deps.db;
  const mod = await import("@/server/db");
  return mod.prisma as unknown as ReconciliationDb;
}

function checkEscrowAgainstOnChainAndLedger(
  snapshot: OnChainEscrowSnapshot,
  escrow: ReconEscrowRecord | undefined,
  entries: readonly LedgerEntryRecord[],
): ReconciliationMismatch[] {
  const mismatches: ReconciliationMismatch[] = [];
  const currency = (snapshot.currency ?? "USDC").trim().toUpperCase();

  if (!escrow) {
    mismatches.push({
      category: "ON_CHAIN_ESCROW",
      type: "MISSING_ESCROW_RECORD",
      referenceId: snapshot.depositRequestId,
      depositRequestId: snapshot.depositRequestId,
      currency,
      details: `On-chain escrow for deposit ${snapshot.depositRequestId} has no EscrowRecord in DB.`,
    });
    return mismatches;
  }

  const dbFunded = decimalToMicroUnits(escrow.fundedAmount, "escrow.fundedAmount");
  const dbRelGuest = decimalToMicroUnits(
    escrow.releasedToGuestAmount,
    "escrow.releasedToGuestAmount",
  );
  const dbRelHost = decimalToMicroUnits(escrow.releasedToHostAmount, "escrow.releasedToHostAmount");
  const dbFees = decimalToMicroUnits(escrow.feesWithheldAmount, "escrow.feesWithheldAmount");
  const dbRemaining = dbFunded - dbRelGuest - dbRelHost - dbFees;
  const onChainBal = decimalToMicroUnits(snapshot.onChainBalance, "snapshot.onChainBalance");

  if (onChainBal !== dbRemaining) {
    mismatches.push({
      category: "ON_CHAIN_ESCROW",
      type: "ESCROW_BALANCE_MISMATCH",
      referenceId: snapshot.depositRequestId,
      depositRequestId: snapshot.depositRequestId,
      currency,
      expected: fromLedgerMicroUnits(dbRemaining),
      actual: fromLedgerMicroUnits(onChainBal),
      details: `On-chain balance (${fromLedgerMicroUnits(onChainBal)}) differs from EscrowRecord remaining (${fromLedgerMicroUnits(dbRemaining)}).`,
    });
  }

  if (snapshot.fundedAmount !== undefined) {
    const onChainFunded = decimalToMicroUnits(snapshot.fundedAmount, "snapshot.fundedAmount");
    if (onChainFunded !== dbFunded) {
      mismatches.push({
        category: "ON_CHAIN_ESCROW",
        type: "ESCROW_FUNDED_MISMATCH",
        referenceId: snapshot.depositRequestId,
        depositRequestId: snapshot.depositRequestId,
        currency,
        expected: fromLedgerMicroUnits(dbFunded),
        actual: fromLedgerMicroUnits(onChainFunded),
        details: `On-chain fundedAmount (${fromLedgerMicroUnits(onChainFunded)}) differs from EscrowRecord (${fromLedgerMicroUnits(dbFunded)}).`,
      });
    }
  }

  const releaseFields: Array<[string, LedgerAmountInput | undefined, bigint]> = [
    ["releasedToGuestAmount", snapshot.releasedToGuestAmount, dbRelGuest],
    ["releasedToHostAmount", snapshot.releasedToHostAmount, dbRelHost],
    ["feesWithheldAmount", snapshot.feesWithheldAmount, dbFees],
  ];
  for (const [field, rawVal, dbVal] of releaseFields) {
    if (rawVal === undefined) continue;
    const onChainVal = decimalToMicroUnits(rawVal, `snapshot.${field}`);
    if (onChainVal !== dbVal) {
      mismatches.push({
        category: "ON_CHAIN_ESCROW",
        type: "ESCROW_RELEASE_MISMATCH",
        referenceId: snapshot.depositRequestId,
        depositRequestId: snapshot.depositRequestId,
        currency,
        expected: fromLedgerMicroUnits(dbVal),
        actual: fromLedgerMicroUnits(onChainVal),
        details: `On-chain ${field} (${fromLedgerMicroUnits(onChainVal)}) differs from EscrowRecord (${fromLedgerMicroUnits(dbVal)}).`,
      });
    }
  }

  const scopedEntries = entries.filter((e) => e.currency.trim().toUpperCase() === currency);
  let ledgerFunded = 0n;
  let ledgerGuestDebit = 0n;
  let ledgerGuestCredit = 0n;
  let ledgerHostCredit = 0n;
  let ledgerFeesCredit = 0n;
  let ledgerGuestPayoutDebit = 0n;
  let hasReleaseEntry = false;

  for (const entry of scopedEntries) {
    const debit = decimalToMicroUnits(entry.debit, "ledger.debit");
    const credit = decimalToMicroUnits(entry.credit, "ledger.credit");

    if (
      entry.referenceType === "ESCROW_FUND" &&
      entry.account === LEDGER_ACCOUNTS.USDC_CLEARING &&
      debit > 0n
    ) {
      ledgerFunded += debit;
    }
    if (entry.account === LEDGER_ACCOUNTS.GUEST_REFUNDABLE) {
      ledgerGuestDebit += debit;
      ledgerGuestCredit += credit;
      if (entry.referenceType === "PAYOUT_SETTLE" || entry.payoutId) {
        ledgerGuestPayoutDebit += debit;
      }
    }
    if (entry.referenceType === "ESCROW_RELEASE") {
      hasReleaseEntry = true;
      if (entry.account === LEDGER_ACCOUNTS.HOST_PAYABLE) ledgerHostCredit += credit;
      if (entry.account === LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE) ledgerFeesCredit += credit;
    }
  }

  if (ledgerFunded !== dbFunded) {
    mismatches.push({
      category: "ON_CHAIN_ESCROW",
      type: "LEDGER_ESCROW_MISMATCH",
      referenceId: snapshot.depositRequestId,
      depositRequestId: snapshot.depositRequestId,
      currency,
      expected: fromLedgerMicroUnits(dbFunded),
      actual: fromLedgerMicroUnits(ledgerFunded),
      details: `Ledger funded USDC (${fromLedgerMicroUnits(ledgerFunded)}) differs from EscrowRecord.fundedAmount (${fromLedgerMicroUnits(dbFunded)}).`,
    });
  }

  if (hasReleaseEntry) {
    const ledgerGuestRemaining = computeAccountBalanceMicroUnits(
      LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
      ledgerGuestDebit,
      ledgerGuestCredit,
    );
    const ledgerRelGuest = ledgerGuestRemaining + ledgerGuestPayoutDebit;
    if (ledgerRelGuest !== dbRelGuest || ledgerHostCredit !== dbRelHost || ledgerFeesCredit !== dbFees) {
      mismatches.push({
        category: "ON_CHAIN_ESCROW",
        type: "LEDGER_ESCROW_MISMATCH",
        referenceId: snapshot.depositRequestId,
        depositRequestId: snapshot.depositRequestId,
        currency,
        expected: `guest=${fromLedgerMicroUnits(dbRelGuest)},host=${fromLedgerMicroUnits(dbRelHost)},fees=${fromLedgerMicroUnits(dbFees)}`,
        actual: `guest=${fromLedgerMicroUnits(ledgerRelGuest)},host=${fromLedgerMicroUnits(ledgerHostCredit)},fees=${fromLedgerMicroUnits(ledgerFeesCredit)}`,
        details: `Ledger release/split balances diverge from EscrowRecord for deposit ${snapshot.depositRequestId}.`,
      });
    }
  } else {
    const ledgerRemaining = computeAccountBalanceMicroUnits(
      LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
      ledgerGuestDebit,
      ledgerGuestCredit,
    );
    if (ledgerRemaining !== onChainBal) {
      mismatches.push({
        category: "ON_CHAIN_ESCROW",
        type: "LEDGER_ESCROW_MISMATCH",
        referenceId: snapshot.depositRequestId,
        depositRequestId: snapshot.depositRequestId,
        currency,
        expected: fromLedgerMicroUnits(onChainBal),
        actual: fromLedgerMicroUnits(ledgerRemaining),
        details: `Ledger pre-release custody (${fromLedgerMicroUnits(ledgerRemaining)}) differs from on-chain escrow balance (${fromLedgerMicroUnits(onChainBal)}).`,
      });
    }
  }

  return mismatches;
}

/**
 * Reconciles fiat provider settlement items against `PaymentIntent`/`Payout` rows and
 * on-chain escrow snapshots against `EscrowRecord`/`LedgerEntry` rows, persisting a `ReconciliationRun`.
 */
export async function runDailyReconciliation(
  input: RunDailyReconciliationInput,
  deps?: DailyReconciliationDeps,
): Promise<DailyReconciliationResult> {
  const provider = input.provider?.trim();
  if (!provider) {
    throw new LedgerServiceError("provider is required for reconciliation.", 400);
  }
  if (!(input.periodStart instanceof Date) || Number.isNaN(input.periodStart.getTime())) {
    throw new LedgerServiceError("periodStart must be a valid Date.", 400);
  }
  if (!(input.periodEnd instanceof Date) || Number.isNaN(input.periodEnd.getTime())) {
    throw new LedgerServiceError("periodEnd must be a valid Date.", 400);
  }
  if (input.periodStart.getTime() > input.periodEnd.getTime()) {
    throw new LedgerServiceError("periodStart must be less than or equal to periodEnd.", 400);
  }

  const fiatTolerance = input.fiatToleranceMicroUnits ?? 0n;
  if (fiatTolerance < 0n) {
    throw new LedgerServiceError("fiatToleranceMicroUnits cannot be negative.", 400);
  }

  const db = await resolveReconDb(deps);
  const run = await db.reconciliationRun.create({
    data: {
      provider,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      status: "RUNNING",
      expectedCount: 0,
      matchedCount: 0,
      mismatchCount: 0,
      totalsJson: {},
    },
  });

  try {
    const providerSettlements =
      input.providerSettlements ??
      (deps?.fetchProviderSettlements
        ? await deps.fetchProviderSettlements({
            provider,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          })
        : []);

    const dbIntents = await db.paymentIntent.findMany({
      where: {
        provider,
        OR: [
          { confirmedAt: { gte: input.periodStart, lte: input.periodEnd } },
          { createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        ],
      },
    });
    const dbPayouts = await db.payout.findMany({
      where: {
        provider,
        OR: [
          { paidAt: { gte: input.periodStart, lte: input.periodEnd } },
          { createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        ],
      },
    });

    const depositIdsFromDb = new Set<string>([
      ...dbIntents.map((i) => i.depositRequestId),
      ...dbPayouts.map((p) => p.depositRequestId),
    ]);
    const onChainEscrows =
      input.onChainEscrows ??
      (deps?.fetchOnChainEscrows
        ? await deps.fetchOnChainEscrows({ depositRequestIds: [...depositIdsFromDb] })
        : []);

    const allEscrowDepositIds = new Set<string>([
      ...depositIdsFromDb,
      ...onChainEscrows.map((e) => e.depositRequestId),
    ]);

    const escrowRecords =
      allEscrowDepositIds.size > 0
        ? await db.escrowRecord.findMany({
            where: { depositRequestId: { in: [...allEscrowDepositIds] } },
          })
        : [];
    const ledgerEntries =
      allEscrowDepositIds.size > 0
        ? await db.ledgerEntry.findMany({
            where: { depositRequestId: { in: [...allEscrowDepositIds] } },
          })
        : [];

    const intentByProviderRef = new Map<string, ReconPaymentIntentRecord>();
    const intentById = new Map<string, ReconPaymentIntentRecord>();
    for (const intent of dbIntents) {
      intentById.set(intent.id, intent);
      if (intent.providerIntentId) intentByProviderRef.set(intent.providerIntentId, intent);
    }

    const payoutByProviderRef = new Map<string, ReconPayoutRecord>();
    const payoutById = new Map<string, ReconPayoutRecord>();
    for (const payout of dbPayouts) {
      payoutById.set(payout.id, payout);
      if (payout.providerPayoutId) payoutByProviderRef.set(payout.providerPayoutId, payout);
    }

    const mismatches: ReconciliationMismatch[] = [];
    const seenIntentIds = new Set<string>();
    const seenPayoutIds = new Set<string>();
    const providerTotals = new Map<string, bigint>();
    const dbTotals = new Map<string, bigint>();

    let expectedCount = 0;
    let matchedCount = 0;

    for (const item of providerSettlements) {
      expectedCount += 1;
      const itemCurrency = item.currency.trim().toUpperCase();
      const itemAmountMicro = decimalToMicroUnits(item.amount, "providerSettlement.amount");
      addCurrencyMicro(providerTotals, itemCurrency, itemAmountMicro);
      const normProviderStatus = normalizeProviderStatus(item.kind, item.status);

      if (item.kind === "PAYMENT_INTENT") {
        const dbIntent =
          intentByProviderRef.get(item.providerRefId) ??
          (item.internalId ? intentById.get(item.internalId) : undefined);

        if (!dbIntent) {
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "MISSING_IN_DB",
            kind: "PAYMENT_INTENT",
            referenceId: item.providerRefId,
            currency: itemCurrency,
            expected: fromLedgerMicroUnits(itemAmountMicro),
            details: `Provider PaymentIntent ${item.providerRefId} not found in DB.`,
          });
          continue;
        }

        seenIntentIds.add(dbIntent.id);
        let hasItemMismatch = false;
        const dbCurrency = dbIntent.fiatCurrency.trim().toUpperCase();
        const dbAmountMicro = decimalToMicroUnits(dbIntent.fiatAmount, "dbIntent.fiatAmount");

        if (dbIntent.status.trim().toUpperCase() !== normProviderStatus) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "STATUS_MISMATCH",
            kind: "PAYMENT_INTENT",
            referenceId: item.providerRefId,
            depositRequestId: dbIntent.depositRequestId,
            currency: itemCurrency,
            expected: normProviderStatus,
            actual: dbIntent.status,
            details: `PaymentIntent ${dbIntent.id} status mismatch: provider=${normProviderStatus}, db=${dbIntent.status}.`,
          });
        }
        if (dbCurrency !== itemCurrency) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "CURRENCY_MISMATCH",
            kind: "PAYMENT_INTENT",
            referenceId: item.providerRefId,
            depositRequestId: dbIntent.depositRequestId,
            expected: itemCurrency,
            actual: dbCurrency,
            details: `PaymentIntent ${dbIntent.id} currency mismatch: provider=${itemCurrency}, db=${dbCurrency}.`,
          });
        } else if (absBigInt(itemAmountMicro - dbAmountMicro) > fiatTolerance) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "AMOUNT_MISMATCH",
            kind: "PAYMENT_INTENT",
            referenceId: item.providerRefId,
            depositRequestId: dbIntent.depositRequestId,
            currency: itemCurrency,
            expected: fromLedgerMicroUnits(itemAmountMicro),
            actual: fromLedgerMicroUnits(dbAmountMicro),
            details: `PaymentIntent ${dbIntent.id} amount mismatch: provider=${fromLedgerMicroUnits(itemAmountMicro)}, db=${fromLedgerMicroUnits(dbAmountMicro)}.`,
          });
        }

        if (!hasItemMismatch) matchedCount += 1;
      } else {
        const dbPayout =
          payoutByProviderRef.get(item.providerRefId) ??
          (item.internalId ? payoutById.get(item.internalId) : undefined);

        if (!dbPayout) {
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "MISSING_IN_DB",
            kind: "PAYOUT",
            referenceId: item.providerRefId,
            currency: itemCurrency,
            expected: fromLedgerMicroUnits(itemAmountMicro),
            details: `Provider Payout ${item.providerRefId} not found in DB.`,
          });
          continue;
        }

        seenPayoutIds.add(dbPayout.id);
        let hasItemMismatch = false;
        const dbCurrency = dbPayout.currency.trim().toUpperCase();
        const dbAmountMicro = decimalToMicroUnits(dbPayout.amount, "dbPayout.amount");

        if (dbPayout.status.trim().toUpperCase() !== normProviderStatus) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "STATUS_MISMATCH",
            kind: "PAYOUT",
            referenceId: item.providerRefId,
            depositRequestId: dbPayout.depositRequestId,
            currency: itemCurrency,
            expected: normProviderStatus,
            actual: dbPayout.status,
            details: `Payout ${dbPayout.id} status mismatch: provider=${normProviderStatus}, db=${dbPayout.status}.`,
          });
        }
        if (dbCurrency !== itemCurrency) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "CURRENCY_MISMATCH",
            kind: "PAYOUT",
            referenceId: item.providerRefId,
            depositRequestId: dbPayout.depositRequestId,
            expected: itemCurrency,
            actual: dbCurrency,
            details: `Payout ${dbPayout.id} currency mismatch: provider=${itemCurrency}, db=${dbCurrency}.`,
          });
        } else if (absBigInt(itemAmountMicro - dbAmountMicro) > fiatTolerance) {
          hasItemMismatch = true;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "AMOUNT_MISMATCH",
            kind: "PAYOUT",
            referenceId: item.providerRefId,
            depositRequestId: dbPayout.depositRequestId,
            currency: itemCurrency,
            expected: fromLedgerMicroUnits(itemAmountMicro),
            actual: fromLedgerMicroUnits(dbAmountMicro),
            details: `Payout ${dbPayout.id} amount mismatch: provider=${fromLedgerMicroUnits(itemAmountMicro)}, db=${fromLedgerMicroUnits(dbAmountMicro)}.`,
          });
        }

        if (!hasItemMismatch) matchedCount += 1;
      }
    }

    for (const dbIntent of dbIntents) {
      if (SETTLED_INTENT_STATUSES.has(dbIntent.status.trim().toUpperCase())) {
        addCurrencyMicro(
          dbTotals,
          dbIntent.fiatCurrency,
          decimalToMicroUnits(dbIntent.fiatAmount, "dbIntent.fiatAmount"),
        );
        if (!seenIntentIds.has(dbIntent.id)) {
          expectedCount += 1;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "MISSING_IN_PROVIDER",
            kind: "PAYMENT_INTENT",
            referenceId: dbIntent.providerIntentId ?? dbIntent.id,
            depositRequestId: dbIntent.depositRequestId,
            currency: dbIntent.fiatCurrency.trim().toUpperCase(),
            actual: fromLedgerMicroUnits(decimalToMicroUnits(dbIntent.fiatAmount)),
            details: `Settled DB PaymentIntent ${dbIntent.id} (${dbIntent.status}) missing from provider settlement report.`,
          });
        }
      }
    }

    for (const dbPayout of dbPayouts) {
      if (SETTLED_PAYOUT_STATUSES.has(dbPayout.status.trim().toUpperCase())) {
        addCurrencyMicro(
          dbTotals,
          dbPayout.currency,
          decimalToMicroUnits(dbPayout.amount, "dbPayout.amount"),
        );
        if (!seenPayoutIds.has(dbPayout.id)) {
          expectedCount += 1;
          mismatches.push({
            category: "PROVIDER_SETTLEMENT",
            type: "MISSING_IN_PROVIDER",
            kind: "PAYOUT",
            referenceId: dbPayout.providerPayoutId ?? dbPayout.id,
            depositRequestId: dbPayout.depositRequestId,
            currency: dbPayout.currency.trim().toUpperCase(),
            actual: fromLedgerMicroUnits(decimalToMicroUnits(dbPayout.amount)),
            details: `Settled DB Payout ${dbPayout.id} (${dbPayout.status}) missing from provider settlement report.`,
          });
        }
      }
    }

    const escrowByDeposit = new Map<string, ReconEscrowRecord>();
    for (const esc of escrowRecords) {
      escrowByDeposit.set(esc.depositRequestId, esc);
    }
    const entriesByDeposit = new Map<string, LedgerEntryRecord[]>();
    for (const entry of ledgerEntries) {
      if (!entry.depositRequestId) continue;
      const list = entriesByDeposit.get(entry.depositRequestId) ?? [];
      list.push(entry);
      entriesByDeposit.set(entry.depositRequestId, list);
    }

    for (const snapshot of onChainEscrows) {
      expectedCount += 1;
      const escrowMismatches = checkEscrowAgainstOnChainAndLedger(
        snapshot,
        escrowByDeposit.get(snapshot.depositRequestId),
        entriesByDeposit.get(snapshot.depositRequestId) ?? [],
      );
      if (escrowMismatches.length === 0) {
        matchedCount += 1;
      } else {
        mismatches.push(...escrowMismatches);
      }
    }

    const mismatchCount = mismatches.length;
    const status = mismatchCount === 0 ? "MATCHED" : "MISMATCHED";
    const completedAt = input.now ?? new Date();
    const totals = {
      providerSettlementCount: providerSettlements.length,
      dbIntentCount: dbIntents.length,
      dbPayoutCount: dbPayouts.length,
      onChainEscrowCount: onChainEscrows.length,
      providerTotalsByCurrency: formatCurrencyMap(providerTotals),
      dbTotalsByCurrency: formatCurrencyMap(dbTotals),
    };

    await db.reconciliationRun.update({
      where: { id: run.id },
      data: {
        status,
        expectedCount,
        matchedCount,
        mismatchCount,
        totalsJson: totals,
        mismatchesJson: mismatches,
        completedAt,
      },
    });

    if (mismatchCount > 0) {
      const reportError = deps?.captureError ?? captureServerError;
      await reportError(
        new Error(
          `Daily reconciliation mismatch for provider ${provider}: ${mismatchCount} discrepancies detected.`,
        ),
        {
          event: "reconciliation_mismatch",
          reconciliationRunId: run.id,
          provider,
          periodStart: input.periodStart.toISOString(),
          periodEnd: input.periodEnd.toISOString(),
          expectedCount,
          matchedCount,
          mismatchCount,
          mismatchTypes: [...new Set(mismatches.map((m) => m.type))],
        },
      );
    }

    return {
      runId: run.id,
      provider,
      periodStart: input.periodStart.toISOString(),
      periodEnd: input.periodEnd.toISOString(),
      status,
      expectedCount,
      matchedCount,
      mismatchCount,
      mismatches,
      totals,
      completedAt: completedAt.toISOString(),
    };
  } catch (error) {
    await db.reconciliationRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        mismatchesJson: [
          {
            type: "RUN_ERROR",
            message: error instanceof Error ? error.message : String(error),
          },
        ],
        completedAt: input.now ?? new Date(),
      },
    });
    throw error;
  }
}
