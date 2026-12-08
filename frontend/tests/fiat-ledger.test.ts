import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { LedgerBalanceError, toLedgerMicroUnits } from "../lib/fiat-domain.ts";
import {
  LEDGER_ACCOUNTS,
  LEDGER_ACCOUNT_CODES,
  isLedgerAccount,
} from "../server/ledger/accounts.ts";
import {
  runDailyReconciliation,
  type ReconciliationDb,
} from "../server/ledger/reconciliation.ts";
import {
  getDepositLedgerReport,
  getPeriodLedgerReport,
} from "../server/ledger/reports.ts";
import {
  LedgerAccountError,
  LedgerConflictError,
  LedgerNotFoundError,
  postBalancedEntry,
  recordEscrowFundedEntries,
  recordEscrowReleasedOrSplitEntries,
  recordFiatIntentConfirmedEntries,
  recordPayoutSettledEntries,
  reverseTransaction,
  type LedgerEntryRecord,
  type LedgerServiceDeps,
} from "../server/ledger/service.ts";

function createInMemoryLedgerHarness() {
  const ledgerEntries: LedgerEntryRecord[] = [];
  const paymentIntents: Array<Record<string, unknown>> = [];
  const payouts: Array<Record<string, unknown>> = [];
  const escrowRecords: Array<Record<string, unknown>> = [];
  const reconciliationRuns: Array<Record<string, unknown>> = [];
  const capturedErrors: Array<{ error: unknown; context?: Record<string, unknown> }> = [];
  let seq = 0;

  function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (key === "OR" && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesWhere(row, sub as Record<string, unknown>))) {
          return false;
        }
        continue;
      }
      const val = row[key];
      if (cond !== null && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
        const range = cond as Record<string, unknown>;
        if (Array.isArray(range.in) && !range.in.includes(val)) return false;
        if (range.gte instanceof Date && new Date(String(val)).getTime() < range.gte.getTime()) return false;
        if (range.lte instanceof Date && new Date(String(val)).getTime() > range.lte.getTime()) return false;
        continue;
      }
      if (val !== cond) return false;
    }
    return true;
  }

  const db = {
    ledgerEntry: {
      async findMany(args?: {
        where?: Record<string, unknown>;
        orderBy?: Record<string, "asc" | "desc">;
      }) {
        const filtered = ledgerEntries.filter((row) =>
          matchesWhere(row as unknown as Record<string, unknown>, args?.where),
        );
        if (args?.orderBy?.createdAt === "desc") {
          return [...filtered].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          );
        }
        return [...filtered].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        );
      },
      async createMany(args: { data: Array<Record<string, unknown>> }) {
        for (const item of args.data) {
          seq += 1;
          const now = item.createdAt instanceof Date ? item.createdAt : new Date(Date.now() + seq);
          ledgerEntries.push({
            id: `le_${seq}_${randomUUID().slice(0, 6)}`,
            transactionId: String(item.transactionId),
            account: String(item.account),
            debit: String(item.debit),
            credit: String(item.credit),
            currency: String(item.currency),
            depositRequestId: (item.depositRequestId as string | null | undefined) ?? null,
            paymentIntentId: (item.paymentIntentId as string | null | undefined) ?? null,
            payoutId: (item.payoutId as string | null | undefined) ?? null,
            referenceType: (item.referenceType as string | null | undefined) ?? null,
            referenceId: (item.referenceId as string | null | undefined) ?? null,
            description: (item.description as string | null | undefined) ?? null,
            createdAt: now,
          });
        }
        return { count: args.data.length };
      },
      update() {
        throw new Error("FORBIDDEN: LedgerEntry is append-only; update must never be called");
      },
      updateMany() {
        throw new Error("FORBIDDEN: LedgerEntry is append-only; updateMany must never be called");
      },
      delete() {
        throw new Error("FORBIDDEN: LedgerEntry is append-only; delete must never be called");
      },
      deleteMany() {
        throw new Error("FORBIDDEN: LedgerEntry is append-only; deleteMany must never be called");
      },
    },
    payout: {
      async findMany(args?: { where?: Record<string, unknown> }) {
        return payouts.filter((row) => matchesWhere(row, args?.where));
      },
    },
    paymentIntent: {
      async findMany(args?: { where?: Record<string, unknown> }) {
        return paymentIntents.filter((row) => matchesWhere(row, args?.where));
      },
    },
    escrowRecord: {
      async findMany(args?: { where?: Record<string, unknown> }) {
        return escrowRecords.filter((row) => matchesWhere(row, args?.where));
      },
    },
    reconciliationRun: {
      async create(args: { data: Record<string, unknown> }) {
        const created = {
          id: `recon_${randomUUID().slice(0, 8)}`,
          status: "RUNNING",
          expectedCount: 0,
          matchedCount: 0,
          mismatchCount: 0,
          mismatchesJson: null,
          completedAt: null,
          createdAt: new Date(),
          ...args.data,
        };
        reconciliationRuns.push(created);
        return created;
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const idx = reconciliationRuns.findIndex((run) => run.id === args.where.id);
        if (idx === -1) throw new Error(`ReconciliationRun ${args.where.id} not found`);
        reconciliationRuns[idx] = { ...reconciliationRuns[idx], ...args.data };
        return reconciliationRuns[idx];
      },
    },
    async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(db);
    },
  };

  const serviceDeps: LedgerServiceDeps = {
    db: db as unknown as LedgerServiceDeps["db"],
  };

  const reconDeps = {
    db: db as unknown as ReconciliationDb,
    captureError: async (error: unknown, context?: Record<string, unknown>) => {
      capturedErrors.push({ error, context });
      return { logged: true as const, sentrySent: false };
    },
  };

  return {
    db,
    serviceDeps,
    reconDeps,
    ledgerEntries,
    paymentIntents,
    payouts,
    escrowRecords,
    reconciliationRuns,
    capturedErrors,
  };
}

