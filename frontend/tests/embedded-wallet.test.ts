import assert from "node:assert/strict";
import test from "node:test";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { StellarConfigurationError } from "../server/stellar/sponsor.ts";
import { decodeStrKey, encodeStrKey } from "../server/stellar/strkey.ts";
import {
  DeterministicTestnetWalletProvider,
  PrivyWalletProvider,
  ensureUserEmbeddedWallet,
  getEmbeddedWalletProvider,
  signUserTransactionXdr,
  type EmbeddedWalletProvider,
  type WalletUserStore,
} from "../server/wallet/embedded-wallet.ts";

const sig = (s: { toXDR(): Uint8Array }) => Buffer.from(s.toXDR()).subarray(-64);
const unsignedFor = (publicKey: string) =>
  new TransactionBuilder(new Account(publicKey, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ name: "tw:fund", value: "dep_1" })).setTimeout(300).build().toXDR();
const isSignedBy = (xdr: string, publicKey: string) => {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  return tx.signatures.some((s) => Keypair.fromPublicKey(publicKey).verify(Buffer.from(tx.hash()), sig(s)));
};

function memoryStore(initial: Record<string, { stellarPublicKey: string | null; embeddedWalletId: string | null }> = {}) {
  const rows = new Map(Object.entries(initial));
  const store: WalletUserStore = {
    async findUnique({ where }) { return rows.get(where.id) ?? { stellarPublicKey: null, embeddedWalletId: null }; },
    async update({ where, data }) { rows.set(where.id, data); },
  };
  return { store, rows };
}

test("StrKey G/S encoding, decoding, and checksum validation", () => {
  const payload = Buffer.alloc(32, 7);
  const pub = encodeStrKey("G", payload);
  assert.match(pub, /^G[A-Z2-7]{55}$/);
  assert.deepEqual(decodeStrKey("G", pub), payload);
  assert.throws(() => decodeStrKey("G", `${pub.slice(0, -1)}${pub.endsWith("A") ? "B" : "A"}`), /checksum/i);
});

test("DeterministicTestnetWalletProvider adds a valid network signature and rejects garbage XDR", async () => {
  const provider = new DeterministicTestnetWalletProvider("dev-wallet-secret");
  const { publicKey, walletId } = await provider.provisionWallet({ userId: "usr_1", email: "a@example.com" });
  assert.equal(walletId, null);
  const signed = await provider.signXdr({ wallet: { userId: "usr_1", publicKey, walletId }, xdr: unsignedFor(publicKey) });
  assert.ok(isSignedBy(signed, publicKey));
  await assert.rejects(() => provider.signXdr({ wallet: { userId: "usr_1", publicKey, walletId }, xdr: Buffer.from("sample").toString("base64") }));
  await assert.rejects(() => provider.signXdr({ wallet: { userId: "usr_2", publicKey, walletId }, xdr: unsignedFor(publicKey) }), /does not match/);
});

test("DeterministicTestnetWalletProvider refuses to run in production", () => {
  const env = process.env as Record<string, string | undefined>;
  const prev = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    assert.throws(() => new DeterministicTestnetWalletProvider("x"), StellarConfigurationError);
  } finally {
    env.NODE_ENV = prev;
  }
});

test("PrivyWalletProvider uses /v1/wallets and raw_sign over the transaction hash", async () => {
  const privyKey = Keypair.random();
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Headers }> = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { params?: { hash?: string } };
    calls.push({ url: String(url), body, headers: new Headers(init?.headers) });
    if (String(url).endsWith("/wallets")) return Response.json({ id: "wal_123", address: privyKey.publicKey(), chain_type: "stellar" });
    const hash = Buffer.from(String(body.params?.hash).replace(/^0x/, ""), "hex");
    return Response.json({ method: "raw_sign", data: { signature: `0x${Buffer.from(privyKey.sign(hash)).toString("hex")}`, encoding: "hex" } });
  }) as typeof fetch;
  const provider = new PrivyWalletProvider("app", "secret", { apiUrl: "https://api.privy.test/v1", fetchFn });

  const wallet = await provider.provisionWallet({ userId: "usr_1", email: "a@example.com" });
  assert.deepEqual(wallet, { publicKey: privyKey.publicKey(), walletId: "wal_123" });
  assert.deepEqual(calls[0].body, { chain_type: "stellar" });
  assert.equal(calls[0].headers.get("privy-idempotency-key"), "renttrust-wallet-usr_1");

  const xdr = unsignedFor(privyKey.publicKey());
  const signed = await provider.signXdr({ wallet: { userId: "usr_1", ...wallet }, xdr });
  assert.equal(calls[1].url, "https://api.privy.test/v1/wallets/wal_123/raw_sign");
  assert.equal(calls[1].body.params && (calls[1].body.params as { hash: string }).hash, `0x${Buffer.from(TransactionBuilder.fromXDR(xdr, Networks.TESTNET).hash()).toString("hex")}`);
  assert.ok(isSignedBy(signed, privyKey.publicKey()));

  const other = Keypair.random().publicKey();
  await assert.rejects(() => provider.signXdr({ wallet: { userId: "usr_1", publicKey: other, walletId: "wal_123" }, xdr: unsignedFor(other) }), /does not match/);
});

