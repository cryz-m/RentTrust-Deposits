import { isProductionOrMainnet } from "./compliance/screening.ts";
import {
  checkPlatformUsdcTrustline,
  findProductionConfigProblems,
  getRuntimeModes,
  type RuntimeModes,
  type TrustlineCheck,
} from "./config/runtime-config.ts";

export interface HealthStatus {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  stellarNetwork: string;
  timestamp: string;
  uptimeSeconds: number;
  /** Which integrations are live or simulated. Never contains secret values. */
  modes: RuntimeModes;
  /** True when nothing a production deployment requires is missing. */
  configured: boolean;
  /** Variable names and rules a production deployment would fail on. */
  missingConfiguration: string[];
  /** Platform fee address USDC trustline; only `getHealthReport` fills it in. */
  platformTrustline?: { checked: boolean; ok: boolean | null; reason: string | null };
}

export function getHealthStatus(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): HealthStatus {
  const modes = getRuntimeModes(env);
  const missingConfiguration = findProductionConfigProblems(env);
  // "not-configured" means the code refuses its dev fallback (deployed staging
  // included), so those integrations are unusable even though production is
  // false. Simulated modes are intentional outside production and stay "ok".
  const refusedFallbacks = [
    modes.trustlessWork === "not-configured" ? "trustlessWork" : null,
    modes.paymentRail === "not-configured" ? "paymentRail" : null,
    modes.embeddedWallet === "not-configured" ? "embeddedWallet" : null,
    modes.stellarSponsor === "not-configured" ? "stellarSponsor" : null,
    modes.platformKeys === "not-configured" ? "platformKeys" : null,
  ].filter((mode): mode is string => mode !== null);
  return {
    status:
      refusedFallbacks.length > 0 || (isProductionOrMainnet(env) && missingConfiguration.length > 0)
        ? "degraded"
        : "ok",
    service: "renttrust-deposits",
    environment: modes.environment,
    stellarNetwork: modes.stellarNetwork,
    timestamp: now.toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    modes,
    configured: missingConfiguration.length === 0,
    missingConfiguration,
  };
}

const TRUSTLINE_CACHE_MS = 30_000;
let trustlineCache: { key: string; at: number; result: TrustlineCheck } | null = null;

/**
 * `getHealthStatus` plus the platform USDC trustline, which needs Horizon.
 * The endpoint is public, so results are cached briefly to keep it from being
 * used to hammer Horizon. A definitive missing account/trustline degrades
 * health in production; a Horizon outage is reported but does not.
 */
export async function getHealthReport(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  fetchFn: typeof fetch = fetch,
): Promise<HealthStatus> {
  const health = getHealthStatus(env, now);
  const key = `${env.TRUSTLESS_WORK_PLATFORM_ADDRESS ?? ""}|${env.STELLAR_HORIZON_URL ?? ""}|${env.STELLAR_USDC_ASSET_ISSUER ?? ""}`;
  let result: TrustlineCheck;
  if (
    trustlineCache &&
    trustlineCache.key === key &&
    now.getTime() - trustlineCache.at < TRUSTLINE_CACHE_MS
  ) {
    result = trustlineCache.result;
  } else {
    result = await checkPlatformUsdcTrustline(env, fetchFn);
    if (result.ok || result.reason !== "HORIZON_UNAVAILABLE") {
      trustlineCache = { key, at: now.getTime(), result };
    }
  }
  const checked = result.ok || result.reason !== "ADDRESS_NOT_CONFIGURED";
  const definitiveFailure =
    !result.ok &&
    result.reason !== "HORIZON_UNAVAILABLE" &&
    result.reason !== "ADDRESS_NOT_CONFIGURED";
  return {
    ...health,
    status:
      health.status === "degraded" || (definitiveFailure && isProductionOrMainnet(env))
        ? "degraded"
        : "ok",
    platformTrustline: {
      checked,
      ok: checked ? result.ok : null,
      reason: result.ok ? null : result.reason,
    },
  };
}

/** Test hook: forget the cached trustline result. */
export function resetHealthCache(): void {
  trustlineCache = null;
}