test("canonical ledger accounts metadata and validator", () => {
  const expected = [
    "GUEST_REFUNDABLE",
    "HOST_PAYABLE",
    "PLATFORM_FEE_REVENUE",
    "NETWORK_FEE_EXPENSE",
    "PROVIDER_FEE_EXPENSE",
    "USDC_CLEARING",
    "FIAT_CLEARING",
  ];
  for (const code of expected) {
    assert.equal(LEDGER_ACCOUNTS[code as keyof typeof LEDGER_ACCOUNTS], code);
    assert.equal(isLedgerAccount(code), true);
  }
  assert.equal(LEDGER_ACCOUNT_CODES.length, 7);
  assert.equal(isLedgerAccount("UNKNOWN_ACCOUNT"), false);
  assert.equal(isLedgerAccount(""), false);
});

test("postBalancedEntry accepts balanced micro-unit entries and rejects invalid inputs", async () => {
  const { serviceDeps, ledgerEntries } = createInMemoryLedgerHarness();

  const res = await postBalancedEntry(
    {
      transactionId: "tx_balanced_1",
      depositRequestId: "dep_1",
      referenceType: "TEST",
      referenceId: "ref_1",
      lines: [
        { account: LEDGER_ACCOUNTS.FIAT_CLEARING, debit: "100.123456", credit: "0", currency: "usd" },
        { account: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE, debit: "0.876544", credit: 0, currency: "USD" },
        { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: "0", credit: "101", currency: "USD" },
      ],
    },
    serviceDeps,
  );

  assert.equal(res.idempotentReplay, false);
  assert.equal(res.entries.length, 3);
  assert.equal(ledgerEntries.length, 3);
  assert.equal(res.entries[0]?.currency, "USD");
  assert.equal(res.entries[0]?.debit, "100.123456");

  // Unbalanced
  await assert.rejects(
    () =>
      postBalancedEntry(
        {
          transactionId: "tx_unbalanced",
          lines: [
            { account: LEDGER_ACCOUNTS.FIAT_CLEARING, debit: "10.000001", credit: 0, currency: "USD" },
            { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "10.000000", currency: "USD" },
          ],
        },
        serviceDeps,
      ),
    LedgerBalanceError,
  );

  // Negative amount
  await assert.rejects(
    () =>
      postBalancedEntry(
        {
          transactionId: "tx_negative",
          lines: [
            { account: LEDGER_ACCOUNTS.FIAT_CLEARING, debit: "-10", credit: 0, currency: "USD" },
            { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "-10", currency: "USD" },
          ],
        },
        serviceDeps,
      ),
    LedgerBalanceError,
  );

  // Unknown account
  await assert.rejects(
    () =>
      postBalancedEntry(
        {
          transactionId: "tx_unknown_acct",
          lines: [
            { account: "FAKE_CASH", debit: "10", credit: 0, currency: "USD" },
            { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "10", currency: "USD" },
          ],
        },
        serviceDeps,
      ),
    LedgerAccountError,
  );

  assert.equal(ledgerEntries.length, 3);
});

