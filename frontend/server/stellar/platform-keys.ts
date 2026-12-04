import { createHash } from "node:crypto";
import { getSigningSecret } from "../auth/session.ts";
import { Keypair } from "./transactions.ts";
import { assertNonProductionFallback } from "./sponsor.ts";

export type PlatformRole = "releaseSigner" | "disputeResolver";

const ENV_BY_ROLE: Record<PlatformRole, string> = {
  releaseSigner: "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET",
  disputeResolver: "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET",
};

/**
 * Platform-held keys for escrow roles that must never belong to the host or guest.
 * Dev/test without secrets: role-specific keys derived from the session secret (refused in production).
 */
export function getPlatformKeypair(role: PlatformRole): Keypair {
  const secret = process.env[ENV_BY_ROLE[role]]?.trim();
  if (secret && !secret.startsWith("replace-with-")) return Keypair.fromSecret(secret);
  assertNonProductionFallback(ENV_BY_ROLE[role]);
  return Keypair.fromRawEd25519Seed(createHash("sha256").update(`renttrust-platform:${role}:${getSigningSecret()}`).digest());
}

/** Receives the platform fee. Defaults to the release signer's address outside production. */
export function getPlatformAddress(): string {
  const address = process.env.TRUSTLESS_WORK_PLATFORM_ADDRESS?.trim();
  if (address && !address.startsWith("G_REPLACE_WITH_")) return Keypair.fromPublicKey(address).publicKey();
  assertNonProductionFallback("TRUSTLESS_WORK_PLATFORM_ADDRESS");
  return getPlatformKeypair("releaseSigner").publicKey();
}
