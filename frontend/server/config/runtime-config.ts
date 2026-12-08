/**
 * Runtime configuration report and production startup guard.
 *
 * Every integration falls back to a simulated/deterministic mode when its env
 * values are absent or placeholders (`replace-with-*`). That keeps dev and tests
 * offline, but in production a fallback would silently fake money movements or
 * emails. This module:
 * - reports which mode each integration runs in (for `GET /api/health`), never
 *   echoing a value, only variable names;
 * - lists what production is missing or has wrong (`findProductionConfigProblems`);
 * - refuses to start a production server with problems (`assertProductionConfig`,
 *   called from `instrumentation.ts`);
 * - checks on Horizon that the platform fee address holds a USDC trustline.
 */
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import {
  getNormalizedEnvironmentName,
  isProductionEnvironment,
  isProductionOrMainnet,
} from "../compliance/screening.ts";
import { isResendConfigured } from "../notifications/service.ts";
import { resolvePaymentRailMode, type PaymentRailMode } from "../payments/rail-provider.ts";

type Env = Record<string, string | undefined>;

export const TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/** Circle USDC on Stellar public network. */
export const MAINNET_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const MAINNET_TRUSTLESS_WORK_API_URL = "https://api.trustlesswork.com";
const DEFAULT_TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";

/** Set, and not one of the `.env.example` placeholders. */
export function isConfiguredValue(value: string | undefined): value is string {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return (
    !lower.includes("replace-with-") &&
    !lower.includes("replace_with_") &&
    !lower.includes("placeholder")
  );
}

export type StellarNetworkName = "TESTNET" | "MAINNET";

export function getConfiguredStellarNetwork(env: Env = process.env): StellarNetworkName {
  return env.NEXT_PUBLIC_STELLAR_NETWORK?.trim().toUpperCase() === "MAINNET"
    ? "MAINNET"
    : "TESTNET";
}

export interface RuntimeModes {
  environment: string;
  production: boolean;
  stellarNetwork: StellarNetworkName;
  // "not-configured": the code refuses its dev fallback because NODE_ENV is
  // production (staging included), so calls to it fail.
  trustlessWork: "live" | "simulated" | "not-configured";
  paymentRail: PaymentRailMode;
  email: "resend" | "simulated";
  embeddedWallet: "privy" | "deterministic-dev" | "not-configured";
  stellarSponsor: "configured" | "unsponsored" | "not-configured";
  platformKeys: "configured" | "derived-dev" | "not-configured";
  sanctionsScreening: string;
  storage: "configured" | "missing";
}

export function getRuntimeModes(env: Env = process.env): RuntimeModes {
  const walletAppId = env.EMBEDDED_WALLET_APP_ID ?? env.NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID;
  const privy =
    env.EMBEDDED_WALLET_PROVIDER?.trim().toLowerCase() === "privy" &&
    isConfiguredValue(walletAppId) &&
    isConfiguredValue(env.EMBEDDED_WALLET_APP_SECRET);
  const storage = [
    "STORAGE_ENDPOINT",
    "STORAGE_BUCKET",
    "STORAGE_ACCESS_KEY_ID",
    "STORAGE_SECRET_ACCESS_KEY",
  ].every((name) => isConfiguredValue(env[name]));
  // Trustless Work, wallets, sponsor and platform keys gate their fallbacks on
  // NODE_ENV alone (see lib/trustless-work.ts, server/stellar/sponsor.ts).
  const fallbackRefused = env.NODE_ENV === "production";
  const fallback = <T extends string>(devMode: T) => (fallbackRefused ? "not-configured" : devMode);
  return {
    environment: getNormalizedEnvironmentName(env),
    production: isProductionEnvironment(env),
    stellarNetwork: getConfiguredStellarNetwork(env),
    trustlessWork: isConfiguredValue(env.TRUSTLESS_WORK_API_KEY) ? "live" : fallback("simulated"),
    paymentRail: resolvePaymentRailMode(env),
    email: isResendConfigured(env) ? "resend" : "simulated",
    embeddedWallet: privy ? "privy" : fallback("deterministic-dev"),
    stellarSponsor: isConfiguredValue(env.STELLAR_SPONSOR_SECRET_KEY)
      ? "configured"
      : fallback("unsponsored"),
    platformKeys:
      isConfiguredValue(env.TRUSTLESS_WORK_RELEASE_SIGNER_SECRET) &&
      isConfiguredValue(env.TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET)
        ? "configured"
        : fallback("derived-dev"),
    sanctionsScreening: env.SANCTIONS_SCREENING_PROVIDER?.trim().toLowerCase() || "unconfigured",
    storage: storage ? "configured" : "missing",
  };
}