test("postBalancedEntry is idempotent on matching transactionId and throws conflict on mismatch", async () => {
  const { serviceDeps, ledgerEntries } = createInMemoryLedgerHarness();

  const payload = {
    transactionId: "tx_idem_1",
    depositRequestId: "dep_1",
    lines: [
      { account: LEDGER_ACCOUNTS.USDC_CLEARING, debit: "250.00", credit: 0, currency: "USDC" },
      { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "250.00", currency: "USDC" },
    ],
  };

  const first = await postBalancedEntry(payload, serviceDeps);
  assert.equal(first.idempotentReplay, false);

  const replay = await postBalancedEntry(payload, serviceDeps);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.entries.length, 2);
  assert.equal(ledgerEntries.length, 2);

  await assert.rejects(
    () =>
      postBalancedEntry(
        {
          transactionId: "tx_idem_1",
          depositRequestId: "dep_1",
          lines: [
            { account: LEDGER_ACCOUNTS.USDC_CLEARING, debit: "251.00", credit: 0, currency: "USDC" },
            { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "251.00", currency: "USDC" },
          ],
        },
        serviceDeps,
      ),
    LedgerConflictError,
  );
});

test("reverseTransaction creates mirrored append-only entries without mutating originals", async () => {
  const { serviceDeps, ledgerEntries } = createInMemoryLedgerHarness();

  await postBalancedEntry(
    {
      transactionId: "tx_orig_1",
      depositRequestId: "dep_rev",
      paymentIntentId: "pi_1",
      referenceType: "FIAT_CONFIRM",
      referenceId: "pi_1",
      lines: [
        { account: LEDGER_ACCOUNTS.FIAT_CLEARING, debit: "97.10", credit: 0, currency: "USD" },
        { account: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE, debit: "2.90", credit: 0, currency: "USD" },
        { account: LEDGER_ACCOUNTS.GUEST_REFUNDABLE, debit: 0, credit: "100.00", currency: "USD" },
      ],
    },
    serviceDeps,
  );

  const reversal = await reverseTransaction(
    {
      originalTransactionId: "tx_orig_1",
      reversalTransactionId: "tx_rev_1",
      description: "Chargeback/refund reversal",
    },
    serviceDeps,
  );

  assert.equal(reversal.idempotentReplay, false);
  assert.equal(reversal.entries.length, 3);
  assert.equal(ledgerEntries.length, 6);

  for (const row of reversal.entries) {
    assert.equal(row.referenceType, "REVERSAL");
    assert.equal(row.referenceId, "tx_orig_1");
    assert.equal(row.depositRequestId, "dep_rev");
    assert.equal(row.paymentIntentId, "pi_1");
  }

  // Idempotent replay of same reversal
  const replay = await reverseTransaction(
    { originalTransactionId: "tx_orig_1", reversalTransactionId: "tx_rev_1" },
    serviceDeps,
  );
  assert.equal(replay.idempotentReplay, true);
  assert.equal(ledgerEntries.length, 6);

  // Report nets to zero across all accounts after reversal
  const report = await getDepositLedgerReport("dep_rev", serviceDeps);
  assert.equal(report.isBalanced, true);
  assert.equal(report.summaryByCurrency.USD?.remainingGuestRefundable, "0.000000");
  assert.equal(report.summaryByCurrency.USD?.providerFees, "0.000000");
  assert.equal(report.summaryByCurrency.USD?.fiatClearingBalance, "0.000000");

  await assert.rejects(
    () => reverseTransaction({ originalTransactionId: "missing_tx" }, serviceDeps),
    LedgerNotFoundError,
  );
});

