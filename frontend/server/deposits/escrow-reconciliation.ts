/**
 * Escrow reconciliation: compares the database with the chain and reports
 * every disagreement. It never moves funds or rewrites statuses; an operator
 * resolves each finding (see docs/architecture/escrow-roles.md).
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
 *
 * Both queries are paginated. A run is bounded by a row budget, a wall-clock
 * budget and a small concurrency limit; when a budget stops it early the report
 * is marked incomplete (`ok: false`, `truncated: true`) and carries a
 * continuation token. It never reports `ok: true` while rows remain unread.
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

/** Rows examined by default before a run stops and asks for a continuation. */
export const RECONCILIATION_MAX_ROWS = 1_000;
/** Wall-clock budget for one run: the cron schedule leaves far more room. */
export const RECONCILIATION_TIME_BUDGET_MS = 30_000;
/** In-flight `getEscrow`/`txStatus` calls. Findings keep the row order regardless. */
export const RECONCILIATION_CONCURRENCY = 5;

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
  stepStatuses?: Record<string, HorizonTransactionStatus | "LOOKUP_FAILED">;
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
  escrowOperationSteps?: string | null;
  escrowRecord: { contractId: string; fundedAmount?: unknown; expectedAmount?: unknown } | null;
}

interface PageArgs {
  where: Record<string, unknown>;
  include: { escrowRecord: true };
  orderBy: Array<{ createdAt: "desc" } | { id: "desc" }>;
  take: number;
  cursor?: { id: string };
  skip?: number;
}

export interface EscrowReconciliationDeps {
  db?: {
    depositRequest: {
      findMany(args: PageArgs): Promise<ReconciliationDepositRow[]>;
    };
  };
  trustlessWork?: Pick<EscrowTwClient, "getEscrow">;
  txStatus?: (txHash: string) => Promise<HorizonTransactionStatus>;
  now?: () => Date;
  /** Page size, clamped to [1, 1000]. Defaults to 200 (the previous cap). */
  limit?: number;
  /** Total rows both phases may examine. Defaults to RECONCILIATION_MAX_ROWS. */
  maxRows?: number;
  /** Total wall-clock budget. Defaults to RECONCILIATION_TIME_BUDGET_MS. */
  timeBudgetMs?: number;
  /** Max in-flight chain lookups. Defaults to RECONCILIATION_CONCURRENCY. */
  concurrency?: number;
  /** Continuation token from a truncated report (`nextCursor`). */
  cursor?: string;
  /** Wall clock used for the time budget (injectable in tests). */
  clock?: () => number;
}

export interface EscrowReconciliationReport {
  ok: boolean;
  checkedAt: string;
  checked: number;
  simulated: number;
  findings: ReconciliationFinding[];
  /** False when a row/time budget stopped the run before every row was read. */
  complete: boolean;
  /** Same signal as `!complete`, spelled out for operators. */
  truncated: boolean;
  /** Pass back as `cursor` to continue; null when the run was complete. */
  nextCursor: string | null;
  /** Rows whose chain state was looked up (or attempted) in this run. */
  examined: number;
  rowBudgetExceeded: boolean;
  timeBudgetExceeded: boolean;
}

interface PhaseProgress {
  /** Last deposit id fully processed by this phase. */
  after: string | null;
  /** True once the phase has read every row. */
  done: boolean;
}

interface ReconciliationProgress {
  stuck: PhaseProgress;
  escrow: PhaseProgress;
}

const freshPhase = (): PhaseProgress => ({ after: null, done: false });
const freshProgress = (): ReconciliationProgress => ({ stuck: freshPhase(), escrow: freshPhase() });

