/**
 * One in-flight escrow operation per deposit, enforced by the database.
 *
 * Without this, two requests (double click, retry after a timeout, two cron
 * instances) that both read `PENDING_FUND` would both fund the escrow, and a
 * crash after a transaction lands but before the DB write would let a retry
 * submit it again. The claim is a compare-and-swap on `DepositRequest`:
 *
 *   escrowOperation IS NULL AND status IN (<allowed>) [AND no escrow record]
 *
 * so it also re-checks the status atomically, closing the window between the
 * service's read and its first transaction. The signed transaction hash is
 * stored before submission. A later attempt that finds an abandoned claim asks
 * Horizon what happened to that hash:
 * - SUCCESS: never resubmit. Funding can finish its DB writes with the landed
 *   hash; every other operation needs reconciliation (`/api/cron/escrow-reconciliation`).
 * - FAILED: the transaction cannot land; the claim is taken over at once.
 * - NOT_FOUND: taken over only once the claim is older than the stale window,
 *   after which the signed envelope can no longer be in flight.
 */
import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { HorizonTransactionStatus } from "../stellar/transactions.ts";
import { EscrowServiceError } from "./escrow.ts";

export type EscrowOperationName =
  "deployEscrow" | "fundEscrow" | "release" | "cancel" | "claimAccept" | "mediation";

/** Operations that can finish their DB writes from a landed transaction hash alone. */
const RECOVERABLE_OPERATIONS: ReadonlySet<EscrowOperationName> = new Set(["fundEscrow"]);

export const ESCROW_OPERATION_STALE_MS = 15 * 60_000;

export interface EscrowOperationClaimRow {
  id: string;
  escrowOperation?: string | null;
  escrowOperationStartedAt?: Date | null;
  escrowOperationTxHash?: string | null;
}