test("full lifecycle posting helpers balance across currencies and clear custody liabilities", async () => {
  const { serviceDeps } = createInMemoryLedgerHarness();

  // 1. Guest pays 250 USD via Card (provider fee 7.55 USD absorbed by host)
  await recordFiatIntentConfirmedEntries(
    {
      depositRequestId: "dep_life_1",
      paymentIntentId: "pi_life_1",
      fiatCurrency: "USD",
      grossFiatAmount: "250.00",
      providerFeeAmount: "7.55",
      refundableFiatAmount: "250.00",
    },
    serviceDeps,
  );

  // 2. Escrow funded with 250.00 USDC
  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_life_1",
      paymentIntentId: "pi_life_1",
      escrowRecordId: "esc_life_1",
      fiatCurrency: "USD",
      fiatClearedAmount: "250.00",
      usdcFundedAmount: "250.00",
    },
    serviceDeps,
  );

  // 3. Dispute split: 196.75 guest, 50.00 host, 2.50 platform fee, 0.75 network fee (250.00 total)
  await recordEscrowReleasedOrSplitEntries(
    {
      depositRequestId: "dep_life_1",
      referenceId: "res_1",
      currency: "USDC",
      fundedUsdcAmount: "250.00",
      guestRefundAmount: "196.75",
      hostPayableAmount: "50.00",
      platformFeeAmount: "2.50",
      networkFeeAmount: "0.75",
    },
    serviceDeps,
  );

  const prePayoutReport = await getDepositLedgerReport("dep_life_1", serviceDeps);
  assert.equal(prePayoutReport.isBalanced, true);
  assert.equal(prePayoutReport.summaryByCurrency.USD?.remainingGuestRefundable, "0.000000");
  assert.equal(prePayoutReport.summaryByCurrency.USDC?.remainingGuestRefundable, "196.750000");
  assert.equal(prePayoutReport.summaryByCurrency.USDC?.remainingHostPayable, "50.000000");
  assert.equal(prePayoutReport.summaryByCurrency.USDC?.platformFeeRevenue, "3.250000");
  assert.equal(prePayoutReport.summaryByCurrency.USDC?.networkFeeExpense, "0.750000");

  // 4a. Payout to guest (196.75 USD / USDC)
  await recordPayoutSettledEntries(
    {
      depositRequestId: "dep_life_1",
      payoutId: "po_guest_1",
      beneficiaryRole: "GUEST",
      usdcAmount: "196.75",
      payoutCurrency: "USD",
      payoutAmount: "196.75",
    },
    serviceDeps,
  );

  // 4b. Payout to host (50.00 USD / USDC)
  await recordPayoutSettledEntries(
    {
      depositRequestId: "dep_life_1",
      payoutId: "po_host_1",
      beneficiaryRole: "HOST",
      usdcAmount: "50.00",
      payoutCurrency: "USD",
      payoutAmount: "50.00",
    },
    serviceDeps,
  );

  const finalReport = await getDepositLedgerReport("dep_life_1", serviceDeps);
  assert.equal(finalReport.isBalanced, true);
  assert.equal(finalReport.summaryByCurrency.USDC?.remainingGuestRefundable, "0.000000");
  assert.equal(finalReport.summaryByCurrency.USDC?.remainingHostPayable, "0.000000");
  assert.equal(finalReport.summaryByCurrency.USDC?.paidOutToGuest, "196.750000");
  assert.equal(finalReport.summaryByCurrency.USDC?.paidOutToHost, "50.000000");
  assert.equal(finalReport.summaryByCurrency.USDC?.usdcClearingBalance, "2.500000");
});

