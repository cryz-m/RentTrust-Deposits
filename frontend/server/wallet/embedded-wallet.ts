import { getSigningSecret } from "../auth/session.ts";
import { StellarConfigurationError, assertNonProductionFallback, sponsorAccountAndUsdcTrustline } from "../stellar/sponsor.ts";
import { deriveDeterministicStellarKeypair } from "../stellar/strkey.ts";
import { Keypair, addSignatureToXdr, signTransactionXdr, transactionHashHex } from "../stellar/transactions.ts";

/** A provisioned wallet. `walletId` is the provider's handle (Privy), null for derived dev keys. */
export type WalletRef = { userId: string; publicKey: string; walletId: string | null };

export type UserWalletSigningMode = "user-controlled" | "server-custodial-psav";

export type UserSignatureAuthorization = {
  userId: string;
  /** User-scoped Privy/WebAuthn/passkey authorization token or signed challenge proof. */
  authorizationToken: string;
  /** Optional transaction hash hex binding the authorization proof to a specific XDR envelope. */
  xdrHash?: string;
};

/** Thrown when server-side user wallet signing is attempted without required user authorization. */
export class UserSigningAuthorizationError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "UserSigningAuthorizationError";
  }
}

export interface EmbeddedWalletProvider {
  readonly name: "privy" | "deterministic-testnet";
  provisionWallet(input: { userId: string; email: string }): Promise<{ publicKey: string; walletId: string | null }>;
  /** Returns the base64 envelope with a valid Ed25519 signature from this wallet added. */
  signXdr(input: { wallet: WalletRef; xdr: string; userSignatureAuthorization?: UserSignatureAuthorization }): Promise<string>;
}

type WalletColumns = { stellarPublicKey: string | null; embeddedWalletId: string | null };
export type WalletUserStore = {
  findUnique(args: { where: { id: string }; select: { stellarPublicKey: true; embeddedWalletId: true } }): Promise<WalletColumns | null>;
  update(args: { where: { id: string }; data: { stellarPublicKey: string; embeddedWalletId: string | null } }): Promise<unknown>;
};

export type OnboardWallet = typeof sponsorAccountAndUsdcTrustline;

const isConfigured = (v: string | undefined): v is string => {
  const trimmed = v?.trim();
  return Boolean(trimmed && !trimmed.startsWith("replace-with-"));
};

function isProductionOrMainnet(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "production" || env.NEXT_PUBLIC_STELLAR_NETWORK === "MAINNET";
}

export function getUserWalletSigningMode(
  env: Record<string, string | undefined> = process.env,
): UserWalletSigningMode {
  const raw = env.USER_WALLET_SIGNING_MODE?.trim().toLowerCase();
  if (!raw || raw === "user-controlled") return "user-controlled";
  if (raw === "server-custodial-psav") return "server-custodial-psav";
  throw new StellarConfigurationError(
    `Invalid USER_WALLET_SIGNING_MODE "${env.USER_WALLET_SIGNING_MODE}". Expected "user-controlled" or "server-custodial-psav".`,
  );
}

function assertValidUserSignatureAuthorization(
  userId: string,
  xdr: string,
  auth: UserSignatureAuthorization | undefined,
): void {
  if (!auth) {
    throw new UserSigningAuthorizationError(
      "Server-side user wallet signing without explicit userSignatureAuthorization is disabled in production and user-controlled mode unless USER_WALLET_SIGNING_MODE=server-custodial-psav is explicitly enabled.",
    );
  }
  const token = auth.authorizationToken?.trim();
  if (!token || token.startsWith("replace-with-")) {
    throw new UserSigningAuthorizationError("Invalid userSignatureAuthorization: authorizationToken is required.");
  }
  if (auth.userId !== userId) {
    throw new UserSigningAuthorizationError("Invalid userSignatureAuthorization: userId does not match target signer.");
  }
  if (auth.xdrHash !== undefined) {
    const normalizedExpected = transactionHashHex(xdr).toLowerCase();
    const normalizedProvided = auth.xdrHash.trim().replace(/^0x/i, "").toLowerCase();
    if (normalizedProvided !== normalizedExpected) {
      throw new UserSigningAuthorizationError(
        "Invalid userSignatureAuthorization: xdrHash does not match the transaction being signed.",
      );
    }
  }
}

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
 * Custodial keys derived from a server secret. Testnet/dev only: refuses to exist in production or Mainnet.
 */
