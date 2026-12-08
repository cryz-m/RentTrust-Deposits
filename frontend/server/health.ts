import { appConfig } from "../lib/env.ts";
import { assertDistinctPlatformRoles } from "./stellar/platform-keys.ts";
import {
  getEmbeddedWalletProvider,
  getUserWalletSigningMode,
  type UserWalletSigningMode,
} from "./wallet/embedded-wallet.ts";

export interface StartupChecks {
  platformRoles: { ok: boolean; error?: string };
  embeddedWallet: { ok: boolean; signingMode?: UserWalletSigningMode; error?: string };
}

export interface HealthStatus {
  status: "ok" | "error";
  service: string;
  environment: string;
  stellarNetwork: string;
  timestamp: string;
  uptimeSeconds: number;
  checks: StartupChecks;
}

/**
 * Validates critical Stellar platform key separation and embedded wallet configuration.
 * Throws immediately on misconfiguration so startup/preflight checks fail closed.
 */
export function validateStartupConfiguration(
  env: Record<string, string | undefined> = process.env,
): { signingMode: UserWalletSigningMode } {
  assertDistinctPlatformRoles(env);
  getEmbeddedWalletProvider(env);
  const signingMode = getUserWalletSigningMode(env);
  return { signingMode };
}

export function getHealthStatus(env: Record<string, string | undefined> = process.env): HealthStatus {
  let platformRoles: StartupChecks["platformRoles"] = { ok: true };
  try {
    assertDistinctPlatformRoles(env);
  } catch (error) {
    platformRoles = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  let embeddedWallet: StartupChecks["embeddedWallet"] = { ok: true };
  try {
    getEmbeddedWalletProvider(env);
    embeddedWallet = { ok: true, signingMode: getUserWalletSigningMode(env) };
  } catch (error) {
    embeddedWallet = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const allHealthy = platformRoles.ok && embeddedWallet.ok;

  return {
    status: allHealthy ? "ok" : "error",
    service: "renttrust-deposits",
    environment: env.NODE_ENV ?? appConfig.environment,
    stellarNetwork: env.NEXT_PUBLIC_STELLAR_NETWORK ?? appConfig.stellarNetwork,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    checks: {
      platformRoles,
      embeddedWallet,
    },
  };
}
