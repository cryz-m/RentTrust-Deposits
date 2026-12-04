import { getSigningSecret } from "../auth/session.ts";
import { assertNonProductionFallback, sponsorAccountAndUsdcTrustline } from "../stellar/sponsor.ts";
import { deriveDeterministicStellarKeypair } from "../stellar/strkey.ts";
import { Keypair, addSignatureToXdr, signTransactionXdr, transactionHashHex } from "../stellar/transactions.ts";

/** A provisioned wallet. `walletId` is the provider's handle (Privy), null for derived dev keys. */
export type WalletRef = { userId: string; publicKey: string; walletId: string | null };

export interface EmbeddedWalletProvider {
  readonly name: "privy" | "deterministic-testnet";
  provisionWallet(input: { userId: string; email: string }): Promise<{ publicKey: string; walletId: string | null }>;
  /** Returns the base64 envelope with a valid Ed25519 signature from this wallet added. */
  signXdr(input: { wallet: WalletRef; xdr: string }): Promise<string>;
}

type WalletColumns = { stellarPublicKey: string | null; embeddedWalletId: string | null };
export type WalletUserStore = {
  findUnique(args: { where: { id: string }; select: { stellarPublicKey: true; embeddedWalletId: true } }): Promise<WalletColumns | null>;
  update(args: { where: { id: string }; data: { stellarPublicKey: string; embeddedWalletId: string | null } }): Promise<unknown>;
};

export type OnboardWallet = typeof sponsorAccountAndUsdcTrustline;

const isConfigured = (v: string | undefined): v is string => Boolean(v && v.trim() && !v.trim().startsWith("replace-with-"));

/** Privy server wallets (chain_type "stellar"): https://docs.privy.io/wallets/using-wallets/other-chains */
export class PrivyWalletProvider implements EmbeddedWalletProvider {
  readonly name = "privy" as const;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly apiUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(appId: string, appSecret: string, opts: { apiUrl?: string; fetchFn?: typeof fetch } = {}) {
    this.appId = appId;
    this.appSecret = appSecret;
    this.apiUrl = (opts.apiUrl ?? process.env.EMBEDDED_WALLET_API_URL ?? "https://api.privy.io/v1").replace(/\/+$/, "");
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  private async request<T>(path: string, body: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const auth = Buffer.from(`${this.appId}:${this.appSecret}`).toString("base64");
    const res = await this.fetchFn(`${this.apiUrl}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "privy-app-id": this.appId,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "privy-idempotency-key": idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Privy wallet request failed (${res.status}).`);
    return (await res.json()) as T;
  }

  async provisionWallet({ userId }: { userId: string; email: string }) {
    const data = await this.request<{ id: string; address: string }>("/wallets", { chain_type: "stellar" }, `renttrust-wallet-${userId}`);
    Keypair.fromPublicKey(data.address);
    return { publicKey: data.address, walletId: data.id };
  }

  async signXdr({ wallet, xdr }: { wallet: WalletRef; xdr: string }) {
    if (!wallet.walletId) throw new Error("Privy wallet id is missing for this user.");
    const hash = transactionHashHex(xdr);
    const data = await this.request<{ data?: { signature?: string } }>(`/wallets/${encodeURIComponent(wallet.walletId)}/raw_sign`, { params: { hash: `0x${hash}` } });
    const signatureHex = data.data?.signature?.replace(/^0x/, "");
    if (!signatureHex) throw new Error("Privy raw_sign returned no signature.");
    return addSignatureToXdr(xdr, wallet.publicKey, Buffer.from(signatureHex, "hex"));
  }
}

/**
 * Custodial keys derived from a server secret. Testnet/dev only: refuses to exist in production.
 */
export class DeterministicTestnetWalletProvider implements EmbeddedWalletProvider {
  readonly name = "deterministic-testnet" as const;
  private readonly secret: string;