export class DeterministicTestnetWalletProvider implements EmbeddedWalletProvider {
  readonly name = "deterministic-testnet" as const;
  private readonly secret: string;

  constructor(secret = process.env.EMBEDDED_WALLET_DEV_SECRET?.trim() || getSigningSecret()) {
    assertNonProductionFallback("Embedded wallet provider (EMBEDDED_WALLET_PROVIDER=privy)");
    if (isProductionOrMainnet()) {
      throw new StellarConfigurationError(
        "Embedded wallet provider (EMBEDDED_WALLET_PROVIDER=privy) is required in production and Mainnet; DeterministicTestnetWalletProvider is disabled.",
      );
    }
    this.secret = secret;
  }

  private keypair(userId: string) {
    return Keypair.fromRawEd25519Seed(deriveDeterministicStellarKeypair(userId, this.secret).seed);
  }

  async provisionWallet({ userId }: { userId: string; email: string }) {
    return { publicKey: this.keypair(userId).publicKey(), walletId: null };
  }

  async signXdr({ wallet, xdr }: { wallet: WalletRef; xdr: string; userSignatureAuthorization?: UserSignatureAuthorization }) {
    const keypair = this.keypair(wallet.userId);
    if (keypair.publicKey() !== wallet.publicKey) throw new Error("Stored public key does not match the derived wallet.");
    return signTransactionXdr(xdr, keypair);
  }
}

export function getEmbeddedWalletProvider(
  env: Record<string, string | undefined> = process.env,
): EmbeddedWalletProvider {
  const provider = env.EMBEDDED_WALLET_PROVIDER?.trim().toLowerCase();
  const appId = env.EMBEDDED_WALLET_APP_ID ?? env.NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID;
  const appSecret = env.EMBEDDED_WALLET_APP_SECRET;
  if (provider === "privy" && isConfigured(appId) && isConfigured(appSecret)) {
    return new PrivyWalletProvider(appId.trim(), appSecret.trim());
  }
  if (isProductionOrMainnet(env)) {
    throw new StellarConfigurationError(
      "EMBEDDED_WALLET_PROVIDER=privy with valid EMBEDDED_WALLET_APP_ID (or NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID) and EMBEDDED_WALLET_APP_SECRET is required in production and Mainnet; refusing deterministic wallet fallback.",
    );
  }
  return new DeterministicTestnetWalletProvider(env.EMBEDDED_WALLET_DEV_SECRET?.trim() || getSigningSecret());
}

type WalletDeps = {
  userStore?: WalletUserStore;
  provider?: EmbeddedWalletProvider;
  onboard?: OnboardWallet;
  /** "best-effort" (login) logs onboarding failures; "required" (money flows) rethrows them. */
  onboarding?: "required" | "best-effort";
  /** Explicit user authorization proof required when USER_WALLET_SIGNING_MODE=user-controlled in prod/Mainnet or explicit tests. */
  userSignatureAuthorization?: UserSignatureAuthorization;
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
  const signingMode = getUserWalletSigningMode();
  const explicitUserControlled = process.env.USER_WALLET_SIGNING_MODE?.trim().toLowerCase() === "user-controlled";
  const requireUserAuthorization = (isProductionOrMainnet() || explicitUserControlled) && signingMode !== "server-custodial-psav";

  if (requireUserAuthorization || deps?.userSignatureAuthorization !== undefined) {
    assertValidUserSignatureAuthorization(userId, xdr, deps?.userSignatureAuthorization);
  } else if (signingMode !== "server-custodial-psav" && process.env.NODE_ENV !== "test") {
    console.warn(
      JSON.stringify({
        event: "wallet_server_signing_dev_compat",
        userId,
        signingMode,
        stellarNetwork: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "TESTNET",
      }),
    );
  }

  const store = await loadStore(deps);
  const provider = deps?.provider ?? getEmbeddedWalletProvider();
  const row = await store.findUnique({ where: { id: userId }, select: { stellarPublicKey: true, embeddedWalletId: true } });
  if (!row?.stellarPublicKey) throw new Error("User has no embedded wallet yet.");
  const wallet: WalletRef = { userId, publicKey: row.stellarPublicKey, walletId: row.embeddedWalletId };
  return {
    signedXdr: await provider.signXdr({ wallet, xdr, userSignatureAuthorization: deps?.userSignatureAuthorization }),
    publicKey: wallet.publicKey,
  };
}
