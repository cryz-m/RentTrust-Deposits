import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import { approveAndReleaseDeposit, type ReleaseDepositInput } from "../deposits/release.ts";
import { captureServerError, logStructured } from "../observability/logger.ts";

const ELIGIBLE_STATUSES: DepositStatus[] = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"];
const OPEN_CLAIM_STATUSES = ["PROPOSED", "DISPUTED"] as const;
const ADVISORY_LOCK_KEY = 918273645;
const activeDepositLocks = new Set<string>();
let cronInProgress = false;

export interface AutoReleaseCronInput {
  now?: Date;
  limit?: number;
}

export interface AutoReleaseError {
  depositId: string;
  message: string;
}

export interface AutoReleaseCronResult {
  processed: number;
  releasedIds: string[];
  skippedIds: string[];
  errors: AutoReleaseError[];
}

export interface AutoReleaseCronDeps {
  db?: {
    depositRequest: {
      findMany(args: {
        where: {
          status: { in: DepositStatus[] };
          reviewDeadlineAt: { lte: Date };
          claimsDisputes: { none: { status: { in: Array<"PROPOSED" | "DISPUTED"> } } };
        };
        orderBy: { reviewDeadlineAt: "asc" };
        take: number;
        select: { id: true };
      }): Promise<Array<{ id: string }>>;
    };
    $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  releaseDeposit?: (input: ReleaseDepositInput) => Promise<unknown>;
}

async function tryAdvisoryLock(db: NonNullable<AutoReleaseCronDeps["db"]>): Promise<{ acquired: boolean; lockedByOther: boolean }> {
  if (typeof db.$queryRaw !== "function") return { acquired: false, lockedByOther: false };
  try {
    const rows = (await db.$queryRaw`SELECT pg_try_advisory_lock(${ADVISORY_LOCK_KEY}) AS locked`) as Array<{ locked?: boolean }>;
    if (Array.isArray(rows) && rows[0]?.locked === false) return { acquired: false, lockedByOther: true };
    return { acquired: Boolean(Array.isArray(rows) && rows[0]?.locked), lockedByOther: false };
  } catch {
    return { acquired: false, lockedByOther: false };
  }
}

export async function runAutoReleaseCron(
  { now = new Date(), limit = 50 }: AutoReleaseCronInput = {},
  deps?: AutoReleaseCronDeps,
): Promise<AutoReleaseCronResult> {
  if (cronInProgress) return { processed: 0, releasedIds: [], skippedIds: [], errors: [] };
  cronInProgress = true;

  const releasedIds: string[] = [];
  const skippedIds: string[] = [];
  const errors: AutoReleaseError[] = [];
  let db: NonNullable<AutoReleaseCronDeps["db"]> | undefined;
  let advisoryAcquired = false;

  try {
    db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<AutoReleaseCronDeps["db"]>);
    const releaseDeposit = deps?.releaseDeposit ?? approveAndReleaseDeposit;

    const lockState = await tryAdvisoryLock(db);
    if (lockState.lockedByOther) return { processed: 0, releasedIds, skippedIds, errors };
    advisoryAcquired = lockState.acquired;

    const candidates = await db.depositRequest.findMany({
      where: {
        status: { in: ELIGIBLE_STATUSES },
        reviewDeadlineAt: { lte: now },
        claimsDisputes: { none: { status: { in: [...OPEN_CLAIM_STATUSES] } } },
      },
      orderBy: { reviewDeadlineAt: "asc" },
      take: limit,
      select: { id: true },
    });

    for (const deposit of candidates) {
      if (activeDepositLocks.has(deposit.id)) {
        skippedIds.push(deposit.id);
        continue;
      }
      activeDepositLocks.add(deposit.id);
      try {
        await releaseDeposit({
          depositRequestId: deposit.id,
          actorId: "SYSTEM_CRON",
          actorRole: "ADMIN_MEDIATOR",
          isAutoRelease: true,
          reason: "Auto-release timeout (positive silence)",
        });
        releasedIds.push(deposit.id);
      } catch (error) {
        errors.push({ depositId: deposit.id, message: error instanceof Error ? error.message : String(error) });
        await captureServerError(error, { job: "auto-release", depositId: deposit.id });
      } finally {
        activeDepositLocks.delete(deposit.id);
      }
    }

    logStructured("info", "cron_auto_release_completed", {
      processed: candidates.length,
      releasedCount: releasedIds.length,
      skippedCount: skippedIds.length,
      errorCount: errors.length,
    });
    return { processed: candidates.length, releasedIds, skippedIds, errors };
  } finally {
    if (advisoryAcquired && typeof db?.$queryRaw === "function") {
      await db.$queryRaw`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`.catch(() => undefined);
    }
    cronInProgress = false;
  }
}
