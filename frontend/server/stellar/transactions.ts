import { Account, Asset, FeeBumpTransaction, Keypair, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";

export type FetchLike = typeof fetch;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Backoff used for idempotent reads when `fetch` rejects (DNS, connect timeout, reset) or returns 429/5xx. */
const NETWORK_RETRY_DELAYS_MS: readonly number[] = [500, 1_000];

/** A `Retry-After` hint is capped so a broken or hostile header cannot stall a request. */
const MAX_RETRY_AFTER_MS = 5_000;

export type FetchRetryOptions = {
  /** Delay before each retry, in order. Defaults to 500ms then 1s (three attempts total). */
  retryDelaysMs?: readonly number[];
  /** Upper bound applied to a `Retry-After` hint, in ms. Defaults to 5000. */
  retryAfterCapMs?: number;
  /** Test seam: replaces the timer used between attempts so tests never sleep real backoff. */
  sleepFn?: (ms: number) => Promise<void>;
};

/** Horizon rate-limits with 429 and fails transiently with 5xx; both are safe to retry on a read. */
const isRetryableStatus = (status: number) => status === 429 || status >= 500;

/**
 * Parses `Retry-After` as whole seconds. Returns `null` for a missing, HTTP-date, or malformed value
 * so the caller falls back to its own backoff. The result never exceeds `capMs`.
 */
function retryAfterDelayMs(header: string | null, capMs: number): number | null {
  const value = header?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  return Math.min(Number(value) * 1_000, Math.max(capMs, 0));
}

/** Releases the socket of a response that is abandoned in favor of a retry. */
async function discardBody(response: Response): Promise<void> {
  if (!response.body) return;
  await response.body.cancel().catch(() => {});
}

/**
 * GET-style fetch with retries for idempotent reads. A rejected `fetchFn` (connection refused,
 * connect timeout, socket reset) and a `429`/`5xx` response are retried; any other response is
 * returned untouched, so each caller keeps its own status policy (404 stays meaningful and a plain
 * 4xx is never masked as a transport error). Never use it for a POST: see `submitToHorizon`.
 */
export async function fetchWithRetry(fetchFn: FetchLike, url: string, init?: RequestInit, options: FetchRetryOptions = {}): Promise<Response> {
  const delays = options.retryDelaysMs ?? NETWORK_RETRY_DELAYS_MS;
  const retryAfterCapMs = options.retryAfterCapMs ?? MAX_RETRY_AFTER_MS;
  const wait = options.sleepFn ?? sleep;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetchFn(url, init);
    } catch (error) {
      if (attempt >= delays.length) throw error;
      await wait(delays[attempt]);
      continue;
    }
    if (!isRetryableStatus(response.status) || attempt >= delays.length) return response;
    await discardBody(response);
    const retryAfterMs = retryAfterDelayMs(response.headers.get("retry-after"), retryAfterCapMs);
    await wait(retryAfterMs ?? delays[attempt]);
  }
}

const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const DEFAULT_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export const getHorizonUrl = () => (process.env.STELLAR_HORIZON_URL?.trim() || DEFAULT_HORIZON_URL).replace(/\/+$/, "");

export function getNetworkPassphrase(): string {
  const explicit = process.env.STELLAR_NETWORK_PASSPHRASE?.trim();
  if (explicit) return explicit;
  // Must match `getConfiguredStellarNetwork` in server/config/runtime-config.ts,
  // which validates the same variable after trim().toUpperCase(): an XDR built
  // for the wrong passphrase cannot be submitted.
  return process.env.NEXT_PUBLIC_STELLAR_NETWORK?.trim().toUpperCase() === "MAINNET"
    ? Networks.PUBLIC
    : Networks.TESTNET;
}

export function getUsdcAsset(): Asset {
  const code = process.env.STELLAR_USDC_ASSET_CODE?.trim() || "USDC";
  const issuer = process.env.STELLAR_USDC_ASSET_ISSUER?.trim() || process.env.STELLAR_USDC_ISSUER?.trim() || DEFAULT_USDC_ISSUER;
  return new Asset(code, issuer);
}

/** Parses a base64 envelope; throws if it is not a valid Stellar transaction for this network. */
export function parseTransactionXdr(xdr: string): Transaction | FeeBumpTransaction {
  const trimmed = xdr.trim();
  if (!trimmed) throw new Error("Transaction XDR must be a non-empty base64 string.");
  return TransactionBuilder.fromXDR(trimmed, getNetworkPassphrase());
}

