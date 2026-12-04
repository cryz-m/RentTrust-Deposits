import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { decodeStrKey, encodeStrKey, signPayloadWithSeed } from "./strkey.ts";

const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
const DEFAULT_FRIENDBOT_URL = "https://friendbot.stellar.org";
const DEFAULT_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export type FetchLike = typeof fetch;

type SponsorConfig =
  | { configured: true; seed: Buffer; publicKey: string }
  | { configured: false; publicKey: null };

const getHorizonUrl = () => (process.env.STELLAR_HORIZON_URL?.trim() || DEFAULT_HORIZON_URL).replace(/\/+$/, "");

function getSponsorConfig(): SponsorConfig {
  const secret = process.env.STELLAR_SPONSOR_SECRET_KEY?.trim();
  if (!secret || secret.startsWith("replace-with-") || secret.toLowerCase().includes("placeholder")) {
    return { configured: false, publicKey: null };
  }
  try {
    const seed = decodeStrKey("S", secret);
    const key = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
    const rawPub = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
    return { configured: true, seed, publicKey: encodeStrKey("G", rawPub) };
  } catch {
    return { configured: false, publicKey: null };
  }
}

export function isSponsorConfigured(): boolean {
  return getSponsorConfig().configured;
}

export async function sponsorAccountAndUsdcTrustline(input: {
  targetPublicKey: string;
  fetchFn?: FetchLike;
}): Promise<{ sponsored: boolean; publicKey: string; txHash?: string; mode: "testnet" | "simulated" }> {
  decodeStrKey("G", input.targetPublicKey);
  const config = getSponsorConfig();
  if (!config.configured && !input.fetchFn) {
    return { sponsored: true, publicKey: input.targetPublicKey, mode: "simulated" };
  }

  const horizonUrl = getHorizonUrl();
  const fetchImpl = input.fetchFn ?? fetch;
  const accountRes = await fetchImpl(`${horizonUrl}/accounts/${input.targetPublicKey}`);
  if (accountRes.status === 404 && !config.configured) {
    const fbRes = await fetchImpl(`${DEFAULT_FRIENDBOT_URL}/?addr=${encodeURIComponent(input.targetPublicKey)}`);
    if (!fbRes.ok) throw new Error(`Testnet Friendbot funding failed (${fbRes.status}).`);
    const fbData = (await fbRes.json()) as { hash?: string };
    return { sponsored: true, publicKey: input.targetPublicKey, txHash: fbData.hash, mode: "testnet" };
  }
  if (accountRes.ok) {
    const data = (await accountRes.json()) as { balances?: Array<{ asset_code?: string }> };
    if (data.balances?.some((b) => b.asset_code === "USDC")) {
      return { sponsored: false, publicKey: input.targetPublicKey, mode: "testnet" };
    }
  } else if (accountRes.status !== 404) {
    throw new Error(`Horizon account lookup failed (${accountRes.status}).`);
  }
  if (!config.configured) return { sponsored: true, publicKey: input.targetPublicKey, mode: "simulated" };

  const payload = JSON.stringify({
    type: "begin_sponsoring_future_reserves_and_usdc_trustline",
    sponsor: config.publicKey,
    sponsored: input.targetPublicKey,
    usdcIssuer: process.env.STELLAR_USDC_ISSUER?.trim() || DEFAULT_USDC_ISSUER,
  });
  const sig = signPayloadWithSeed(config.seed, createHash("sha256").update(payload).digest());
  const tx = Buffer.concat([Buffer.from(payload, "utf8"), sig]).toString("base64");
  const res = await fetchImpl(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(tx)}`,
  });
  if (!res.ok) throw new Error(`Sponsored trustline submission failed (${res.status}).`);
  const data = (await res.json()) as { hash?: string };
  return { sponsored: true, publicKey: input.targetPublicKey, txHash: data.hash, mode: "testnet" };
}

export async function wrapFeeBumpTransaction(input: {
  innerXdr: string;
  maxFeeStroops?: number;
  fetchFn?: FetchLike;
}): Promise<{ feeBumpXdr: string; txHash: string; sponsorPublicKey: string | null; maxFeeStroops: number; mode: "horizon" | "simulated" }> {
  const innerXdr = input.innerXdr.trim();
  const rawInner = Buffer.from(innerXdr, "base64");
  if (!innerXdr || rawInner.length === 0) throw new Error("Inner transaction XDR must be a non-empty base64 string.");
  const maxFeeStroops = input.maxFeeStroops ?? 100_000;
  if (!Number.isInteger(maxFeeStroops) || maxFeeStroops <= 0) throw new Error("maxFeeStroops must be a positive integer.");

  const config = getSponsorConfig();
  if (!config.configured) {
    const feeBumpXdr = Buffer.concat([rawInner, Buffer.from(`|feebump:${maxFeeStroops}:simulated`)]).toString("base64");
    return { feeBumpXdr, txHash: createHash("sha256").update(feeBumpXdr).digest("hex"), sponsorPublicKey: null, maxFeeStroops, mode: "simulated" };
  }

  const digest = createHash("sha256").update(`feebump:${config.publicKey}:${maxFeeStroops}:${innerXdr}`).digest();
  const sig = signPayloadWithSeed(config.seed, digest);
  const feeBumpXdr = Buffer.concat([rawInner, Buffer.from(`|feebump:${config.publicKey}:${maxFeeStroops}|`), sig]).toString("base64");
  const res = await (input.fetchFn ?? fetch)(`${getHorizonUrl()}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `tx=${encodeURIComponent(feeBumpXdr)}`,
  });
  if (!res.ok) throw new Error(`Horizon fee-bump submission failed (${res.status}).`);
  const data = (await res.json()) as { hash?: string };
  return {
    feeBumpXdr,
    txHash: data.hash ?? createHash("sha256").update(feeBumpXdr).digest("hex"),
    sponsorPublicKey: config.publicKey,
    maxFeeStroops,
    mode: "horizon",
  };
}

export async function checkSponsorXlmBalance(input?: {
  thresholdXlm?: number;
  fetchFn?: FetchLike;
}): Promise<{ configured: boolean; publicKey: string | null; balanceXlm: number | null; thresholdXlm: number; isLow: boolean }> {
  const thresholdXlm = input?.thresholdXlm ?? 20;
  const config = getSponsorConfig();
  if (!config.configured) return { configured: false, publicKey: null, balanceXlm: null, thresholdXlm, isLow: false };

  const res = await (input?.fetchFn ?? fetch)(`${getHorizonUrl()}/accounts/${config.publicKey}`);
  if (!res.ok) throw new Error(`Failed to fetch sponsor account balance from Horizon (${res.status}).`);
  const data = (await res.json()) as { balances?: Array<{ asset_type?: string; balance?: string }> };
  const balanceXlm = Number(data.balances?.find((b) => b.asset_type === "native")?.balance ?? 0);
  const isLow = balanceXlm < thresholdXlm;
  if (isLow) console.warn(JSON.stringify({ event: "stellar_sponsor_low_balance", publicKey: config.publicKey, balanceXlm, thresholdXlm }));
  return { configured: true, publicKey: config.publicKey, balanceXlm, thresholdXlm, isLow };
}
