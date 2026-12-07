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
  return {
    // Outside production, simulated integrations are expected and not "degraded".
    status: modes.production && missingConfiguration.length > 0 ? "degraded" : "ok",
    service: "renttrust-deposits",
    environment: modes.environment,
    stellarNetwork: modes.stellarNetwork,
    timestamp: now.toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    modes,
    missingConfiguration,
  };
}
