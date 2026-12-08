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
 * stored before submission, per step: operations that send several
 * transactions (release = approve + release; dispute split = start + resolve)
 * keep one hash for each, so a retry knows which step landed. A later attempt
 * that finds an abandoned claim asks Horizon about every recorded hash:
 * - SUCCESS: never resubmit that step. Funding can finish its DB writes with the
 *   landed hash, and release/mediation resume after the steps that landed
 *   (RESUMABLE_STEPS); anything else needs reconciliation
 *   (`/api/cron/escrow-reconciliation`).
 * - FAILED: the transaction cannot land; that step is dropped and redone.
 * - NOT_FOUND: waits until the claim is older than the stale window, after
 *   which the signed envelope can no longer be in flight.
 *
 * Each claim also carries an opaque token. Every write it makes is fenced on
 * that token, so an attempt that was taken over can neither overwrite the newer
 * attempt's signed hash nor clear its claim.
 *
 * "Signed" and "submitted" are separate: the hash is recorded before the
 * network call, but the claim is only kept on failure once a submit may have
 * reached the network. A deterministic failure before that (sponsor, fee-bump,
 * signing) releases the claim immediately; an unknown submit outcome keeps it.
 */
import { randomUUID } from "node:crypto";
import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { HorizonTransactionStatus } from "../stellar/transactions.ts";
import { EscrowServiceError } from "./escrow.ts";

export type EscrowOperationName =
  | "deployEscrow"
  | "fundEscrow"
  | "release"
  | "cancel"
  | "claimAccept"
  | "mediation"
  | "dispute";

/**
 * Steps (transaction kinds) an operation can safely skip when they already landed.
 * - fundEscrow: finishes its DB writes from the landed hash alone.
 * - release / cancel: a landed approveMilestone is skipped. A landed releaseFunds
 *   is deliberately absent: the payout may already have been requested, and
 *   repeating it could pay twice, so it needs reconciliation.
 * - claimAccept / mediation: the dispute may already be open on-chain. A landed
 *   resolveDispute is deliberately absent: its payouts depend on a balance that
 *   is gone once it landed, so it needs reconciliation.
 * Any other landed step needs reconciliation.
 */
const RESUMABLE_STEPS: Partial<Record<EscrowOperationName, ReadonlySet<string>>> = {
  fundEscrow: new Set(["fundEscrow"]),
  release: new Set(["approveMilestone"]),
  cancel: new Set(["approveMilestone"]),
  claimAccept: new Set(["startDispute"]),
  mediation: new Set(["startDispute"]),
};

/** Steps that are followed by a second transaction in the same operation. */
const FIRST_OF_TWO_STEPS: ReadonlySet<string> = new Set(["approveMilestone", "startDispute"]);

/**
 * Statuses that prove an earlier claim's DB transition already committed even
 * though clearing the claim (`complete()`) failed afterwards.
 */
const ALREADY_COMMITTED_STATUSES: Partial<Record<string, ReadonlySet<DepositStatus>>> = {
  fundEscrow: new Set<DepositStatus>([
    "FUNDED",
    "CHECKED_IN",
    "CHECKOUT_REVIEW",
    "CLAIM_PROPOSED",
    "DISPUTE_OPEN",
    "RELEASED",
    "RESOLVED_SPLIT",
    "CANCELLED",
  ]),
  dispute: new Set<DepositStatus>(["DISPUTE_OPEN", "RESOLVED_SPLIT"]),
};

export const ESCROW_OPERATION_STALE_MS = 15 * 60_000;

