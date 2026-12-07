/**
 * Compliance audit helpers.
 *
 * Audit metadata is deliberately narrow: it records the decision, actor and
 * reason, but never the raw screening payload (matches, names, emails, document
 * numbers) or hold metadata supplied by a screening provider.
 */
export const COMPLIANCE_AUDIT_EVENTS = {
  HOLD_PLACED: "DEPOSIT_HOLD_PLACED",
  HOLD_RELEASE_REQUESTED: "DEPOSIT_HOLD_RELEASE_REQUESTED",
  HOLD_RELEASED: "DEPOSIT_HOLD_RELEASED",
  HOLD_RELEASE_BLOCKED: "DEPOSIT_HOLD_RELEASE_BLOCKED",
  RELEASE_BLOCKED_BY_HOLD: "DEPOSIT_RELEASE_BLOCKED_BY_HOLD",
  RELEASE_BLOCKED_KILL_SWITCH: "DEPOSIT_RELEASE_BLOCKED_KILL_SWITCH",
  SCREENING_EVALUATED: "SANCTIONS_SCREENING_EVALUATED",
} as const;

export type ComplianceAuditEventType =
  (typeof COMPLIANCE_AUDIT_EVENTS)[keyof typeof COMPLIANCE_AUDIT_EVENTS];

export type ComplianceAuditActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";

export interface ComplianceAuditEventData {
  depositRequestId: string | null;
  actorId: string | null;
  actorRole: ComplianceAuditActorRole | null;
  eventType: string;
  metadata?: Record<string, unknown> | null;
  // Allows lifecycle events (fromStatus/toStatus) to share the same structural
  // audit store without widening production metadata handling.
  [key: string]: unknown;
}

export interface ComplianceAuditStore {
  auditEvent: {
    create(args: { data: ComplianceAuditEventData }): Promise<unknown>;
  };
}

export interface ComplianceAuditSource {
  auditEvent?: ComplianceAuditStore["auditEvent"];
}

const MAX_AUDIT_REASON_LENGTH = 500;

/**
 * Normalizes an operator/provider reason before it is persisted in an audit
 * event. Empty reasons are stored as null instead of an empty string.
 */
export function safeAuditReason(
  reason: string | null | undefined,
  maxLength = MAX_AUDIT_REASON_LENGTH,
): string | null {
  const normalized = reason?.trim();
  if (!normalized) return null;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

export function requireComplianceAuditStore(
  source: ComplianceAuditSource | null | undefined,
): ComplianceAuditStore {
  if (!source?.auditEvent) {
    throw new Error("Compliance audit store is unavailable.");
  }
  return source as ComplianceAuditStore;
}

export async function recordComplianceAudit(
  source: ComplianceAuditSource | null | undefined,
  data: ComplianceAuditEventData,
): Promise<void> {
  const store = requireComplianceAuditStore(source);
  await store.auditEvent.create({
    data: {
      ...data,
      metadata: data.metadata ?? null,
    },
  });
}

export interface ScreeningAuditOutcome {
  status: string;
  provider: string;
  referenceId?: string | null;
  reason?: string | null;
  checkedAt?: Date;
}

/**
 * Projects a screening result into safe audit metadata. `matches`, subject
 * names and contact data are intentionally excluded.
 */
export function buildScreeningAuditMetadata(
  result: ScreeningAuditOutcome,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    screeningStatus: result.status,
    screeningProvider: result.provider,
    screeningReferenceId: result.referenceId ?? null,
    reason: safeAuditReason(result.reason),
    checkedAt: (result.checkedAt ?? new Date()).toISOString(),
    ...extra,
  };
}
