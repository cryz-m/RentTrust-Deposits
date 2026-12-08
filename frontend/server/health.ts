import { isProductionOrMainnet } from "./compliance/screening.ts";
import {
  findProductionConfigProblems,
  getRuntimeModes,
  type RuntimeModes,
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
  /** Variable names and rules a production deployment would fail on. */
  missingConfiguration: string[];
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
    missingConfiguration,
  };
}
