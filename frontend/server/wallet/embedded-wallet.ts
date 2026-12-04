import { createHash } from "node:crypto";
import { getSigningSecret } from "../auth/session.ts";
import { decodeStrKey, deriveDeterministicStellarKeypair, signPayloadWithSeed } from "../stellar/strkey.ts";

export interface EmbeddedWalletProvider {
  readonly name: "privy" | "deterministic-testnet";
  provisionWallet(input: { userId: string; email: string }): Promise<{ publicKey: string }>;
  signXdr(input: { userId: string; xdr: string }): Promise<{ signedXdr: string; publicKey: string }>;
  ensureUsdcTrustline(input: { userId: string; publicKey: string }): Promise<{ ready: boolean; txHash?: string }>;
}

export type WalletUserStore = {
  findUnique(args: { where: { id: string }; select: { stellarPublicKey: true } }): Promise<{ stellarPublicKey: string | null } | null>;
  update(args: { where: { id: string }; data: { stellarPublicKey: string } }): Promise<unknown>;
};

const isConfigured = (v: string | undefined): v is string => Boolean(v && v.trim() && !v.trim().startsWith("replace-with-"));

export class PrivyWalletProvider implements EmbeddedWalletProvider {
  readonly name = "privy" as const;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly apiUrl: string;

  constructor(appId: string, appSecret: string, apiUrl = process.env.EMBEDDED_WALLET_API_URL ?? "https://api.privy.io/v1") {
    this.appId = appId;
    this.appSecret = appSecret;
    this.apiUrl = apiUrl.replace(/\/+$/, "");
  }

  private async request<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const auth = Buffer.from(`${this.appId}:${this.appSecret}`).toString("base64");
    const res = await fetch(`${this.apiUrl}${path}`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "privy-app-id": this.appId, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Privy wallet request failed (${res.status}).`);
    return (await res.json()) as T;
  }

  async provisionWallet({ userId, email }: { userId: string; email: string }) {
    const data = await this.request<{ publicKey: string }>("/wallets/stellar/provision", { userId, email });
    decodeStrKey("G", data.publicKey);
    return { publicKey: data.publicKey };
  }

  async signXdr({ userId, xdr }: { userId: string; xdr: string }) {
    return this.request<{ signedXdr: string; publicKey: string }>("/wallets/stellar/sign-xdr", { userId, xdr });
  }

  async ensureUsdcTrustline({ userId, publicKey }: { userId: string; publicKey: string }) {
    decodeStrKey("G", publicKey);
    return this.request<{ ready: boolean; txHash?: string }>("/wallets/stellar/usdc-trustline", { userId, publicKey });
  }
}

export class DeterministicTestnetWalletProvider implements EmbeddedWalletProvider {
  readonly name = "deterministic-testnet" as const;
  private readonly secret: string;

  constructor(secret = process.env.EMBEDDED_WALLET_DEV_SECRET?.trim() || getSigningSecret()) {
    this.secret = secret;
  }

  async provisionWallet({ userId }: { userId: string; email: string }) {
    return { publicKey: deriveDeterministicStellarKeypair(userId, this.secret).publicKey };
  }

  async signXdr({ userId, xdr }: { userId: string; xdr: string }) {
    const rawXdr = Buffer.from(xdr.trim(), "base64");
    if (!xdr.trim() || rawXdr.length === 0) throw new Error("Transaction XDR must be a non-empty base64 string.");
    const { publicKey, seed, rawPublicKey } = deriveDeterministicStellarKeypair(userId, this.secret);
    const sig = signPayloadWithSeed(seed, createHash("sha256").update(rawXdr).digest());
    return { signedXdr: Buffer.concat([rawXdr, rawPublicKey.subarray(-4), sig]).toString("base64"), publicKey };
  }

  async ensureUsdcTrustline({ publicKey }: { userId: string; publicKey: string }) {
    decodeStrKey("G", publicKey);
    return { ready: true };
  }
}

export function getEmbeddedWalletProvider(): EmbeddedWalletProvider {
  const provider = process.env.EMBEDDED_WALLET_PROVIDER?.trim().toLowerCase();
  const appId = process.env.EMBEDDED_WALLET_APP_ID ?? process.env.NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID;
  const appSecret = process.env.EMBEDDED_WALLET_APP_SECRET;
  if (provider === "privy" && isConfigured(appId) && isConfigured(appSecret)) return new PrivyWalletProvider(appId.trim(), appSecret.trim());
  return new DeterministicTestnetWalletProvider();
}

export async function ensureUserEmbeddedWallet(
  userId: string,
  email: string,
  deps?: { userStore?: WalletUserStore; provider?: EmbeddedWalletProvider },
): Promise<string> {
  const store = deps?.userStore ?? (await import("@/server/db")).prisma.user;
  const provider = deps?.provider ?? getEmbeddedWalletProvider();
  const existing = await store.findUnique({ where: { id: userId }, select: { stellarPublicKey: true } });
  let publicKey = existing?.stellarPublicKey ?? null;
  if (!publicKey) {
    publicKey = (await provider.provisionWallet({ userId, email })).publicKey;
    await store.update({ where: { id: userId }, data: { stellarPublicKey: publicKey } });
  }
  await provider.ensureUsdcTrustline({ userId, publicKey });
  return publicKey;
}

export async function signUserTransactionXdr(userId: string, xdr: string, provider = getEmbeddedWalletProvider()) {
  return provider.signXdr({ userId, xdr });
}
