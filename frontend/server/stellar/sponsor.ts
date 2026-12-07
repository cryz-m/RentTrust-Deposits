import {
  type FetchLike,
  Keypair,
  buildFeeBumpXdr,
  buildSponsoredOnboardingXdr,
  getHorizonUrl,
  getNetworkPassphrase,
  getUsdcAsset,
  loadHorizonAccount,
  parseTransactionXdr,
  signTransactionXdr,
  submitToHorizon,
  transactionHashHex,
} from "./transactions.ts";
import { Account, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

export type { FetchLike };

const DEFAULT_FRIENDBOT_URL = "https://friendbot.stellar.org";

/** Thrown when a dev-only shortcut would run in production. Never degrade silently there. */
export class StellarConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StellarConfigurationError";
  }
}

export function assertNonProductionFallback(what: string): void {
  if (process.env.NODE_ENV === "production") {
    throw new StellarConfigurationError(`${what} is not configured; refusing to fall back in production.`);
  }
}

export function getSponsorKeypair(): Keypair | null {
  const secret = process.env.STELLAR_SPONSOR_SECRET_KEY?.trim();
  if (!secret || secret.startsWith("replace-with-") || secret.toLowerCase().includes("placeholder")) return null;
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new StellarConfigurationError("STELLAR_SPONSOR_SECRET_KEY is not a valid Stellar secret seed.");
  }
}

export function isSponsorConfigured(): boolean {
  return getSponsorKeypair() !== null;
}

const hasUsdcTrustline = (balances: Array<{ asset_code?: string; asset_issuer?: string }>) => {
  const usdc = getUsdcAsset();
  return balances.some((b) => b.asset_code === usdc.getCode() && b.asset_issuer === usdc.getIssuer());
};

/**
 * Makes `targetPublicKey` able to hold USDC without owning XLM.
 * With a sponsor: one transaction (begin sponsoring → createAccount(0) if missing → changeTrust → end),
 * signed by the target (via `signAsTarget`) and the sponsor, submitted to Horizon.
 * Without a sponsor (non-production only): Friendbot funds the account and the target pays its own trustline.
 */
export async function sponsorAccountAndUsdcTrustline(input: {
  targetPublicKey: string;
  signAsTarget: (xdr: string) => Promise<string>;
  fetchFn?: FetchLike;
}): Promise<{ ready: true; sponsored: boolean; txHash?: string }> {
  Keypair.fromPublicKey(input.targetPublicKey);
  const fetchFn = input.fetchFn ?? fetch;
  const account = await loadHorizonAccount(input.targetPublicKey, fetchFn);
  if (account && hasUsdcTrustline(account.balances)) return { ready: true, sponsored: false };

  const sponsor = getSponsorKeypair();
  if (sponsor) {
    const sponsorAccount = await loadHorizonAccount(sponsor.publicKey(), fetchFn);
    if (!sponsorAccount) throw new StellarConfigurationError("Sponsor account does not exist on the configured network.");
    const unsigned = buildSponsoredOnboardingXdr({
      sponsorPublicKey: sponsor.publicKey(),
      sponsorSequence: sponsorAccount.sequence,
      targetPublicKey: input.targetPublicKey,
      createAccount: account === null,
    });
    const signed = signTransactionXdr(await input.signAsTarget(unsigned), sponsor);
    const { hash } = await submitToHorizon(signed, fetchFn);
    return { ready: true, sponsored: true, txHash: hash };
  }

  assertNonProductionFallback("STELLAR_SPONSOR_SECRET_KEY");
  let target = account;
  if (!target) {
    const fb = await fetchFn(`${process.env.STELLAR_FRIENDBOT_URL?.trim() || DEFAULT_FRIENDBOT_URL}/?addr=${encodeURIComponent(input.targetPublicKey)}`);
    if (!fb.ok) throw new Error(`Testnet Friendbot funding failed (${fb.status}).`);
    target = await loadHorizonAccount(input.targetPublicKey, fetchFn);
    if (!target) throw new Error("Account still missing after Friendbot funding.");
  }
  const unsigned = new TransactionBuilder(new Account(input.targetPublicKey, target.sequence), { fee: "1000", networkPassphrase: getNetworkPassphrase() })
    .addOperation(Operation.changeTrust({ asset: getUsdcAsset() }))
    .setTimeout(300)
    .build()
    .toXDR();
  const { hash } = await submitToHorizon(await input.signAsTarget(unsigned), fetchFn);
  return { ready: true, sponsored: false, txHash: hash };
}

/**
 * Wraps a signed inner transaction so the sponsor pays the network fee. Returns the real envelope and
 * its hash; submission is the caller's job. Without a sponsor (non-production only) the inner
 * envelope is returned unchanged and `mode` says so — nothing is faked.
 *
 * `maxFeeStroops` defaults to 1_000_000 stroops (0.1 XLM) across all operations. Testnet surge
 * pricing has reached ~95_722 stroops per operation, so the old 100_000 cap could produce
 * `tx_insufficient_fee` on surges. The cap is a ceiling, not a charge: Horizon only collects the
 * current surge price, but a compromised or buggy caller could make the sponsor pay up to this cap.
 */
export async function wrapFeeBumpTransaction(input: {
  innerXdr: string;
  maxFeeStroops?: number;
}): Promise<{ feeBumpXdr: string; txHash: string; sponsorPublicKey: string | null; maxFeeStroops: number; mode: "sponsored" | "unsponsored" }> {
  const maxFeeStroops = input.maxFeeStroops ?? 1_000_000;
  if (!Number.isInteger(maxFeeStroops) || maxFeeStroops <= 0) throw new Error("maxFeeStroops must be a positive integer.");
  parseTransactionXdr(input.innerXdr);

  const sponsor = getSponsorKeypair();
  if (!sponsor) {
    assertNonProductionFallback("STELLAR_SPONSOR_SECRET_KEY");
    return { feeBumpXdr: input.innerXdr.trim(), txHash: transactionHashHex(input.innerXdr), sponsorPublicKey: null, maxFeeStroops, mode: "unsponsored" };
  }
  const feeBumpXdr = buildFeeBumpXdr(input.innerXdr, sponsor, maxFeeStroops);
  return { feeBumpXdr, txHash: transactionHashHex(feeBumpXdr), sponsorPublicKey: sponsor.publicKey(), maxFeeStroops, mode: "sponsored" };
}

export async function checkSponsorXlmBalance(input?: {
  thresholdXlm?: number;
  fetchFn?: FetchLike;
}): Promise<{ configured: boolean; publicKey: string | null; balanceXlm: number | null; thresholdXlm: number; isLow: boolean }> {
  const thresholdXlm = input?.thresholdXlm ?? 20;
  const sponsor = getSponsorKeypair();
  if (!sponsor) return { configured: false, publicKey: null, balanceXlm: null, thresholdXlm, isLow: false };

  const account = await loadHorizonAccount(sponsor.publicKey(), input?.fetchFn);
  if (!account) throw new Error(`Sponsor account not found on Horizon (${getHorizonUrl()}).`);
  const balanceXlm = Number(account.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
  const isLow = balanceXlm < thresholdXlm;
  if (isLow) console.warn(JSON.stringify({ event: "stellar_sponsor_low_balance", publicKey: sponsor.publicKey(), balanceXlm, thresholdXlm }));
  return { configured: true, publicKey: sponsor.publicKey(), balanceXlm, thresholdXlm, isLow };
}