export function signTransactionXdr(xdr: string, keypair: Keypair): string {
  const tx = parseTransactionXdr(xdr);
  tx.sign(keypair);
  return tx.toXDR();
}

/** Adds an externally produced Ed25519 signature (e.g. Privy raw_sign) over `tx.hash()`. */
export function addSignatureToXdr(xdr: string, publicKey: string, signature: Buffer): string {
  const tx = parseTransactionXdr(xdr);
  const keypair = Keypair.fromPublicKey(publicKey);
  if (!keypair.verify(Buffer.from(tx.hash()), signature)) throw new Error("Signature does not match the transaction hash for this public key.");
  tx.addSignature(publicKey, signature.toString("base64"));
  return tx.toXDR();
}

export function transactionHashHex(xdr: string): string {
  return Buffer.from(parseTransactionXdr(xdr).hash()).toString("hex");
}

/** Wraps a signed inner transaction in a FeeBumpTransaction paid and signed by `sponsor`. */
export function buildFeeBumpXdr(innerSignedXdr: string, sponsor: Keypair, maxFeeStroops: number): string {
  const inner = parseTransactionXdr(innerSignedXdr);
  if (inner instanceof FeeBumpTransaction) throw new Error("Inner transaction is already a fee-bump transaction.");
  if (inner.signatures.length === 0) throw new Error("Inner transaction must be signed before fee-bumping.");
  const operationCount = Math.max(inner.operations.length, 1);
  // baseFee is per operation (+1 for the fee-bump itself). The SDK adds any Soroban resource fee
  // and throws if baseFee is below the inner transaction's base fee.
  const baseFee = Math.max(Math.floor(maxFeeStroops / (operationCount + 1)), 100);
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(sponsor, String(baseFee), inner, getNetworkPassphrase());
  feeBump.sign(sponsor);
  return feeBump.toXDR();
}

/**
 * Unsigned transaction where `sponsor` pays the reserves for the target account (created with 1 XLM
 * when missing) and its USDC trustline. Must be signed by both the sponsor and the target.
 *
 * `baseFeeStroops` defaults to 100_000 per operation. Testnet surge pricing has pushed the p90 fee
 * near 95_722 stroops, so the old 1_000 stroop default was rejected with `tx_insufficient_fee` for
 * this 4-operation onboarding envelope. It stays configurable for callers that need another cap.
 *
 * A created account starts with 1 XLM (paid by the sponsor), not 0: the host must be able to pay the
 * network fee when the deploy goes through the Trustless Work helper, which only accepts the inner
 * signed transaction (and whose indexer only records escrows it submitted itself).
 */
export function buildSponsoredOnboardingXdr(input: {
  sponsorPublicKey: string;
  sponsorSequence: string;
  targetPublicKey: string;
  createAccount: boolean;
  asset?: Asset;
  baseFeeStroops?: number;
}): string {
  const builder = new TransactionBuilder(new Account(input.sponsorPublicKey, input.sponsorSequence), {
    fee: String(input.baseFeeStroops ?? 100_000),
    networkPassphrase: getNetworkPassphrase(),
  })
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: input.targetPublicKey }));
  if (input.createAccount) builder.addOperation(Operation.createAccount({ destination: input.targetPublicKey, startingBalance: "1" }));
  return builder
    .addOperation(Operation.changeTrust({ asset: input.asset ?? getUsdcAsset(), source: input.targetPublicKey }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: input.targetPublicKey }))
    .setTimeout(300)
    .build()
    .toXDR();
}

export type HorizonAccount = { sequence: string; balances: Array<{ asset_type?: string; asset_code?: string; asset_issuer?: string; balance?: string }> };