  constructor(secret = process.env.EMBEDDED_WALLET_DEV_SECRET?.trim() || getSigningSecret()) {
    assertNonProductionFallback("Embedded wallet provider (EMBEDDED_WALLET_PROVIDER=privy)");
    this.secret = secret;
  }

  private keypair(userId: string) {
    return Keypair.fromRawEd25519Seed(deriveDeterministicStellarKeypair(userId, this.secret).seed);
  }

  async provisionWallet({ userId }: { userId: string; email: string }) {
    return { publicKey: this.keypair(userId).publicKey(), walletId: null };
  }

  async signXdr({ wallet, xdr }: { wallet: WalletRef; xdr: string }) {
    const keypair = this.keypair(wallet.userId);
    if (keypair.publicKey() !== wallet.publicKey) throw new Error("Stored public key does not match the derived wallet.");
    return signTransactionXdr(xdr, keypair);
  }
}

export function getEmbeddedWalletProvider(): EmbeddedWalletProvider {
  const provider = process.env.EMBEDDED_WALLET_PROVIDER?.trim().toLowerCase();
  const appId = process.env.EMBEDDED_WALLET_APP_ID ?? process.env.NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID;
  const appSecret = process.env.EMBEDDED_WALLET_APP_SECRET;
  if (provider === "privy" && isConfigured(appId) && isConfigured(appSecret)) return new PrivyWalletProvider(appId.trim(), appSecret.trim());
  return new DeterministicTestnetWalletProvider();
}

type WalletDeps = {
  userStore?: WalletUserStore;
  provider?: EmbeddedWalletProvider;
  onboard?: OnboardWallet;
  /** "best-effort" (login) logs onboarding failures; "required" (money flows) rethrows them. */
  onboarding?: "required" | "best-effort";
};

async function loadStore(deps?: WalletDeps): Promise<WalletUserStore> {
  return deps?.userStore ?? ((await import("@/server/db")).prisma.user as unknown as WalletUserStore);
}

/** Provisions the user's wallet once and makes sure it can hold USDC (sponsored reserves + trustline). */
export async function ensureUserEmbeddedWallet(userId: string, email: string, deps?: WalletDeps): Promise<string> {
  const store = await loadStore(deps);
  const provider = deps?.provider ?? getEmbeddedWalletProvider();
  const existing = await store.findUnique({ where: { id: userId }, select: { stellarPublicKey: true, embeddedWalletId: true } });
  let wallet: WalletRef | null = existing?.stellarPublicKey ? { userId, publicKey: existing.stellarPublicKey, walletId: existing.embeddedWalletId } : null;
  if (!wallet) {
    const provisioned = await provider.provisionWallet({ userId, email });
    await store.update({ where: { id: userId }, data: { stellarPublicKey: provisioned.publicKey, embeddedWalletId: provisioned.walletId } });
    wallet = { userId, ...provisioned };
  }
  const ref = wallet;
  try {
    await (deps?.onboard ?? sponsorAccountAndUsdcTrustline)({ targetPublicKey: ref.publicKey, signAsTarget: (xdr) => provider.signXdr({ wallet: ref, xdr }) });
  } catch (error) {
    if (deps?.onboarding !== "best-effort") throw error;
    console.warn(JSON.stringify({ event: "wallet_onboarding_failed", userId, error: error instanceof Error ? error.message : String(error) }));
  }
  return ref.publicKey;
}

export async function signUserTransactionXdr(userId: string, xdr: string, deps?: WalletDeps): Promise<{ signedXdr: string; publicKey: string }> {
  const store = await loadStore(deps);
  const provider = deps?.provider ?? getEmbeddedWalletProvider();
  const row = await store.findUnique({ where: { id: userId }, select: { stellarPublicKey: true, embeddedWalletId: true } });
  if (!row?.stellarPublicKey) throw new Error("User has no embedded wallet yet.");
  const wallet: WalletRef = { userId, publicKey: row.stellarPublicKey, walletId: row.embeddedWalletId };
  return { signedXdr: await provider.signXdr({ wallet, xdr }), publicKey: wallet.publicKey };
}