const REQUIRED_IN_PRODUCTION = [
  "DATABASE_URL",
  "SESSION_SECRET",
  "KYC_ENCRYPTION_KEY",
  "CRON_SECRET",
  "NEXT_PUBLIC_STELLAR_NETWORK",
  "STELLAR_HORIZON_URL",
  "STELLAR_USDC_ASSET_ISSUER",
  "STELLAR_SPONSOR_SECRET_KEY",
  "TRUSTLESS_WORK_API_URL",
  "TRUSTLESS_WORK_API_KEY",
  "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET",
  "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET",
  "TRUSTLESS_WORK_PLATFORM_ADDRESS",
  "EMBEDDED_WALLET_PROVIDER",
  "EMBEDDED_WALLET_APP_SECRET",
  "EMAIL_PROVIDER_API_KEY",
  "SANCTIONS_SCREENING_PROVIDER",
  "STORAGE_ENDPOINT",
  "STORAGE_BUCKET",
  "STORAGE_ACCESS_KEY_ID",
  "STORAGE_SECRET_ACCESS_KEY",
] as const;

const STELLAR_SECRETS = [
  "STELLAR_SPONSOR_SECRET_KEY",
  "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET",
  "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET",
] as const;

/**
 * Problems that make a production deployment unsafe. Each entry names the
 * variable and the rule; values are never included.
 */
export function findProductionConfigProblems(env: Env = process.env): string[] {
  const problems: string[] = [];
  for (const name of REQUIRED_IN_PRODUCTION) {
    if (!isConfiguredValue(env[name])) problems.push(`${name} is missing`);
  }
  if (!isConfiguredValue(env.EMBEDDED_WALLET_APP_ID ?? env.NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID)) {
    problems.push("EMBEDDED_WALLET_APP_ID is missing");
  }
  if (
    isConfiguredValue(env.EMBEDDED_WALLET_PROVIDER) &&
    env.EMBEDDED_WALLET_PROVIDER.trim().toLowerCase() !== "privy"
  ) {
    problems.push("EMBEDDED_WALLET_PROVIDER must be privy");
  }

  for (const name of STELLAR_SECRETS) {
    const value = env[name];
    if (isConfiguredValue(value) && !StrKey.isValidEd25519SecretSeed(value.trim())) {
      problems.push(`${name} is not a valid Stellar secret seed`);
    }
  }
  for (const name of ["TRUSTLESS_WORK_PLATFORM_ADDRESS", "STELLAR_USDC_ASSET_ISSUER"] as const) {
    const value = env[name];
    if (isConfiguredValue(value) && !StrKey.isValidEd25519PublicKey(value.trim())) {
      problems.push(`${name} is not a valid Stellar public key`);
    }
  }
  const roleKeys = [
    env.TRUSTLESS_WORK_RELEASE_SIGNER_SECRET,
    env.TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET,
  ]
    .filter(
      (value): value is string =>
        isConfiguredValue(value) && StrKey.isValidEd25519SecretSeed(value.trim()),
    )
    .map((value) => Keypair.fromSecret(value.trim()).publicKey());
  if (roleKeys.length === 2 && roleKeys[0] === roleKeys[1]) {
    problems.push(
      "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET and TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET must be different keys",
    );
  }

  const rawNetwork = env.NEXT_PUBLIC_STELLAR_NETWORK?.trim().toUpperCase();
  if (rawNetwork && rawNetwork !== "MAINNET" && rawNetwork !== "TESTNET") {
    problems.push("NEXT_PUBLIC_STELLAR_NETWORK must be TESTNET or MAINNET");
  }
  if (getConfiguredStellarNetwork(env) !== "MAINNET") {
    problems.push("NEXT_PUBLIC_STELLAR_NETWORK must be MAINNET in production");
  } else {
    if (
      isConfiguredValue(env.STELLAR_USDC_ASSET_ISSUER) &&
      env.STELLAR_USDC_ASSET_ISSUER.trim() !== MAINNET_USDC_ISSUER
    ) {
      problems.push(
        `STELLAR_USDC_ASSET_ISSUER must be the mainnet USDC issuer (${MAINNET_USDC_ISSUER})`,
      );
    }
    const passphrase = env.STELLAR_NETWORK_PASSPHRASE?.trim();
    if (passphrase && passphrase !== Networks.PUBLIC)
      problems.push("STELLAR_NETWORK_PASSPHRASE does not match MAINNET");
    const horizon = env.STELLAR_HORIZON_URL?.trim().toLowerCase();
    if (horizon && horizon.includes("testnet"))
      problems.push("STELLAR_HORIZON_URL points to Testnet");
    const twUrl = env.TRUSTLESS_WORK_API_URL?.trim().toLowerCase();
    if (twUrl && twUrl.includes("dev.")) {
      problems.push(
        `TRUSTLESS_WORK_API_URL points to the Testnet API (mainnet: ${MAINNET_TRUSTLESS_WORK_API_URL})`,
      );
    }
  }

  if (isConfiguredValue(env.TRUSTLESS_WORK_PLATFORM_FEE_PERCENT)) {
    const fee = Number(env.TRUSTLESS_WORK_PLATFORM_FEE_PERCENT);
    if (!Number.isFinite(fee) || fee < 0 || fee > 99)
      problems.push("TRUSTLESS_WORK_PLATFORM_FEE_PERCENT must be between 0 and 99");
  }
  if (env.TRUSTLESS_WORK_PLATFORM_FEE_BPS !== undefined) {
    problems.push(
      "TRUSTLESS_WORK_PLATFORM_FEE_BPS is not read; use TRUSTLESS_WORK_PLATFORM_FEE_PERCENT",
    );
  }
  if (resolvePaymentRailMode(env) === "not-configured") {
    problems.push("PAYMENT_RAIL_PROVIDER has no live provider (PAYMENT_RAIL_NOT_CONFIGURED)");
  }
  if (
    isConfiguredValue(env.SANCTIONS_SCREENING_PROVIDER) &&
    !["manual", "noop"].includes(env.SANCTIONS_SCREENING_PROVIDER.trim().toLowerCase())
  ) {
    // Keep in sync with server/compliance/screening.ts, the only place that
    // builds a provider. An unknown name used to pass startup and then return
    // ERROR for every release.
    problems.push(
      "SANCTIONS_SCREENING_PROVIDER is not implemented; the only implemented values (manual, noop) are not production-ready",
    );
  } else if (
    ["manual", "noop"].includes(env.SANCTIONS_SCREENING_PROVIDER?.trim().toLowerCase() ?? "")
  ) {
    problems.push("SANCTIONS_SCREENING_PROVIDER must be a real screening provider");
  }
  return problems;
}