export interface EscrowOperationStore {
  depositRequest: {
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
}

export interface EscrowOperationDeps {
  txStatus?: (txHash: string) => Promise<HorizonTransactionStatus>;
  now?: () => Date;
  staleAfterMs?: number;
}

export interface EscrowOperationClaim {
  /** Set when a previous attempt's transaction already landed and must not be resubmitted. */
  recoveredTxHash: string | null;
  /** Store the signed hash right before submitting it. */
  recordTx(txHash: string): Promise<void>;
  /** Clear the claim after the DB reflects the outcome. */
  complete(): Promise<void>;
  /** Clear the claim after a failure, unless a submitted transaction's outcome is unknown. */
  abandon(): Promise<void>;
}

function inProgress(operation: string | null | undefined): EscrowServiceError {
  return new EscrowServiceError(
    `Another escrow operation${operation ? ` (${operation})` : ""} is in progress for this deposit. Try again shortly.`,
    409,
  );
}

async function defaultTxStatus(txHash: string): Promise<HorizonTransactionStatus> {
  const { getHorizonTransactionStatus } = await import("../stellar/transactions.ts");
  return getHorizonTransactionStatus(txHash);
}

export async function claimEscrowOperation(
  db: EscrowOperationStore,
  input: {
    deposit: EscrowOperationClaimRow;
    operation: EscrowOperationName;
    allowedStatuses: readonly DepositStatus[];
    /** Deploy only: the claim also requires that no escrow record exists yet. */
    requireNoEscrowRecord?: boolean;
  },
  deps: EscrowOperationDeps = {},
): Promise<EscrowOperationClaim> {
  const now = deps.now?.() ?? new Date();
  const staleAfterMs = deps.staleAfterMs ?? ESCROW_OPERATION_STALE_MS;
  const id = input.deposit.id;
  const guard = {
    status: { in: [...input.allowedStatuses] },
    ...(input.requireNoEscrowRecord ? { escrowRecord: { is: null } } : {}),
  };

  let recoveredTxHash: string | null = null;
  let acquired =
    (
      await db.depositRequest.updateMany({
        where: { id, escrowOperation: null, ...guard },
        data: {
          escrowOperation: input.operation,
          escrowOperationStartedAt: now,
          escrowOperationTxHash: null,
        },
      })
    ).count === 1;

  if (!acquired) {
    const held = input.deposit;
    // The snapshot predates someone else's claim, or the status moved on.
    if (!held.escrowOperation || !held.escrowOperationStartedAt) throw inProgress(null);
    const ageMs = now.getTime() - held.escrowOperationStartedAt.getTime();
    let resetTxHash = true;

    if (held.escrowOperationTxHash) {
      const status = await (deps.txStatus ?? defaultTxStatus)(held.escrowOperationTxHash);
      if (status === "SUCCESS") {
        if (
          held.escrowOperation !== input.operation ||
          !RECOVERABLE_OPERATIONS.has(input.operation)
        ) {
          throw new EscrowServiceError(
            `Escrow operation ${held.escrowOperation} already landed on-chain (tx ${held.escrowOperationTxHash}) but was not recorded; reconciliation required.`,
            409,
          );
        }
        recoveredTxHash = held.escrowOperationTxHash;
        resetTxHash = false;
      } else if (status === "NOT_FOUND" && ageMs < staleAfterMs) {
        throw inProgress(held.escrowOperation);
      }
    } else if (ageMs < staleAfterMs) {
      throw inProgress(held.escrowOperation);
    }

    // Take over only the exact claim we inspected (compare-and-swap on its start time).
    acquired =
      (
        await db.depositRequest.updateMany({
          where: {
            id,
            escrowOperation: held.escrowOperation,
            escrowOperationStartedAt: held.escrowOperationStartedAt,
            ...guard,
          },
          data: {
            escrowOperation: input.operation,
            escrowOperationStartedAt: now,
            ...(resetTxHash ? { escrowOperationTxHash: null } : {}),
          },
        })
      ).count === 1;
    if (!acquired) throw inProgress(held.escrowOperation);
  }

  let submitted = recoveredTxHash !== null;
  const release = () =>
    db.depositRequest.updateMany({
      where: { id, escrowOperation: input.operation },
      data: { escrowOperation: null, escrowOperationStartedAt: null, escrowOperationTxHash: null },
    });

  return {
    recoveredTxHash,
    async recordTx(txHash) {
      await db.depositRequest.updateMany({
        where: { id, escrowOperation: input.operation },
        data: { escrowOperationTxHash: txHash },
      });
      submitted = true;
    },
    async complete() {
      await release();
    },
    async abandon() {
      // Nothing was signed and submitted: safe to let the next attempt start now.
      if (!submitted) await release();
    },
  };
}

/**
 * Runs `work` under a claim for operations that cannot be finished from a
 * landed hash alone (release, cancel, claim acceptance, mediation). `work`
 * receives `recordTx` to pass as `onSigned` to every escrow transaction.
 */
export async function withEscrowOperation<T>(
  db: EscrowOperationStore,
  input: Parameters<typeof claimEscrowOperation>[1],
  deps: EscrowOperationDeps | undefined,
  work: (recordTx: (txHash: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const claim = await claimEscrowOperation(db, input, deps);
  try {
    const result = await work(claim.recordTx);
    await claim.complete();
    return result;
  } catch (error) {
    await claim.abandon();
    throw error;
  }
}

type UpdateMany = EscrowOperationStore["depositRequest"]["updateMany"];

/**
 * Builds the claim store from a service's `depositRequest` delegate. Services
 * whose other functions do not need `updateMany` declare it optional; any
 * fund-moving path refuses to run without it.
 */
export function escrowOperationStore(depositRequest: {
  updateMany?: UpdateMany;
}): EscrowOperationStore {
  const updateMany = depositRequest.updateMany;
  if (!updateMany) throw new Error("Escrow operation claims need depositRequest.updateMany.");
  // Keep the delegate as `this` (Prisma model delegates are not plain functions).
  return { depositRequest: { updateMany: (args) => updateMany.call(depositRequest, args) } };
}
