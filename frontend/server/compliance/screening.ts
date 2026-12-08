export const SANCTIONS_SCREENING_STATUSES = ["CLEAR", "PENDING", "BLOCKED", "ERROR"] as const;
export type SanctionsScreeningStatus = (typeof SANCTIONS_SCREENING_STATUSES)[number];

export interface SanctionsScreeningSubject {
  depositRequestId: string;
  hostId?: string;
  hostName?: string | null;
  hostEmail?: string;
  guestId?: string | null;
  guestName?: string | null;
  guestEmail?: string | null;
  amount?: number;
  currency?: string;
}

export interface SanctionsScreeningProviderResult {
  status: SanctionsScreeningStatus;
  referenceId?: string | null;
  matches?: unknown;
  reason?: string | null;
}

export interface SanctionsScreeningResult {
  status: SanctionsScreeningStatus;
  provider: string;
  checkedAt: Date;
  referenceId: string | null;
  matches: unknown;
  reason: string | null;
}

export interface SanctionsScreeningProvider {
  readonly name: string;
  screen(
    subject: SanctionsScreeningSubject,
  ): SanctionsScreeningProviderResult | Promise<SanctionsScreeningProviderResult>;
}

export interface ScreenDepositForReleaseDeps {
  /**
   * Explicit provider injection for tests or a future real integration. Passing
   * `null` simulates an unconfigured provider.
   */
  provider?: SanctionsScreeningProvider | null;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

const PRODUCTION_ENV_NAMES = new Set(["production", "prod", "mainnet"]);
const NON_PRODUCTION_ENV_NAMES = new Set([
  "development",
  "dev",
  "local",
  "test",
  "staging",
  "preview",
]);

const normalizeEnvName = (value: string | undefined): string => (value ?? "").trim().toLowerCase();

/**
 * The effective environment name. `APP_ENV` only wins when it is a recognized
 * name; an empty, whitespace-only or misspelled value falls back to
 * `NODE_ENV`. Production aliases (`prod`, `mainnet`) collapse to
 * `"production"` so this string and `isProductionEnvironment` cannot disagree.
 */
export function getNormalizedEnvironmentName(
  env: Record<string, string | undefined> = process.env,
): string {
  const appEnvironment = normalizeEnvName(env.APP_ENV);
  const recognized =
    PRODUCTION_ENV_NAMES.has(appEnvironment) || NON_PRODUCTION_ENV_NAMES.has(appEnvironment);
  const resolved = recognized ? appEnvironment : normalizeEnvName(env.NODE_ENV) || "development";
  return PRODUCTION_ENV_NAMES.has(resolved) ? "production" : resolved;
}

/**
 * Whether this process runs as production. `APP_ENV` is an operator override,
 * but only for values it recognizes: an empty, whitespace-only or misspelled
 * `APP_ENV` (`prodution`) must not turn production mode off, so it falls back
 * to `NODE_ENV`, which every deployed build sets to `production`.
 */
export function isProductionEnvironment(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return PRODUCTION_ENV_NAMES.has(getNormalizedEnvironmentName(env));
}

/**
 * Whether real funds can move: production, or any build pointed at Stellar
 * MAINNET. A MAINNET build labelled `APP_ENV=staging` must still get the
 * production guards, so guards and rail checks use this instead of
 * `isProductionEnvironment` alone.
 */
export function isProductionOrMainnet(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    isProductionEnvironment(env) ||
    env.NEXT_PUBLIC_STELLAR_NETWORK?.trim().toUpperCase() === "MAINNET"
  );
}

/**
 * Manual provider for environments where an operator reviews every release.
 * It deliberately returns PENDING so auto-release stays blocked until a real
 * provider or a manual clearance workflow is wired in.
 */
export function createManualSanctionsScreeningProvider(): SanctionsScreeningProvider {
  return {
    name: "manual",
    screen: () => ({
      status: "PENDING",
      reason: "Manual sanctions review required before release.",
    }),
  };
}

/**
 * No-op provider for development and tests only. It is rejected in production
 * so a missing real provider cannot silently clear releases.
 */
export function createNoopSanctionsScreeningProvider(): SanctionsScreeningProvider {
  return {
    name: "noop",
    screen: () => ({
      status: "CLEAR",
      reason: "No-op sanctions provider (development/test only).",
    }),
  };
}

function unsupportedProviderResult(
  provider: string,
  reason: string,
  checkedAt: Date,
): SanctionsScreeningResult {
  return { status: "ERROR", provider, checkedAt, referenceId: null, matches: null, reason };
}

/**
 * Screens a deposit before release. Any status other than CLEAR must block
 * release; provider errors are converted to ERROR instead of being swallowed.
 */
export async function screenDepositForRelease(
  subject: SanctionsScreeningSubject,
  deps?: ScreenDepositForReleaseDeps,
): Promise<SanctionsScreeningResult> {
  const checkedAt = deps?.now?.() ?? new Date();
  const depositRequestId = subject.depositRequestId?.trim();
  if (!depositRequestId) {
    return unsupportedProviderResult(
      "validation",
      "depositRequestId is required for sanctions screening.",
      checkedAt,
    );
  }

  const env = deps?.env ?? process.env;
  const production = isProductionEnvironment(env);
  const hasInjectedProvider = deps !== undefined && "provider" in deps;

  if (hasInjectedProvider && !deps?.provider) {
    return unsupportedProviderResult(
      "unconfigured",
      "No sanctions screening provider configured; release blocked.",
      checkedAt,
    );
  }

  let provider: SanctionsScreeningProvider | null = hasInjectedProvider
    ? (deps?.provider ?? null)
    : null;

  if (!provider) {
    const configuredName = env.SANCTIONS_SCREENING_PROVIDER?.trim().toLowerCase() || null;

    if (!configuredName) {
      if (production) {
        return unsupportedProviderResult(
          "unconfigured",
          "No sanctions screening provider configured; release blocked in production.",
          checkedAt,
        );
      }
      return {
        status: "CLEAR",
        provider: "noop",
        checkedAt,
        referenceId: null,
        matches: null,
        reason: "No sanctions screening provider configured; dev/test no-op.",
      };
    }

    if (configuredName === "manual") {
      provider = createManualSanctionsScreeningProvider();
    } else if (configuredName === "noop") {
      if (production) {
        return unsupportedProviderResult(
          "noop",
          "The no-op sanctions provider is not allowed in production.",
          checkedAt,
        );
      }
      provider = createNoopSanctionsScreeningProvider();
    } else {
      return unsupportedProviderResult(
        configuredName,
        `Unsupported sanctions screening provider: ${configuredName}.`,
        checkedAt,
      );
    }
  }

  try {
    const result = await provider.screen({ ...subject, depositRequestId });
    const validStatus =
      typeof result.status === "string" &&
      SANCTIONS_SCREENING_STATUSES.includes(result.status as SanctionsScreeningStatus);

    return {
      status: validStatus ? result.status : "ERROR",
      provider: provider.name,
      checkedAt,
      referenceId: result.referenceId ?? null,
      matches: result.matches ?? null,
      reason: validStatus
        ? (result.reason ?? null)
        : "Screening provider returned an invalid status.",
    };
  } catch (error) {
    return unsupportedProviderResult(
      provider.name,
      error instanceof Error ? error.message : "Sanctions screening provider failed.",
      checkedAt,
    );
  }
}
