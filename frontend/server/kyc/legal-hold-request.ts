export interface KycLegalHoldBody {
  legalHold: boolean;
  reason: unknown;
}

/**
 * Parses the admin legal-hold payload. `legalHold` must be a real JSON boolean:
 * a missing, string, or numeric value is a client error instead of a silent
 * `false` that would release an existing hold.
 */
export function parseKycLegalHoldBody(body: unknown): KycLegalHoldBody | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const { legalHold, reason } = body as { legalHold?: unknown; reason?: unknown };
  if (typeof legalHold !== "boolean") return null;
  return { legalHold, reason };
}