test("getPeriodLedgerReport aggregates revenues, expenses, custody balances, and pending payouts", async () => {
  const { serviceDeps, payouts } = createInMemoryLedgerHarness();
  const t1 = new Date("2026-12-08T10:00:00.000Z");
  const tOut = new Date("2026-12-09T10:00:00.000Z");

  await recordFiatIntentConfirmedEntries(
    {
      depositRequestId: "dep_p1",
      paymentIntentId: "pi_p1",
      fiatCurrency: "USD",
      grossFiatAmount: "100.00",
      providerFeeAmount: "3.20",
      refundableFiatAmount: "100.00",
      createdAt: t1,
    },
    serviceDeps,
  );
  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_p1",
      paymentIntentId: "pi_p1",
      fiatCurrency: "USD",
      fiatClearedAmount: "100.00",
      usdcFundedAmount: "100.00",
      createdAt: t1,
    },
    serviceDeps,
  );
  await recordEscrowReleasedOrSplitEntries(
    {
      depositRequestId: "dep_p1",
      currency: "USDC",
      fundedUsdcAmount: "100.00",
      guestRefundAmount: "60.00",
      hostPayableAmount: "38.70",
      platformFeeAmount: "1.00",
      networkFeeAmount: "0.30",
      createdAt: t1,
    },
    serviceDeps,
  );

  // Out-of-window entry should not be included
  await recordFiatIntentConfirmedEntries(
    {
      depositRequestId: "dep_p2",
      paymentIntentId: "pi_p2",
      fiatCurrency: "USD",
      grossFiatAmount: "500.00",
      providerFeeAmount: "10.00",
      refundableFiatAmount: "500.00",
      createdAt: tOut,
    },
    serviceDeps,
  );

  payouts.push(
    {
      id: "po_pending_1",
      depositRequestId: "dep_p1",
      amount: "38.700000",
      currency: "USD",
      status: "PROCESSING",
      createdAt: t1,
    },
    {
      id: "po_paid_ignored",
      depositRequestId: "dep_p1",
      amount: "60.000000",
      currency: "USD",
      status: "PAID",
      createdAt: t1,
    },
  );

  const period = await getPeriodLedgerReport(
    {
      from: new Date("2026-12-08T00:00:00.000Z"),
      to: new Date("2026-12-08T23:59:59.999Z"),
    },
    serviceDeps,
  );

  assert.equal(period.isBalanced, true);
  assert.equal(period.byCurrency.USD?.providerFeeExpense, "3.200000");
  assert.equal(period.byCurrency.USD?.pendingPayoutTotal, "38.700000");
  assert.equal(period.byCurrency.USDC?.platformFeeRevenue, "1.300000");
  assert.equal(period.byCurrency.USDC?.networkFeeExpense, "0.300000");
  assert.equal(period.byCurrency.USDC?.guestRefundableBalance, "60.000000");
  assert.equal(period.byCurrency.USDC?.hostPayableBalance, "38.700000");
});

test("runDailyReconciliation reports MATCHED when provider, on-chain escrow, and DB agree", async () => {
  const { serviceDeps, reconDeps, paymentIntents, payouts, escrowRecords, reconciliationRuns, capturedErrors } =
    createInMemoryLedgerHarness();
  const ts = new Date("2026-12-08T12:00:00.000Z");

  paymentIntents.push({
    id: "pi_r1",
    depositRequestId: "dep_r1",
    provider: "testnet-mock-rail",
    providerIntentId: "prov_pi_1",
    fiatCurrency: "USD",
    fiatAmount: "200.000000",
    usdcAmount: "200.000000",
    status: "CONFIRMED",
    confirmedAt: ts,
    createdAt: ts,
  });

  payouts.push({
    id: "po_r1",
    depositRequestId: "dep_r1",
    provider: "testnet-mock-rail",
    providerPayoutId: "prov_po_1",
    currency: "USD",
    amount: "197.400000",
    status: "PAID",
    paidAt: ts,
    createdAt: ts,
  });

  escrowRecords.push({
    id: "esc_r1",
    depositRequestId: "dep_r1",
    contractId: "CESCROW_R1",
    expectedAmount: "200.000000",
    fundedAmount: "200.000000",
    releasedToGuestAmount: "197.400000",
    releasedToHostAmount: "0.000000",
    feesWithheldAmount: "2.600000",
  });

  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_r1",
      paymentIntentId: "pi_r1",
      usdcFundedAmount: "200.00",
      createdAt: ts,
    },
    serviceDeps,
  );
  await recordEscrowReleasedOrSplitEntries(
    {
      depositRequestId: "dep_r1",
      currency: "USDC",
      fundedUsdcAmount: "200.00",
      guestRefundAmount: "197.40",
      hostPayableAmount: "0",
      platformFeeAmount: "2.00",
      networkFeeAmount: "0.60",
      createdAt: ts,
    },
    serviceDeps,
  );

  const result = await runDailyReconciliation(
    {
      provider: "testnet-mock-rail",
      periodStart: new Date("2026-12-08T00:00:00.000Z"),
      periodEnd: new Date("2026-12-08T23:59:59.999Z"),
      providerSettlements: [
        {
          kind: "PAYMENT_INTENT",
          providerRefId: "prov_pi_1",
          status: "CONFIRMED",
          amount: "200.00",
          currency: "USD",
          settledAt: ts,
        },
        {
          kind: "PAYOUT",
          providerRefId: "prov_po_1",
          status: "PAID",
          amount: "197.40",
          currency: "USD",
          settledAt: ts,
        },
      ],
      onChainEscrows: [
        {
          depositRequestId: "dep_r1",
          contractId: "CESCROW_R1",
          currency: "USDC",
          onChainBalance: "0.000000",
          fundedAmount: "200.000000",
          releasedToGuestAmount: "197.400000",
          releasedToHostAmount: "0.000000",
          feesWithheldAmount: "2.600000",
        },
      ],
    },
    reconDeps,
  );

  assert.equal(result.status, "MATCHED");
  assert.equal(result.expectedCount, 3);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.mismatches.length, 0);
  assert.equal(reconciliationRuns.length, 1);
  assert.equal(reconciliationRuns[0]?.status, "MATCHED");
  assert.ok(reconciliationRuns[0]?.completedAt instanceof Date);
  assert.equal(capturedErrors.length, 0);
});

