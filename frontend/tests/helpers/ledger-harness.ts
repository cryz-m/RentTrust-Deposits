import { randomUUID } from "node:crypto";
import type { ReconciliationDb } from "../../server/ledger/reconciliation.ts";
import type { LedgerEntryRecord, LedgerServiceDeps } from "../../server/ledger/service.ts";

export function createInMemoryLedgerHarness() {
  const ledgerEntries: LedgerEntryRecord[] = [];
  const paymentIntents: Array<Record<string, unknown>> = [];
  const payouts: Array<Record<string, unknown>> = [];
  const escrowRecords: Array<Record<string, unknown>> = [];
  const reconciliationRuns: Array<Record<string, unknown>> = [];
  const capturedErrors: Array<{ error: unknown; context?: Record<string, unknown> }> = [];
  let seq = 0;

  function matchesWhere(
    row: Record<string, unknown>,
    where: Record<string, unknown> = {},
  ): boolean {
    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (key === "OR" && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesWhere(row, sub as Record<string, unknown>))) {
          return false;
        }
        continue;
      }
      const val = row[key];
      if (
        cond !== null &&
        typeof cond === "object" &&
        !Array.isArray(cond) &&
        !(cond instanceof Date)
      ) {
        const range = cond as Record<string, unknown>;
        if (Array.isArray(range.in) && !range.in.includes(val)) return false;
        if (range.gte instanceof Date && new Date(String(val)).getTime() < range.gte.getTime())
          return false;
        if (range.lte instanceof Date && new Date(String(val)).getTime() > range.lte.getTime())
          return false;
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