test("ensureUserEmbeddedWallet provisions once, stores the wallet id, and onboards USDC every time", async () => {
  const { store, rows } = memoryStore();
  let provisions = 0;
  const onboarded: string[] = [];
  const key = Keypair.random();
  const provider: EmbeddedWalletProvider = {
    name: "privy",
    async provisionWallet() { provisions++; return { publicKey: key.publicKey(), walletId: "wal_1" }; },
    async signXdr({ xdr }) { return xdr; },
  };
  const onboard = (async ({ targetPublicKey }: { targetPublicKey: string }) => { onboarded.push(targetPublicKey); return { ready: true as const, sponsored: true }; }) as never;
  const first = await ensureUserEmbeddedWallet("usr_new", "u@example.com", { userStore: store, provider, onboard });
  const second = await ensureUserEmbeddedWallet("usr_new", "u@example.com", { userStore: store, provider, onboard });
  assert.equal(first, second);
  assert.equal(provisions, 1);
  assert.deepEqual(rows.get("usr_new"), { stellarPublicKey: key.publicKey(), embeddedWalletId: "wal_1" });
  assert.equal(onboarded.length, 2);
});

test("ensureUserEmbeddedWallet rethrows onboarding failures for money flows and only logs them at login", async () => {
  const key = Keypair.random();
  const provider: EmbeddedWalletProvider = { name: "privy", async provisionWallet() { return { publicKey: key.publicKey(), walletId: "w" }; }, async signXdr({ xdr }) { return xdr; } };
  const onboard = (async () => { throw new Error("Horizon down"); }) as never;
  await assert.rejects(() => ensureUserEmbeddedWallet("u1", "e", { userStore: memoryStore().store, provider, onboard }), /Horizon down/);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await ensureUserEmbeddedWallet("u2", "e", { userStore: memoryStore().store, provider, onboard, onboarding: "best-effort" }), key.publicKey());
  } finally {
    console.warn = warn;
  }
});

test("signUserTransactionXdr signs with the stored wallet and fails without one", async () => {
  const provider = new DeterministicTestnetWalletProvider("dev-wallet-secret");
  const { publicKey } = await provider.provisionWallet({ userId: "usr_9", email: "x" });
  const { store } = memoryStore({ usr_9: { stellarPublicKey: publicKey, embeddedWalletId: null } });
  const res = await signUserTransactionXdr("usr_9", unsignedFor(publicKey), { userStore: store, provider });
  assert.ok(isSignedBy(res.signedXdr, publicKey));
  await assert.rejects(() => signUserTransactionXdr("usr_none", unsignedFor(publicKey), { userStore: store, provider }), /no embedded wallet/);
});

test("getEmbeddedWalletProvider selects Privy only when fully configured", () => {
  const env = process.env as Record<string, string | undefined>;
  const prev = { p: env.EMBEDDED_WALLET_PROVIDER, i: env.EMBEDDED_WALLET_APP_ID, s: env.EMBEDDED_WALLET_APP_SECRET };
  try {
    env.EMBEDDED_WALLET_PROVIDER = "privy"; env.EMBEDDED_WALLET_APP_ID = "replace-with-app-id"; env.EMBEDDED_WALLET_APP_SECRET = "s";
    assert.ok(getEmbeddedWalletProvider() instanceof DeterministicTestnetWalletProvider);
    env.EMBEDDED_WALLET_APP_ID = "app_real";
    assert.ok(getEmbeddedWalletProvider() instanceof PrivyWalletProvider);
  } finally {
    env.EMBEDDED_WALLET_PROVIDER = prev.p; env.EMBEDDED_WALLET_APP_ID = prev.i; env.EMBEDDED_WALLET_APP_SECRET = prev.s;
  }
});