function decodeProgress(token: string): ReconciliationProgress {
  const invalid = () => new Error("Invalid escrow reconciliation cursor.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  if (typeof parsed !== "object" || parsed === null) throw invalid();
  const phase = (value: unknown): PhaseProgress => {
    if (typeof value !== "object" || value === null) throw invalid();
    const candidate = value as Record<string, unknown>;
    if (typeof candidate.done !== "boolean") throw invalid();
    if (candidate.after !== null && typeof candidate.after !== "string") throw invalid();
    return { after: candidate.after, done: candidate.done };
  };
  const candidate = parsed as Record<string, unknown>;
  return { stuck: phase(candidate.stuck), escrow: phase(candidate.escrow) };
}

const encodeProgress = (progress: ReconciliationProgress): string =>
  Buffer.from(JSON.stringify(progress), "utf8").toString("base64url");

const clamp = (value: number | undefined, fallback: number, max: number): number =>
  Math.min(Math.max(Math.trunc(value ?? fallback), 1), max);

const toNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const RESUMABLE_STEPS_BY_OP: Record<string, ReadonlySet<string>> = {
  release: new Set(["approveMilestone"]),
  cancel: new Set(["approveMilestone"]),
  claimAccept: new Set(["startDispute"]),
  mediation: new Set(["startDispute"]),
};

function parseOperationSteps(deposit: ReconciliationDepositRow): Map<string, string> {
  const steps = new Map<string, string>();
  if (deposit.escrowOperationSteps) {
    try {
      const parsed: unknown = JSON.parse(deposit.escrowOperationSteps);
      if (typeof parsed === "object" && parsed !== null) {
        for (const [step, hash] of Object.entries(parsed)) {
          if (typeof hash === "string" && hash) steps.set(step, hash);
        }
      }
    } catch {
      // Fall back to the latest hash below.
    }
  }
  const latest = deposit.escrowOperationTxHash;
  if (latest && ![...steps.values()].includes(latest)) {
    steps.set(deposit.escrowOperation ?? "unknown", latest);
  }
  return steps;
}

function summarizeStuckOperation(
  operation: string | null | undefined,
  stepStatuses: Record<string, HorizonTransactionStatus | "LOOKUP_FAILED">,
): string {
  const entries = Object.entries(stepStatuses);
  const landed = entries.filter(([, status]) => status === "SUCCESS").map(([step]) => step);
  const failedLookups = entries
    .filter(([, status]) => status === "LOOKUP_FAILED")
    .map(([step]) => step);
  if (landed.length === 0) {
    return failedLookups.length > 0
      ? `Horizon lookup failed for (${failedLookups.join(", ")}); outcome unknown.`
      : "Next attempt will take over the claim.";
  }
  if (operation === "fundEscrow" && landed.every((step) => step === "fundEscrow")) {
    return "Funding transaction landed; retry or reconcile to finish the DB side.";
  }
  const resumable = operation ? RESUMABLE_STEPS_BY_OP[operation] : undefined;
  const nonResumable = landed.filter((step) => !resumable?.has(step));
  if (nonResumable.length > 0) {
    return `Non-resumable step(s) landed (${nonResumable.join(", ")}); manual reconciliation required.`;
  }
  if (failedLookups.length > 0) {
    return `First step(s) landed (${landed.join(", ")}), but lookup failed for (${failedLookups.join(", ")}); check Horizon before retrying.`;
  }
  return `First step(s) landed (${landed.join(", ")}); next attempt will resume.`;
}

type EscrowRowResult =
  | { finding: ReconciliationFinding; checked: boolean; simulated: boolean }
  | { finding: null; checked: boolean; simulated: boolean };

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
  const clock = deps.clock ?? Date.now;
  const startedAt = clock();
  const pageSize = clamp(deps.limit, 200, 1_000);
  const maxRows = clamp(deps.maxRows, RECONCILIATION_MAX_ROWS, 100_000);
  const timeBudgetMs = clamp(deps.timeBudgetMs, RECONCILIATION_TIME_BUDGET_MS, 600_000);
  const concurrency = clamp(deps.concurrency, RECONCILIATION_CONCURRENCY, 20);
  const progress = deps.cursor ? decodeProgress(deps.cursor) : freshProgress();
  const findings: ReconciliationFinding[] = [];

  let checked = 0;
  let simulated = 0;
  let examined = 0;
  let rowBudgetExceeded = false;
  let timeBudgetExceeded = false;

  const outOfBudget = (): boolean => {
    if (examined >= maxRows) {
      rowBudgetExceeded = true;
      return true;
    }
    if (clock() - startedAt >= timeBudgetMs) {
      timeBudgetExceeded = true;
      return true;
    }
    return false;
  };

  const fetchPage = (where: Record<string, unknown>, phase: PhaseProgress, take: number) =>
    db.depositRequest.findMany({
      where,
      include: { escrowRecord: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      ...(phase.after ? { cursor: { id: phase.after }, skip: 1 } : {}),
    });

  // Stuck claims first: operators need to know which recorded hashes landed.
  while (!progress.stuck.done) {
    if (outOfBudget()) break;
    const take = Math.min(pageSize, maxRows - examined);
    const page = await fetchPage(
      {
        escrowOperation: { not: null },
        escrowOperationStartedAt: { lt: new Date(now.getTime() - ESCROW_OPERATION_STALE_MS) },
      },
      progress.stuck,
      take,
    );
    if (page.length === 0) {
      progress.stuck.done = true;
      break;
    }

    let processed = 0;
    for (let offset = 0; offset < page.length; offset += concurrency) {
      if (offset > 0 && outOfBudget()) break;
      const chunk = page.slice(offset, offset + concurrency);
      const checkedChunk = await Promise.all(
        chunk.map(async (deposit) => {
          const steps = parseOperationSteps(deposit);
          if (steps.size === 0) {
            return { txStatus: null as HorizonTransactionStatus | "LOOKUP_FAILED" | null, stepStatuses: undefined };
          }
          const entries = await Promise.all(
            [...steps].map(async ([step, hash]) => {
              const status = await txStatus(hash).catch(() => "LOOKUP_FAILED" as const);
              return { step, hash, status };
            }),
          );
          const stepStatuses = Object.fromEntries(entries.map((e) => [e.step, e.status]));
          const latestEntry = deposit.escrowOperationTxHash
            ? entries.find((e) => e.hash === deposit.escrowOperationTxHash)
            : entries[entries.length - 1];
          return {
            txStatus: latestEntry?.status ?? null,
            stepStatuses,
          };
        }),
      );
      chunk.forEach((deposit, index) => {
        const { txStatus: latestStatus, stepStatuses } = checkedChunk[index];
        findings.push({
          type: "STUCK_OPERATION",
          depositRequestId: deposit.id,
          status: deposit.status,
          contractId: deposit.escrowRecord?.contractId ?? null,
          operation: deposit.escrowOperation ?? null,
          txHash: deposit.escrowOperationTxHash ?? null,
          txStatus: latestStatus,
          ...(stepStatuses ? { stepStatuses } : {}),
          detail: stepStatuses
            ? summarizeStuckOperation(deposit.escrowOperation, stepStatuses)
            : "Next attempt will take over the claim.",
        });
      });
      examined += chunk.length;
      processed += chunk.length;
      progress.stuck.after = chunk[chunk.length - 1].id;
    }
    if (processed < page.length) break;
    if (page.length < take) progress.stuck.done = true;
  }

  const escrowWhere = {
    status: { in: ["PENDING_FUND", ...OPEN_STATUSES, ...SETTLED_STATUSES] },
    escrowRecord: { isNot: null },
  };

  while (!progress.escrow.done) {
    if (outOfBudget()) break;
    const take = Math.min(pageSize, maxRows - examined);
    const page = await fetchPage(escrowWhere, progress.escrow, take);
    if (page.length === 0) {
      progress.escrow.done = true;
      break;
    }

    let processed = 0;
    for (let offset = 0; offset < page.length; offset += concurrency) {
      if (offset > 0 && outOfBudget()) break;
      const chunk = page.slice(offset, offset + concurrency);
      // Results stay in row order even though the chain lookups finish out of order.
      const results = await Promise.all(
        chunk.map(async (deposit): Promise<EscrowRowResult> => {
          const escrow = deposit.escrowRecord;
          if (!escrow) return { finding: null, checked: false, simulated: false };
          let state;
          try {
            state = await tw.getEscrow({ depositId: deposit.id, contractId: escrow.contractId });
          } catch (error) {
            return {
              finding: {
                type: "LOOKUP_FAILED",
                depositRequestId: deposit.id,
                status: deposit.status,
                contractId: escrow.contractId,
                detail: error instanceof Error ? error.message : String(error),
              },
              checked: false,
              simulated: false,
            };
          }
          // Simulated escrows have no ledger to compare against.
          if (state.mode === "simulated") {
            return { finding: null, checked: true, simulated: true };
          }
          const balance = state.balance;
          const fundedAmount = toNumber(escrow.fundedAmount);
          const expected =
            (fundedAmount !== null && fundedAmount > 0 ? fundedAmount : null) ??
            toNumber(escrow.expectedAmount) ??
            toNumber(deposit.amount);
          const base = {
            depositRequestId: deposit.id,
            status: deposit.status,
            contractId: escrow.contractId,
            expected,
            onChainBalance: balance,
          };
          if (deposit.status === "PENDING_FUND") {
            return {
              finding:
                balance !== null && balance > BALANCE_TOLERANCE
                  ? { type: "FUNDED_ON_CHAIN_DB_PENDING", ...base }
                  : null,
              checked: true,
              simulated: false,
            };
          }
          if (OPEN_STATUSES.includes(deposit.status)) {
            const finding = state.flags.released || state.flags.resolved
              ? { type: "CHAIN_SETTLED_DB_OPEN" as const, ...base }
              : balance === null
                ? { type: "BALANCE_UNKNOWN" as const, ...base }
                : expected !== null && balance + BALANCE_TOLERANCE < expected
                  ? { type: "BALANCE_SHORTFALL" as const, ...base }
                  : null;
            return { finding, checked: true, simulated: false };
          }
          return {
            finding:
              balance !== null && balance > BALANCE_TOLERANCE
                ? { type: "FUNDS_LEFT_ON_CHAIN", ...base }
                : null,
            checked: true,
            simulated: false,
          };
        }),
      );
      for (const result of results) {
        if (result.finding) findings.push(result.finding);
        if (result.checked) checked += 1;
        if (result.simulated) simulated += 1;
      }
      examined += chunk.length;
      processed += chunk.length;
      progress.escrow.after = chunk[chunk.length - 1].id;
    }
    if (processed < page.length) break;
    if (page.length < take) progress.escrow.done = true;
  }

  const complete = progress.stuck.done && progress.escrow.done;
  return {
    ok: findings.length === 0 && complete,
    checkedAt: now.toISOString(),
    checked,
    simulated,
    findings,
    complete,
    truncated: !complete,
    nextCursor: complete ? null : encodeProgress(progress),
    examined,
    rowBudgetExceeded,
    timeBudgetExceeded,
  };
}
