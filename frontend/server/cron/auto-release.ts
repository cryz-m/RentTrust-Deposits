import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import {
  COMPLIANCE_AUDIT_EVENTS,
  buildScreeningAuditMetadata,
  recordComplianceAudit,
  type ComplianceAuditEventData,
} from "../compliance/audit.ts";
import { COMPLIANCE_KILL_SWITCH_MESSAGE, isComplianceKillSwitchEnabled } from "../compliance/controls.ts";
import {
  listActiveHolds,
  type DepositHoldRecord,
  type DepositHoldStore,
} from "../compliance/holds.ts";
import {
  screenDepositForRelease,
  type SanctionsScreeningResult,
  type SanctionsScreeningSubject,
} from "../compliance/screening.ts";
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
  paused?: boolean;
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
    depositHold: {
      findMany(args: {
        where: { depositRequestId: string; status: "ACTIVE" };
        orderBy: { placedAt: "asc" | "desc" };
      }): Promise<DepositHoldRecord[]>;
    };
    auditEvent?: { create(args: { data: ComplianceAuditEventData }): Promise<unknown> };
    $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  compliance?: {
    listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
    screenDepositForRelease?: (
      subject: SanctionsScreeningSubject,
    ) => Promise<SanctionsScreeningResult>;
  };
  releaseDeposit?: (input: ReleaseDepositInput) => Promise<unknown>;
  isComplianceKillSwitchEnabled?: () => boolean;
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
    const killSwitchEnabled =
      deps?.isComplianceKillSwitchEnabled ?? (() => isComplianceKillSwitchEnabled());
    if (killSwitchEnabled()) {
      try {
        await recordComplianceAudit(db, {
          depositRequestId: null,
          actorId: null,
          actorRole: null,
          eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH,
          metadata: {
            reason: COMPLIANCE_KILL_SWITCH_MESSAGE,
            scope: "auto-release-cron",
          },
        });
      } catch (error) {
        logStructured("warn", "cron_auto_release_audit_failed", {
          job: "auto-release",
          reason: "KILL_SWITCH",
          auditError: error instanceof Error ? error.message : String(error),
        });
      }
      logStructured("warn", "cron_auto_release_paused", {
        job: "auto-release",
        reason: "COMPLIANCE_KILL_SWITCH",
      });
      return { processed: 0, releasedIds, skippedIds, errors, paused: true };
    }

    const releaseDeposit = deps?.releaseDeposit ?? approveAndReleaseDeposit;
    const listHolds =
      deps?.compliance?.listActiveHolds ??
      ((depositRequestId: string) =>
        listActiveHolds(depositRequestId, { db: db as unknown as DepositHoldStore }));
    const screenDeposit = deps?.compliance?.screenDepositForRelease ?? screenDepositForRelease;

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
        const activeHolds = await listHolds(deposit.id);
        if (activeHolds.length > 0) {
          skippedIds.push(deposit.id);
          const holdTypes = [...new Set(activeHolds.map((hold) => hold.type))];
          try {
            await recordComplianceAudit(db, {
              depositRequestId: deposit.id,
              actorId: null,
              actorRole: null,
              eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD,
              metadata: {
                reason: "Active compliance hold blocks auto-release.",
                holdIds: activeHolds.map((hold) => hold.id),
                holdTypes,
                isAutoRelease: true,
                actorLabel: "SYSTEM_CRON",
              },
            });
          } catch (auditError) {
            errors.push({
              depositId: deposit.id,
              message: `Compliance audit failed: ${auditError instanceof Error ? auditError.message : String(auditError)}`,
            });
            logStructured("warn", "cron_auto_release_audit_failed", {
              job: "auto-release",
              depositId: deposit.id,
              reason: "ACTIVE_HOLD",
            });
          }
          logStructured("warn", "cron_auto_release_skipped", {
            job: "auto-release",
            depositId: deposit.id,
            reason: "ACTIVE_HOLD",
            holdIds: activeHolds.map((hold) => hold.id),
            holdTypes,
          });
          continue;
        }

        let screening: SanctionsScreeningResult;
        try {
          screening = await screenDeposit({ depositRequestId: deposit.id });
        } catch (error) {
          skippedIds.push(deposit.id);
          try {
            await recordComplianceAudit(db, {
              depositRequestId: deposit.id,
              actorId: null,
              actorRole: null,
              eventType: COMPLIANCE_AUDIT_EVENTS.SCREENING_EVALUATED,
              metadata: buildScreeningAuditMetadata(
                {
                  status: "ERROR",
                  provider: "exception",
                  reason: "Screening provider call failed; release blocked.",
                },
                { actorLabel: "SYSTEM_CRON", decision: "BLOCK" },
              ),
            });
          } catch (auditError) {
            errors.push({
              depositId: deposit.id,
              message: `Compliance audit failed: ${auditError instanceof Error ? auditError.message : String(auditError)}`,
            });
          }
          logStructured("warn", "cron_auto_release_skipped", {
            job: "auto-release",
            depositId: deposit.id,
            reason: "SCREENING_ERROR",
            screeningError: error instanceof Error ? error.message : String(error),
          });
          continue;
        }

        try {
          await recordComplianceAudit(db, {
            depositRequestId: deposit.id,
            actorId: null,
            actorRole: null,
            eventType: COMPLIANCE_AUDIT_EVENTS.SCREENING_EVALUATED,
            metadata: buildScreeningAuditMetadata(screening, {
              actorLabel: "SYSTEM_CRON",
              decision: screening.status === "CLEAR" ? "ALLOW" : "BLOCK",
            }),
          });
        } catch (auditError) {
          skippedIds.push(deposit.id);
          errors.push({
            depositId: deposit.id,
            message: `Compliance audit failed: ${auditError instanceof Error ? auditError.message : String(auditError)}`,
          });
          logStructured("warn", "cron_auto_release_audit_failed", {
            job: "auto-release",
            depositId: deposit.id,
            reason: "SCREENING",
          });
          continue;
        }

        if (screening.status !== "CLEAR") {
          skippedIds.push(deposit.id);
          logStructured("warn", "cron_auto_release_skipped", {
            job: "auto-release",
            depositId: deposit.id,
            reason: `SCREENING_${screening.status}`,
            screeningProvider: screening.provider,
            screeningReferenceId: screening.referenceId,
            screeningReason: screening.reason,
          });
          continue;
        }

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