export class ProductionConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Production configuration is incomplete: ${problems.join("; ")}.`);
    this.name = "ProductionConfigError";
    this.problems = problems;
  }
}

/** Throws in production when any problem is found; no-op elsewhere. */
export function assertProductionConfig(env: Env = process.env): void {
  if (!isProductionOrMainnet(env)) return;
  const problems = findProductionConfigProblems(env);
  if (problems.length > 0) throw new ProductionConfigError(problems);
}

export type TrustlineCheck =
  | { ok: true; address: string }
  | {
      ok: false;
      reason:
        | "ADDRESS_NOT_CONFIGURED"
        | "ACCOUNT_NOT_FOUND"
        | "NO_USDC_TRUSTLINE"
        | "HORIZON_UNAVAILABLE";
      address: string | null;
    };

/** Asks Horizon whether the platform fee address can receive USDC. */
export async function checkPlatformUsdcTrustline(
  env: Env = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<TrustlineCheck> {
  const address = env.TRUSTLESS_WORK_PLATFORM_ADDRESS?.trim();
  if (!isConfiguredValue(address) || !StrKey.isValidEd25519PublicKey(address)) {
    return { ok: false, reason: "ADDRESS_NOT_CONFIGURED", address: null };
  }
  const network = getConfiguredStellarNetwork(env);
  const issuer =
    env.STELLAR_USDC_ASSET_ISSUER?.trim() ||
    (network === "MAINNET" ? MAINNET_USDC_ISSUER : TESTNET_USDC_ISSUER);
  const code = env.STELLAR_USDC_ASSET_CODE?.trim() || "USDC";
  const horizon = (env.STELLAR_HORIZON_URL?.trim() || DEFAULT_TESTNET_HORIZON_URL).replace(
    /\/+$/,
    "",
  );
  let res: Response;
  try {
    res = await fetchFn(`${horizon}/accounts/${address}`, { signal: AbortSignal.timeout(5_000) });
  } catch {
    return { ok: false, reason: "HORIZON_UNAVAILABLE", address };
  }
  if (res.status === 404) return { ok: false, reason: "ACCOUNT_NOT_FOUND", address };
  if (!res.ok) return { ok: false, reason: "HORIZON_UNAVAILABLE", address };
  const body = (await res.json().catch(() => null)) as {
    balances?: Array<{ asset_code?: string; asset_issuer?: string }>;
  } | null;
  const hasTrustline = Boolean(
    body?.balances?.some((b) => b.asset_code === code && b.asset_issuer === issuer),
  );
  return hasTrustline ? { ok: true, address } : { ok: false, reason: "NO_USDC_TRUSTLINE", address };
}

/**
 * Startup guard for production: static configuration and the platform trustline
 * are checked independently so one failure does not hide the other. Horizon
 * outages do not block startup (logged by the caller); a definitive "no
 * account" or "no trustline" does, because every release would fail on-chain
 * when the platform fee cannot be paid.
 */
export async function assertProductionReadiness(
  env: Env = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<TrustlineCheck | null> {
  if (!isProductionOrMainnet(env)) return null;
  const problems = findProductionConfigProblems(env);
  // Only ask Horizon when the address is configured; a missing or malformed
  // address is already reported by findProductionConfigProblems.
  const trustline = isConfiguredValue(env.TRUSTLESS_WORK_PLATFORM_ADDRESS)
    ? await checkPlatformUsdcTrustline(env, fetchFn)
    : null;
  if (
    trustline &&
    !trustline.ok &&
    trustline.reason !== "HORIZON_UNAVAILABLE" &&
    trustline.reason !== "ADDRESS_NOT_CONFIGURED"
  ) {
    problems.push(
      `TRUSTLESS_WORK_PLATFORM_ADDRESS has no usable USDC trustline (${trustline.reason})`,
    );
  }
  if (problems.length > 0) throw new ProductionConfigError(problems);
  return trustline;
}
