import { createHash } from "node:crypto";
import { getSigningSecret } from "../auth/session.ts";
import { Keypair } from "./transactions.ts";
import { StellarConfigurationError, assertNonProductionFallback } from "./sponsor.ts";

export type PlatformRole = "releaseSigner" | "disputeResolver";

export interface PlatformRoleValidationResult {
  releaseSignerPublicKey: string;
  disputeResolverPublicKey: string;
  platformAddress: string;
  strictEnvironment: boolean;
}

/** Thrown when escrow platform roles collapse onto the same Stellar key. */
export class PlatformRoleSeparationError extends StellarConfigurationError {
  constructor(message: string) {
    super(message);
    this.name = "PlatformRoleSeparationError";
  }
}

const ENV_BY_ROLE: Record<PlatformRole, string> = {
  releaseSigner: "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET",
  disputeResolver: "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET",
};

function isStrictEnvironment(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "production" || env.NEXT_PUBLIC_STELLAR_NETWORK === "MAINNET";
}

function isConfiguredSecret(value: string | undefined): value is string {
  const trimmed = value?.trim();
  return Boolean(trimmed && !trimmed.startsWith("replace-with-") && !trimmed.startsWith("S_REPLACE_WITH_"));
}

function isConfiguredPublicKey(value: string | undefined): value is string {
  const trimmed = value?.trim();
  return Boolean(trimmed && !trimmed.startsWith("G_REPLACE_WITH_") && !trimmed.startsWith("replace-with-"));
}

function resolveRawPlatformKeypair(
  role: PlatformRole,
  env: Record<string, string | undefined> = process.env,
): Keypair {
  const envVar = ENV_BY_ROLE[role];
  const secret = env[envVar];
  if (isConfiguredSecret(secret)) {
    try {
      return Keypair.fromSecret(secret.trim());
    } catch {
      throw new StellarConfigurationError(`${envVar} is not a valid Stellar secret seed.`);
    }
  }
  if (isStrictEnvironment(env)) {
    throw new StellarConfigurationError(`${envVar} is not configured; refusing to fall back in production or Mainnet.`);
  }
  assertNonProductionFallback(envVar);
  return Keypair.fromRawEd25519Seed(
    createHash("sha256").update(`renttrust-platform:${role}:${getSigningSecret()}`).digest(),
  );
}

function resolveRawPlatformAddress(
  releaseSignerPublicKey: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const address = env.TRUSTLESS_WORK_PLATFORM_ADDRESS;
  if (isConfiguredPublicKey(address)) {
    try {
      return Keypair.fromPublicKey(address.trim()).publicKey();
    } catch {
      throw new StellarConfigurationError("TRUSTLESS_WORK_PLATFORM_ADDRESS is not a valid Stellar public key.");
    }
  }
  if (isStrictEnvironment(env)) {
    throw new StellarConfigurationError(
      "TRUSTLESS_WORK_PLATFORM_ADDRESS is not configured; refusing to fall back in production or Mainnet.",
    );
  }
  assertNonProductionFallback("TRUSTLESS_WORK_PLATFORM_ADDRESS");
  return releaseSignerPublicKey;
}

/**
 * Verifies that platform escrow roles are properly separated:
 * - `releaseSigner` and `disputeResolver` must resolve to distinct Stellar public keys in every environment.
 * - In production or Mainnet, `TRUSTLESS_WORK_PLATFORM_ADDRESS` must be explicitly configured and distinct from `disputeResolver`.
 */
export function validatePlatformRoleSeparation(
  env: Record<string, string | undefined> = process.env,
): PlatformRoleValidationResult {
  const strictEnvironment = isStrictEnvironment(env);
  const releaseSignerPublicKey = resolveRawPlatformKeypair("releaseSigner", env).publicKey();
  const disputeResolverPublicKey = resolveRawPlatformKeypair("disputeResolver", env).publicKey();

  if (releaseSignerPublicKey === disputeResolverPublicKey) {
    throw new PlatformRoleSeparationError(
      "Platform role separation violated: releaseSigner and disputeResolver must resolve to distinct Stellar public keys.",
    );
  }

  const platformAddress = resolveRawPlatformAddress(releaseSignerPublicKey, env);
  if (strictEnvironment && platformAddress === disputeResolverPublicKey) {
    throw new PlatformRoleSeparationError(
      "Platform role separation violated: TRUSTLESS_WORK_PLATFORM_ADDRESS must be distinct from disputeResolver in production and Mainnet.",
    );
  }

  return {
    releaseSignerPublicKey,
    disputeResolverPublicKey,
    platformAddress,
    strictEnvironment,
  };
}

export function assertDistinctPlatformRoles(
  env: Record<string, string | undefined> = process.env,
): void {
  validatePlatformRoleSeparation(env);
}

/**
 * Platform-held keys for escrow roles that must never belong to the host or guest.
 * Enforces role separation before returning any keypair.
 * Dev/test without secrets: role-specific keys derived from the session secret (refused in production/Mainnet).
 */
export function getPlatformKeypair(role: PlatformRole): Keypair {
  assertDistinctPlatformRoles();
  return resolveRawPlatformKeypair(role);
}

/**
 * Receives the platform fee. Enforces role separation and requires an explicit
 * address distinct from `disputeResolver` in production/Mainnet.
 */
export function getPlatformAddress(): string {
  return validatePlatformRoleSeparation().platformAddress;
}