export interface EscrowOperationClaimRow {
  id: string;
  status?: DepositStatus;
  escrowRecord?: { id: string } | null;
  escrowOperation?: string | null;
  escrowOperationStartedAt?: Date | null;
  /** Latest signed hash. */
  escrowOperationTxHash?: string | null;
  /** JSON object `{ [step]: hash }` with the signed hash of every step of the claim. */
  escrowOperationSteps?: string | null;
  escrowOperationToken?: string | null;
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
  /** Steps (transaction kinds, e.g. "approveMilestone") of a previous attempt that landed: skip them. */
  landedSteps: ReadonlyMap<string, string>;
  /** Store the signed hash of `step` right before submitting it. Defaults to the operation's name. */
  recordTx(txHash: string, step?: string): Promise<void>;
  /**
   * Marks the point where the envelope may reach the network. From here on a
   * failure keeps the claim: only Horizon can settle the outcome.
   */
  markSubmitting(): Promise<void>;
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

function claimTakenOver(): EscrowServiceError {
  return new EscrowServiceError(
    "The escrow operation claim was taken over by another attempt; this attempt stopped before submitting.",
    409,
  );
}

/** Recorded step hashes of a held claim. Claims that predate per-step hashes only have the latest one. */
function heldSteps(held: EscrowOperationClaimRow): Map<string, string> {
  const steps = new Map<string, string>();
  if (held.escrowOperationSteps) {
    try {
      const parsed: unknown = JSON.parse(held.escrowOperationSteps);
      if (typeof parsed === "object" && parsed !== null) {
        for (const [step, hash] of Object.entries(parsed)) if (typeof hash === "string") steps.set(step, hash);
      }
    } catch {
      // Unreadable: fall back to the latest hash below.
    }
  }
  const latest = held.escrowOperationTxHash;
  if (latest && ![...steps.values()].includes(latest)) steps.set(held.escrowOperation ?? "unknown", latest);
  return steps;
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
  // Fences every write this claim makes: an attempt that was taken over cannot
  // clear or overwrite a newer claim with the same operation name.
  const token = randomUUID();
  const guard = {
    status: { in: [...input.allowedStatuses] },
    ...(input.requireNoEscrowRecord ? { escrowRecord: { is: null } } : {}),
  };

  const landedSteps = new Map<string, string>();
  let acquired =
    (
      await db.depositRequest.updateMany({
        where: { id, escrowOperation: null, ...guard },
        data: {
          escrowOperation: input.operation,
          escrowOperationStartedAt: now,
          escrowOperationTxHash: null,
          escrowOperationSteps: null,
          escrowOperationToken: token,
        },
      })
    ).count === 1;

  if (!acquired) {
    const held = input.deposit;
    // The snapshot predates someone else's claim, or the status moved on.
    if (!held.escrowOperation || !held.escrowOperationStartedAt) throw inProgress(null);
    const ageMs = now.getTime() - held.escrowOperationStartedAt.getTime();
    const heldAlreadyCommitted =
      (held.status !== undefined &&
        ALREADY_COMMITTED_STATUSES[held.escrowOperation]?.has(held.status) === true) ||
      (held.escrowOperation === "deployEscrow" && Boolean(held.escrowRecord));
    const steps = heldAlreadyCommitted ? new Map<string, string>() : heldSteps(held);

    if (steps.size === 0) {
      if (!heldAlreadyCommitted && ageMs < staleAfterMs) throw inProgress(held.escrowOperation);
    } else {
      const lookup = deps.txStatus ?? defaultTxStatus;
      const checked = await Promise.all(
        [...steps].map(async ([step, hash]) => ({ step, hash, status: await lookup(hash) })),
      );
      // A hash Horizon cannot see yet may still land: wait before touching anything.
      if (ageMs < staleAfterMs && checked.some((c) => c.status === "NOT_FOUND")) {
        throw inProgress(held.escrowOperation);
      }
      for (const c of checked) if (c.status === "SUCCESS") landedSteps.set(c.step, c.hash);
      const resumable = RESUMABLE_STEPS[input.operation];
      const blocking = [...landedSteps].find(([step]) => {
        if (held.escrowOperation === input.operation) return !resumable?.has(step);
        // A landed `startDispute` from `dispute` leaves the escrow open for mediation/claimAccept.
        if (held.escrowOperation === "dispute" && step === "startDispute" && resumable?.has(step)) {
          return false;
        }
        return true;
      });
      if (blocking) {
        throw new EscrowServiceError(
          `Escrow operation ${held.escrowOperation} already landed on-chain (${blocking[0]} tx ${blocking[1]}) but was not recorded; reconciliation required.`,
          409,
        );
      }
      // A landed first step of a two-transaction flow means a fresh claim may
      // still be signing its second step: never take it over inside the window.
      if (ageMs < staleAfterMs && [...landedSteps.keys()].some((step) => FIRST_OF_TWO_STEPS.has(step))) {
        throw inProgress(held.escrowOperation);
      }
    }
    const lastLanded = [...landedSteps.values()].pop() ?? null;

    // Take over only the exact claim we inspected (compare-and-swap on its start
    // time and token). The token closes the same-millisecond collision window.
    acquired =
      (
        await db.depositRequest.updateMany({
          where: {
            id,
            escrowOperation: held.escrowOperation,
            escrowOperationStartedAt: held.escrowOperationStartedAt,
            escrowOperationToken: held.escrowOperationToken ?? null,
            // Also fence on the step map we inspected, so a step recorded after
            // our snapshot makes the takeover fail instead of being overwritten.
            escrowOperationSteps: held.escrowOperationSteps ?? null,
            ...guard,
          },
          data: {
            escrowOperation: input.operation,
            escrowOperationStartedAt: now,
            escrowOperationToken: token,
            // Steps that landed stay recorded; everything else starts over.
            escrowOperationTxHash: lastLanded,
            escrowOperationSteps: landedSteps.size > 0 ? JSON.stringify(Object.fromEntries(landedSteps)) : null,
          },
        })
      ).count === 1;
    if (!acquired) throw inProgress(held.escrowOperation);
  }

  const recoveredTxHash = input.operation === "fundEscrow" ? (landedSteps.get("fundEscrow") ?? null) : null;
  // This attempt's own step hashes, carried over from the steps that already landed.
  const steps = new Map(landedSteps);
  let signed = landedSteps.size > 0;
  // A landed step means the chain moved: only Horizon can settle the rest, so keep the claim on failure.
  let submitted = landedSteps.size > 0;
  // Every write is fenced on this claim's token, so a stale attempt is a no-op.
  const fence = () => ({
    id,
    escrowOperation: input.operation,
    escrowOperationToken: token,
  });
  const release = () =>
    db.depositRequest.updateMany({
      where: fence(),
      data: {
        escrowOperation: null,
        escrowOperationStartedAt: null,
        escrowOperationTxHash: null,
        escrowOperationSteps: null,
        escrowOperationToken: null,
      },
    });

  return {
    recoveredTxHash,
    landedSteps,
    async recordTx(txHash, step = input.operation) {
      const next = new Map(steps).set(step, txHash);
      const result = await db.depositRequest.updateMany({
        where: fence(),
        data: {
          escrowOperationTxHash: txHash,
          escrowOperationSteps: JSON.stringify(Object.fromEntries(next)),
        },
      });
      // Never let a stale attempt overwrite the newer claim's hash or keep going.
      if (result.count !== 1) throw claimTakenOver();
      steps.set(step, txHash);
      signed = true;
    },
    async markSubmitting() {
      // executeEscrowTx records the signed hash before this point; without it a
      // submit could not be reconciled by hash.
      if (!signed) throw new Error("markSubmitting called before the signed hash was recorded.");
      submitted = true;
    },
    async complete() {
      await release();
    },
    async abandon() {
      // Nothing reached the network: safe to let the next attempt start now.
      // Once a submit may have happened, only Horizon can settle the outcome.
      if (!submitted) await release();
    },
  };
}

/**
 * Runs `work` under a claim for operations that cannot be finished from a
 * landed hash alone (release, cancel, claim acceptance, mediation, dispute).
 * `work` receives `recordTx` (pass as `onSigned` to every escrow transaction),
 * `markSubmitting` (pass as `onSubmit` so a pre-submit failure releases the
 * claim at once) and `landedSteps` (steps a previous attempt already landed;
 * the work must not submit them again).
 */
export async function withEscrowOperation<T>(
  db: EscrowOperationStore,
  input: Parameters<typeof claimEscrowOperation>[1],
  deps: EscrowOperationDeps | undefined,
  work: (
    recordTx: (txHash: string, step?: string) => Promise<void>,
    markSubmitting: () => Promise<void>,
    landedSteps: ReadonlyMap<string, string>,
  ) => Promise<T>,
): Promise<T> {
  const claim = await claimEscrowOperation(db, input, deps);
  try {
    const result = await work(claim.recordTx, claim.markSubmitting, claim.landedSteps);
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