test("runDailyReconciliation reports MISMATCHED and logs structured warning on discrepancies", async () => {
  const { serviceDeps, reconDeps, paymentIntents, payouts, escrowRecords, reconciliationRuns, capturedErrors } =
    createInMemoryLedgerHarness();
  const ts = new Date("2026-12-08T12:00:00.000Z");

  // DB has intent with amount mismatch and an extra settled payout missing in provider
  paymentIntents.push({
    id: "pi_m1",
    depositRequestId: "dep_m1",
    provider: "sinpe",
    providerIntentId: "prov_pi_m1",
    fiatCurrency: "CRC",
    fiatAmount: "50000.000000",
    usdcAmount: "100.000000",
    status: "CONFIRMED",
    confirmedAt: ts,
    createdAt: ts,
  });

  payouts.push({
    id: "po_m_missing_prov",
    depositRequestId: "dep_m1",
    provider: "sinpe",
    providerPayoutId: "prov_po_only_db",
    currency: "CRC",
    amount: "45000.000000",
    status: "PAID",
    paidAt: ts,
    createdAt: ts,
  });

  escrowRecords.push({
    id: "esc_m1",
    depositRequestId: "dep_m1",
    contractId: "CESCROW_M1",
    expectedAmount: "100.000000",
    fundedAmount: "100.000000",
    releasedToGuestAmount: "0.000000",
    releasedToHostAmount: "0.000000",
    feesWithheldAmount: "0.000000",
  });

  // Ledger only recorded 90.00 USDC funded instead of 100.00 USDC on-chain!
  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_m1",
      paymentIntentId: "pi_m1",
      usdcFundedAmount: "90.00",
      createdAt: ts,
    },
    serviceDeps,
  );

  const result = await runDailyReconciliation(
    {
      provider: "sinpe",
      periodStart: new Date("2026-12-08T00:00:00.000Z"),
      periodEnd: new Date("2026-12-08T23:59:59.999Z"),
      providerSettlements: [
        {
          kind: "PAYMENT_INTENT",
          providerRefId: "prov_pi_m1",
          status: "CONFIRMED",
          amount: "49500.00", // amount mismatch (50000 vs 49500)
          currency: "CRC",
          settledAt: ts,
        },
        {
          kind: "PAYMENT_INTENT",
          providerRefId: "prov_pi_ghost", // missing in DB
          status: "CONFIRMED",
          amount: "12000.00",
          currency: "CRC",
          settledAt: ts,
        },
      ],
      onChainEscrows: [
        {
          depositRequestId: "dep_m1",
          contractId: "CESCROW_M1",
          currency: "USDC",
          onChainBalance: "105.000000", // disagrees with both DB EscrowRecord (100) and ledger (90)
          fundedAmount: "100.000000",
        },
      ],
    },
    reconDeps,
  );

  assert.equal(result.status, "MISMATCHED");
  assert.ok(result.mismatchCount >= 4);
  const types = new Set(result.mismatches.map((m) => m.type));
  assert.equal(types.has("AMOUNT_MISMATCH"), true);
  assert.equal(types.has("MISSING_IN_DB"), true);
  assert.equal(types.has("MISSING_IN_PROVIDER"), true);
  assert.equal(types.has("ESCROW_BALANCE_MISMATCH"), true);
  assert.equal(types.has("LEDGER_ESCROW_MISMATCH"), true);
  assert.equal(reconciliationRuns[0]?.status, "MISMATCHED");
  assert.equal(capturedErrors.length, 1);
  assert.equal(toLedgerMicroUnits("100.000000") > 0n, true);
});

