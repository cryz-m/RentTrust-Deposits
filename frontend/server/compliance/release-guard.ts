/**
 * Single gate in front of every path that moves escrowed funds.
 *
 * `approveAndReleaseDeposit` historically owned the kill-switch and active-hold
 * checks. Cancellation, claim acceptance and mediation release funds through the
 * lower-level escrow helpers and used to bypass them. This module owns the check
 * so each operation reaches it with the same semantics:
 * - kill switch => 423, `DEPOSIT_RELEASE_BLOCKED_KILL_SWITCH`;
 * - active hold => 409, `DEPOSIT_RELEASE_BLOCKED_BY_HOLD`;
 * - audit failure => throw before any transaction is signed or sent.
 */
import {
  COMPLIANCE_AUDIT_EVENTS,
  recordComplianceAudit,
  safeAuditReason,
  type ComplianceAuditActorRole,
  type ComplianceAuditStore,
} from "./audit.ts";
import {
  COMPLIANCE_KILL_SWITCH_MESSAGE,
  isComplianceKillSwitchEnabled,
} from "./controls.ts";
import {
  listActiveHolds,
  type DepositHoldRecord,
  type DepositHoldStore,
} from "./holds.ts";
import { logStructured } from "../observability/logger.ts";
import { EscrowServiceError } from "../deposits/escrow.ts";

export const RELEASE_OPERATIONS = [
  "manual-release",
  "auto-release",
  "cancel",
  "claim-accept",
  "mediation",
] as const;

export type ReleaseOperation = (typeof RELEASE_OPERATIONS)[number];

export interface AssertReleaseAllowedInput {
  depositRequestId: string;
  actorId?: string | null;
  actorRole?: ComplianceAuditActorRole | null;
  operation: ReleaseOperation;
  reason?: string | null;
  isAutoRelease?: boolean;
}

/** Structural Prisma subset the guard needs: active holds plus the audit trail. */
export interface ReleaseGuardStore extends ComplianceAuditStore {
  depositHold: Pick<DepositHoldStore["depositHold"], "findMany">;
}

export interface ReleaseGuardDeps {
  db?: ReleaseGuardStore;
  listActiveHolds?: (depositRequestId: string) => Promise<DepositHoldRecord[]>;
  isComplianceKillSwitchEnabled?: () => boolean;
}

async function resolveDb(deps?: ReleaseGuardDeps): Promise<ReleaseGuardStore> {
  if (deps?.db) return deps.db;
  const { prisma } = await import("@/server/db");
  return prisma as unknown as ReleaseGuardStore;
}

/**
 * Throws unless a release may proceed. Callers must invoke this before resolving
 * or signing any escrow transaction, so a blocked path never moves funds.
 */
export async function assertReleaseAllowed(
  input: AssertReleaseAllowedInput,
  deps?: ReleaseGuardDeps,
): Promise<void> {
  const depositRequestId = input.depositRequestId.trim();
  if (!depositRequestId) throw new EscrowServiceError("Deposit request id is required.", 400);

  const isAutoRelease = input.isAutoRelease === true;
  const actorId = isAutoRelease ? null : (input.actorId ?? null);
  const actorRole = isAutoRelease ? null : (input.actorRole ?? null);
  const actorLabel = isAutoRelease ? "SYSTEM_CRON" : null;
  const db = await resolveDb(deps);
  const killSwitchEnabled =
    deps?.isComplianceKillSwitchEnabled ?? (() => isComplianceKillSwitchEnabled());

  if (killSwitchEnabled()) {
    await recordComplianceAudit(db, {
      depositRequestId,
      actorId,
      actorRole,
      eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_KILL_SWITCH,
      metadata: {
        reason: safeAuditReason(COMPLIANCE_KILL_SWITCH_MESSAGE),
        operation: input.operation,
        isAutoRelease,
        actorLabel,
      },
    });
    logStructured("warn", "deposit_release_blocked_kill_switch", {
      depositId: depositRequestId,
      operation: input.operation,
      isAutoRelease,
    });
    throw new EscrowServiceError(COMPLIANCE_KILL_SWITCH_MESSAGE, 423);
  }

  const listHolds =
    deps?.listActiveHolds ??
    ((requestId: string) =>
      listActiveHolds(requestId, { db: db as unknown as DepositHoldStore }));
  const activeHolds = await listHolds(depositRequestId);

  if (activeHolds.length > 0) {
    const holdIds = activeHolds.map((hold) => hold.id);
    const holdTypes = [...new Set(activeHolds.map((hold) => hold.type))];
    await recordComplianceAudit(db, {
      depositRequestId,
      actorId,
      actorRole,
      eventType: COMPLIANCE_AUDIT_EVENTS.RELEASE_BLOCKED_BY_HOLD,
      metadata: {
        reason: safeAuditReason(input.reason) ?? "Active compliance hold blocks release.",
        holdIds,
        holdTypes,
        operation: input.operation,
        isAutoRelease,
        actorLabel,
      },
    });
    logStructured("warn", "deposit_release_blocked_by_hold", {
      depositId: depositRequestId,
      operation: input.operation,
      holdIds,
      holdTypes,
      isAutoRelease,
    });
    throw new EscrowServiceError(`Release blocked by active ${holdTypes.join(", ")} hold.`, 409);
  }
}
