/**
 * Escrow reconciliation: compares the database with the chain and reports
 * every disagreement. It never moves funds or rewrites statuses; an operator
 * resolves each finding (see docs/escrow-roles.md).
 *
 * Findings:
 * - STUCK_OPERATION: an escrow operation claim older than the stale window.
 *   `txStatus` says whether its recorded transaction landed (SUCCESS needs a
 *   manual finish; NOT_FOUND/FAILED/none will be taken over by the next attempt).
 * - FUNDED_ON_CHAIN_DB_PENDING: the escrow holds funds but the deposit is still
 *   PENDING_FUND (a fund that landed without its DB write).
 * - BALANCE_UNKNOWN / BALANCE_SHORTFALL: an open deposit whose escrow balance
 *   is missing or below the funded amount.
 * - CHAIN_SETTLED_DB_OPEN: Trustless Work flags the escrow released/resolved
 *   while the deposit is still open.
 * - FUNDS_LEFT_ON_CHAIN: a settled deposit whose escrow still holds a balance.
 */
import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { HorizonTransactionStatus } from "../stellar/transactions.ts";
import type { EscrowTwClient } from "./escrow-tx.ts";
import { ESCROW_OPERATION_STALE_MS } from "./escrow-operation.ts";

const OPEN_STATUSES: DepositStatus[] = [
  "FUNDED",
  "CHECKED_IN",
  "CHECKOUT_REVIEW",
  "CLAIM_PROPOSED",
  "DISPUTE_OPEN",
];
const SETTLED_STATUSES: DepositStatus[] = ["RELEASED", "RESOLVED_SPLIT", "CANCELLED"];
const BALANCE_TOLERANCE = 0.000001;

export type ReconciliationFindingType =
  | "STUCK_OPERATION"
  | "FUNDED_ON_CHAIN_DB_PENDING"
  | "BALANCE_UNKNOWN"
  | "BALANCE_SHORTFALL"
  | "CHAIN_SETTLED_DB_OPEN"
  | "FUNDS_LEFT_ON_CHAIN"
  | "LOOKUP_FAILED";

export interface ReconciliationFinding {
  type: ReconciliationFindingType;
  depositRequestId: string;
  status: string;
  contractId?: string | null;
  operation?: string | null;
  txHash?: string | null;
  txStatus?: HorizonTransactionStatus | "LOOKUP_FAILED" | null;
  expected?: number | null;
  onChainBalance?: number | null;
  detail?: string;
}

interface ReconciliationDepositRow {
  id: string;
  status: DepositStatus;
  amount: unknown;
  escrowOperation?: string | null;
  escrowOperationStartedAt?: Date | null;
  escrowOperationTxHash?: string | null;
  escrowRecord: { contractId: string; fundedAmount?: unknown; expectedAmount?: unknown } | null;
}

export interface EscrowReconciliationDeps {
  db?: {
    depositRequest: {
      findMany(args: {
        where: Record<string, unknown>;
        include: { escrowRecord: true };
        orderBy: { updatedAt: "desc" };
        take: number;
      }): Promise<ReconciliationDepositRow[]>;
    };
  };
  trustlessWork?: Pick<EscrowTwClient, "getEscrow">;
  txStatus?: (txHash: string) => Promise<HorizonTransactionStatus>;
  now?: () => Date;
  limit?: number;
}

export interface EscrowReconciliationReport {
  ok: boolean;
  checkedAt: string;
  checked: number;
  simulated: number;
  findings: ReconciliationFinding[];
}

const toNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export async function reconcileEscrows(
  deps: EscrowReconciliationDeps = {},
): Promise<EscrowReconciliationReport> {
  const db =
    deps.db ??
    ((await import("@/server/db")).prisma as unknown as NonNullable<
      EscrowReconciliationDeps["db"]
    >);
  const tw = deps.trustlessWork ?? (await import("../../lib/trustless-work.ts")).trustlessWork;
  const txStatus =
    deps.txStatus ??
    (async (hash: string) =>
      (await import("../stellar/transactions.ts")).getHorizonTransactionStatus(hash));
  const now = deps.now?.() ?? new Date();
  const take = Math.min(Math.max(deps.limit ?? 200, 1), 1000);
  const findings: ReconciliationFinding[] = [];

  const stuck = await db.depositRequest.findMany({
    where: {
      escrowOperation: { not: null },
      escrowOperationStartedAt: { lt: new Date(now.getTime() - ESCROW_OPERATION_STALE_MS) },
    },
    include: { escrowRecord: true },
    orderBy: { updatedAt: "desc" },
    take,
  });
  for (const deposit of stuck) {
    let status: ReconciliationFinding["txStatus"] = null;
    if (deposit.escrowOperationTxHash) {
      status = await txStatus(deposit.escrowOperationTxHash).catch(() => "LOOKUP_FAILED" as const);
    }
    findings.push({
      type: "STUCK_OPERATION",
      depositRequestId: deposit.id,
      status: deposit.status,
      contractId: deposit.escrowRecord?.contractId ?? null,
      operation: deposit.escrowOperation ?? null,
      txHash: deposit.escrowOperationTxHash ?? null,
      txStatus: status,
      detail:
        status === "SUCCESS"
          ? "Transaction landed; finish the DB side manually."
          : "Next attempt will take over the claim.",
    });
  }

  const withEscrow = await db.depositRequest.findMany({
    where: {
      status: { in: ["PENDING_FUND", ...OPEN_STATUSES, ...SETTLED_STATUSES] },
      escrowRecord: { isNot: null },
    },
    include: { escrowRecord: true },
    orderBy: { updatedAt: "desc" },
    take,
  });

  let checked = 0;
  let simulated = 0;
  for (const deposit of withEscrow) {
    const escrow = deposit.escrowRecord;
    if (!escrow) continue;
    let state;
    try {
      state = await tw.getEscrow({ depositId: deposit.id, contractId: escrow.contractId });
    } catch (error) {
      findings.push({
        type: "LOOKUP_FAILED",
        depositRequestId: deposit.id,
        status: deposit.status,
        contractId: escrow.contractId,
        detail: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    checked += 1;
    // Simulated escrows have no ledger to compare against.
    if (state.mode === "simulated") {
      simulated += 1;
      continue;
    }
    const balance = state.balance;
    const expected =
      toNumber(escrow.fundedAmount) ?? toNumber(escrow.expectedAmount) ?? toNumber(deposit.amount);
    const base = {
      depositRequestId: deposit.id,
      status: deposit.status,
      contractId: escrow.contractId,
      expected,
      onChainBalance: balance,
    };

    if (deposit.status === "PENDING_FUND") {
      if (balance !== null && balance > BALANCE_TOLERANCE)
        findings.push({ type: "FUNDED_ON_CHAIN_DB_PENDING", ...base });
    } else if (OPEN_STATUSES.includes(deposit.status)) {
      if (state.flags.released || state.flags.resolved)
        findings.push({ type: "CHAIN_SETTLED_DB_OPEN", ...base });
      else if (balance === null) findings.push({ type: "BALANCE_UNKNOWN", ...base });
      else if (expected !== null && balance + BALANCE_TOLERANCE < expected)
        findings.push({ type: "BALANCE_SHORTFALL", ...base });
    } else if (balance !== null && balance > BALANCE_TOLERANCE) {
      findings.push({ type: "FUNDS_LEFT_ON_CHAIN", ...base });
    }
  }

  return { ok: findings.length === 0, checkedAt: now.toISOString(), checked, simulated, findings };
}
