export const STAY_MS_PER_DAY = 86_400_000;
export const LONG_STAY_REVIEW_MIN_DAYS = 30;
export const LONG_STAY_MAX_DAYS = 365;

export type StayClassification = "SHORT_TERM" | "LONG_STAY_REVIEW" | "BLOCKED";

export interface StayPolicyResult {
  days: number;
  classification: StayClassification;
  reviewRequired: boolean;
  blocked: boolean;
  message: string | null;
}

const toDate = (value: Date | string): Date => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid stay date.");
  return date;
};

/**
 * Classify a stay under the Costa Rica short-term lodging rules.
 *
 * Stays shorter than 30 days are treated as tourist lodging. Stays from 30
 * through 365 days require a manual long-stay review. Anything longer than 365
 * days is blocked because it falls under Ley 7527 residential lease rules.
 */
export function classifyStayLength(checkInAt: Date | string, checkoutAt: Date | string): StayPolicyResult {
  const start = toDate(checkInAt);
  const end = toDate(checkoutAt);
  const diffMs = end.getTime() - start.getTime();
  if (diffMs <= 0) throw new RangeError("Check-out must be after check-in.");

  const days = Math.ceil(diffMs / STAY_MS_PER_DAY);
  if (days > LONG_STAY_MAX_DAYS) {
    return {
      days,
      classification: "BLOCKED",
      reviewRequired: false,
      blocked: true,
      message:
        "No se puede generar el depósito: las estadías mayores a 365 días están bloqueadas bajo la Ley 7527 (arrendamiento residencial).",
    };
  }
  if (days >= LONG_STAY_REVIEW_MIN_DAYS) {
    return {
      days,
      classification: "LONG_STAY_REVIEW",
      reviewRequired: true,
      blocked: false,
      message:
        "La estadía dura entre 30 y 365 días y requiere revisión manual antes de fondear el depósito.",
    };
  }
  return { days, classification: "SHORT_TERM", reviewRequired: false, blocked: false, message: null };
}
