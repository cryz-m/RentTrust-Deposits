import {
  REQUIRED_PROPERTY_DOCUMENT_TYPES,
  SWORN_DECLARATION_VERSION,
  type OnboardingPropertySnapshot,
} from "../../lib/property-onboarding.ts";

/**
 * Build a property snapshot that satisfies the minimum host onboarding gate.
 * Tests may override individual fields to exercise blocked states.
 */
export function completeOnboarding(
  overrides: Partial<OnboardingPropertySnapshot> = {},
): OnboardingPropertySnapshot {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    ictVerificationStatus: "PENDING",
    swornDeclarationAcceptedAt: now,
    swornDeclarationVersion: SWORN_DECLARATION_VERSION,
    documents: REQUIRED_PROPERTY_DOCUMENT_TYPES.map((type) => ({
      type,
      status: "SUBMITTED",
      documentNumber: `${type}-2026-001`,
      documentUrl: `https://docs.example.com/${type.toLowerCase()}.pdf`,
      submittedAt: now,
    })),
    ...overrides,
  };
}
