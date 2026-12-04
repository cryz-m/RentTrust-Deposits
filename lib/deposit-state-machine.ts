export const DEPOSIT_STATUSES = [
  "DRAFT",
  "PENDING_FUND",
  "FUNDED",
  "CHECKED_IN",
  "CHECKOUT_REVIEW",
  "CLAIM_PROPOSED",
  "DISPUTE_OPEN",
  "RELEASED",
  "RESOLVED_SPLIT",
  "CANCELLED",
] as const;

export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

export const TERMINAL_DEPOSIT_STATUSES: readonly DepositStatus[] = [
  "RELEASED",
  "RESOLVED_SPLIT",
  "CANCELLED",
];

/**
 * Allowed state transitions for a security deposit lifecycle.
 * Terminal states (RELEASED, RESOLVED_SPLIT, CANCELLED) have no outgoing transitions.
 */
export const DEPOSIT_TRANSITIONS: Record<DepositStatus, readonly DepositStatus[]> = {
  DRAFT: ["PENDING_FUND", "CANCELLED"],
  PENDING_FUND: ["FUNDED", "CANCELLED"],
  FUNDED: ["CHECKED_IN", "CANCELLED", "RELEASED"],
  CHECKED_IN: ["CHECKOUT_REVIEW", "RELEASED"],
  CHECKOUT_REVIEW: ["CLAIM_PROPOSED", "RELEASED"],
  CLAIM_PROPOSED: ["DISPUTE_OPEN", "RESOLVED_SPLIT", "RELEASED"],
  DISPUTE_OPEN: ["RESOLVED_SPLIT", "RELEASED"],
  RELEASED: [],
  RESOLVED_SPLIT: [],
  CANCELLED: [],
};

export class InvalidDepositTransitionError extends Error {
  readonly fromStatus: DepositStatus;
  readonly toStatus: DepositStatus;
  readonly allowedStatuses: readonly DepositStatus[];

  constructor(fromStatus: DepositStatus, toStatus: DepositStatus) {
    const allowedStatuses = DEPOSIT_TRANSITIONS[fromStatus];
    const allowedLabel =
      allowedStatuses.length > 0 ? allowedStatuses.join(", ") : "none (terminal)";
    super(
      `Invalid deposit status transition from ${fromStatus} to ${toStatus}. Allowed: ${allowedLabel}.`,
    );
    this.name = "InvalidDepositTransitionError";
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
    this.allowedStatuses = allowedStatuses;
  }
}

export function isTerminalDepositStatus(status: DepositStatus): boolean {
  return TERMINAL_DEPOSIT_STATUSES.includes(status);
}

export function getAllowedDepositTransitions(from: DepositStatus): readonly DepositStatus[] {
  return DEPOSIT_TRANSITIONS[from];
}

export function canTransitionDepositStatus(from: DepositStatus, to: DepositStatus): boolean {
  if (from === to) {
    return false;
  }
  return DEPOSIT_TRANSITIONS[from].includes(to);
}

export function assertDepositTransition(from: DepositStatus, to: DepositStatus): void {
  if (!canTransitionDepositStatus(from, to)) {
    throw new InvalidDepositTransitionError(from, to);
  }
}