test("CRC FX lifecycle with GUEST_PAYS fee surcharge and reversal updates report totals accurately", async () => {
  const { serviceDeps } = createInMemoryLedgerHarness();

  // Guest pays 128,775 CRC (125,000 deposit + 3,775 card fee surcharge)
  await recordFiatIntentConfirmedEntries(
    {
      depositRequestId: "dep_crc_1",
      paymentIntentId: "pi_crc_1",
      fiatCurrency: "CRC",
      grossFiatAmount: "128775.00",
      providerFeeAmount: "3775.00",
      refundableFiatAmount: "125000.00",
    },
    serviceDeps,
  );

  // Escrow funded with 250.00 USDC
  await recordEscrowFundedEntries(
    {
      depositRequestId: "dep_crc_1",
      paymentIntentId: "pi_crc_1",
      fiatCurrency: "CRC",
      fiatClearedAmount: "125000.00",
      usdcFundedAmount: "250.00",
    },
    serviceDeps,
  );

  // Full release to guest: 246.75 net + 2.50 platform + 0.75 network
  await recordEscrowReleasedOrSplitEntries(
    {
      depositRequestId: "dep_crc_1",
      currency: "USDC",
      fundedUsdcAmount: "250.00",
      guestRefundAmount: "246.75",
      hostPayableAmount: "0",
      platformFeeAmount: "2.50",
      networkFeeAmount: "0.75",
    },
    serviceDeps,
  );

  // Payout settled in CRC
  await recordPayoutSettledEntries(
    {
      depositRequestId: "dep_crc_1",
      payoutId: "po_crc_1",
      beneficiaryRole: "GUEST",
      usdcAmount: "246.75",
      payoutCurrency: "CRC",
      payoutAmount: "123375.00",
    },
    serviceDeps,
  );

  // Simulate returned payout reversal
  await reverseTransaction(
    {
      originalTransactionId: "payout_settle:po_crc_1",
      reversalTransactionId: "rev:payout_settle:po_crc_1",
    },
    serviceDeps,
  );

  const report = await getDepositLedgerReport("dep_crc_1", serviceDeps);
  assert.equal(report.isBalanced, true);
  assert.equal(report.summaryByCurrency.CRC?.totalFunded, "125000.000000");
  assert.equal(report.summaryByCurrency.CRC?.providerFees, "3775.000000");
  assert.equal(report.summaryByCurrency.CRC?.platformFeeRevenue, "3775.000000");
  assert.equal(report.summaryByCurrency.USDC?.paidOutToGuest, "0.000000");
  assert.equal(report.summaryByCurrency.USDC?.remainingGuestRefundable, "246.750000");
});

test("runDailyReconciliation detects STATUS_MISMATCH, respects fiatToleranceMicroUnits, and marks FAILED on error", async () => {
  const { reconDeps, paymentIntents, reconciliationRuns } = createInMemoryLedgerHarness();
  const ts = new Date("2026-12-08T12:00:00.000Z");

  paymentIntents.push({
    id: "pi_tol_1",
    depositRequestId: "dep_tol_1",
    provider: "card",
    providerIntentId: "prov_tol_1",
    fiatCurrency: "USD",
    fiatAmount: "100.000000",
    usdcAmount: "100.000000",
    status: "PENDING",
    confirmedAt: null,
    createdAt: ts,
  });

  // Within tolerance (0.01 USD = 10_000 micro-units) but status mismatches (CONFIRMED vs PENDING)
  const mismatchRun = await runDailyReconciliation(
    {
      provider: "card",
      periodStart: new Date("2026-12-08T00:00:00.000Z"),
      periodEnd: new Date("2026-12-08T23:59:59.999Z"),
      fiatToleranceMicroUnits: 10_000n,
      providerSettlements: [
        {
          kind: "PAYMENT_INTENT",
          providerRefId: "prov_tol_1",
          status: "CONFIRMED",
          amount: "100.01",
          currency: "USD",
        },
      ],
    },
    reconDeps,
  );
  assert.equal(mismatchRun.status, "MISMATCHED");
  assert.equal(mismatchRun.mismatches.length, 1);
  assert.equal(mismatchRun.mismatches[0]?.type, "STATUS_MISMATCH");

  await assert.rejects(
    () =>
      runDailyReconciliation(
        {
          provider: "card",
          periodStart: new Date("2026-12-08T00:00:00.000Z"),
          periodEnd: new Date("2026-12-08T23:59:59.999Z"),
        },
        {
          ...reconDeps,
          fetchProviderSettlements: async () => {
            throw new Error("Provider API timeout");
          },
        },
      ),
    /Provider API timeout/,
  );

  assert.equal(reconciliationRuns[reconciliationRuns.length - 1]?.status, "FAILED");
});