export async function loadHorizonAccount(publicKey: string, fetchFn: FetchLike = fetch, retry: FetchRetryOptions = {}): Promise<HorizonAccount | null> {
  const res = await fetchWithRetry(fetchFn, `${getHorizonUrl()}/accounts/${publicKey}`, undefined, retry);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon account lookup failed (${res.status}).`);
  return (await res.json()) as HorizonAccount;
}

const HORIZON_TX_ATTEMPTS = 5;
const HORIZON_TX_RETRY_MS = 1_000;
/** Overall wall-clock ceiling for resolving one hash, so polling cannot run for minutes. */
const HORIZON_TX_BUDGET_MS = 60_000;

export type HorizonVerificationOptions = {
  /** Overall budget in ms shared by every poll and retry. Defaults to 60000. */
  budgetMs?: number;
};

/**
 * Confirms a submitted transaction on Horizon. Fails closed unless Horizon reports
 * `successful: true`; a hash that Trustless Work returned is not proof that the envelope succeeded.
 * Horizon can lag the submit response, so 404s are polled briefly. Transport failures and `429`/`5xx`
 * responses are retried by `fetchWithRetry`, but an explicit `successful: false` is final.
 *
 * The whole lookup is bounded by `options.budgetMs` (default 60s) so a rate-limited Horizon cannot
 * hold a request open for `attempts * fetches * connect timeout`. The budget is checked between
 * polls, so a single in-flight poll may overshoot it by at most one fetch attempt.
 */
export async function verifyHorizonTransactionSuccess(
  txHash: string,
  fetchFn: FetchLike = fetch,
  retry: FetchRetryOptions = {},
  options: HorizonVerificationOptions = {},
): Promise<void> {
  const budgetMs = Math.max(options.budgetMs ?? HORIZON_TX_BUDGET_MS, 0);
  const deadline = Date.now() + budgetMs;
  const remainingMs = () => deadline - Date.now();
  const wait = retry.sleepFn ?? sleep;
  let polls = 0;
  for (let attempt = 0; attempt < HORIZON_TX_ATTEMPTS; attempt++) {
    if (remainingMs() <= 0) break;
    const res = await fetchWithRetry(fetchFn, `${getHorizonUrl()}/transactions/${encodeURIComponent(txHash)}`, undefined, retry);
    polls += 1;
    if (res.ok) {
      const payload = (await res.json()) as { successful?: unknown };
      if (payload.successful === true) return;
      throw new Error(`Transaction ${txHash} failed on Horizon (successful: ${String(payload.successful)}).`);
    }
    if (res.status !== 404) throw new Error(`Horizon transaction lookup failed (${res.status}) for ${txHash}.`);
    if (attempt === HORIZON_TX_ATTEMPTS - 1) break;
    const pause = Math.min(HORIZON_TX_RETRY_MS, remainingMs());
    if (pause <= 0) break;
    await wait(pause);
  }
  throw new Error(`Transaction ${txHash} was not found on Horizon (${polls} of ${HORIZON_TX_ATTEMPTS} polls, ${budgetMs}ms budget).`);
}

export type HorizonTransactionStatus = "SUCCESS" | "FAILED" | "NOT_FOUND";

/**
 * One lookup of a transaction hash, without waiting for ingestion. Used to
 * decide whether an interrupted escrow operation already landed. Lookup errors
 * other than 404 throw: an unknown outcome must not be read as "not found".
 */
export async function getHorizonTransactionStatus(txHash: string, fetchFn: FetchLike = fetch): Promise<HorizonTransactionStatus> {
  const res = await fetchWithRetry(fetchFn, `${getHorizonUrl()}/transactions/${encodeURIComponent(txHash)}`);
  if (res.status === 404) return "NOT_FOUND";
  if (!res.ok) throw new Error(`Horizon transaction lookup failed (${res.status}) for ${txHash}.`);
  const payload = (await res.json()) as { successful?: unknown };
  return payload.successful === true ? "SUCCESS" : "FAILED";
}

/**
 * Submits a signed envelope to Horizon. Deliberately not retried on a network error: a lost
 * response may mean the transaction was already accepted, and resubmitting can turn a successful
 * payment into a duplicate or a `tx_bad_seq` failure. Callers that need certainty must look the
 * hash up (see `verifyHorizonTransactionSuccess`) instead of blindly re-POSTing.
 */
export async function submitToHorizon(signedXdr: string, fetchFn: FetchLike = fetch): Promise<{ hash: string }> {
  const res = await fetchFn(`${getHorizonUrl()}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(signedXdr)}`,
  });
  const data = (await res.json().catch(() => ({}))) as { hash?: string; extras?: { result_codes?: unknown } };
  if (!res.ok || !data.hash) {
    throw new Error(`Horizon rejected the transaction (${res.status}): ${JSON.stringify(data.extras?.result_codes ?? {})}`);
  }
  return { hash: data.hash };
}

export { Keypair };
