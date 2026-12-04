import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import test from "node:test";
import { decodeStrKey, deriveDeterministicStellarKeypair, encodeStrKey, signPayloadWithSeed } from "../server/stellar/strkey.ts";
import {
  DeterministicTestnetWalletProvider,
  PrivyWalletProvider,
  ensureUserEmbeddedWallet,
  getEmbeddedWalletProvider,
  signUserTransactionXdr,
  type EmbeddedWalletProvider,
} from "../server/wallet/embedded-wallet.ts";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

test("StrKey G/S encoding, decoding, and checksum validation", () => {
  const payload = Buffer.alloc(32, 7);
  const pub = encodeStrKey("G", payload);
  const sec = encodeStrKey("S", payload);
  assert.match(pub, /^G[A-Z2-7]{55}$/);
  assert.match(sec, /^S[A-Z2-7]{55}$/);
  assert.deepEqual(decodeStrKey("G", pub), payload);
  assert.deepEqual(decodeStrKey("S", sec), payload);
  assert.throws(() => decodeStrKey("G", `${pub.slice(0, -1)}${pub.endsWith("A") ? "B" : "A"}`), /checksum/i);
  assert.throws(() => decodeStrKey("G", sec), /Invalid Stellar G StrKey/);
});

test("deriveDeterministicStellarKeypair and signPayloadWithSeed produce valid Ed25519 signatures", () => {
  const kp1 = deriveDeterministicStellarKeypair("usr_123", "test-secret");
  const kp2 = deriveDeterministicStellarKeypair("usr_123", "test-secret");
  assert.equal(kp1.publicKey, kp2.publicKey);
  assert.equal(kp1.secretSeed, kp2.secretSeed);
  assert.notEqual(kp1.publicKey, deriveDeterministicStellarKeypair("usr_456", "test-secret").publicKey);
  assert.deepEqual(decodeStrKey("G", kp1.publicKey), kp1.rawPublicKey);

  const digest = Buffer.alloc(32, 0xab);
  const sig = signPayloadWithSeed(kp1.seed, digest);
  const spkiKey = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, kp1.rawPublicKey]), format: "der", type: "spki" });
  assert.equal(verify(null, digest, spkiKey, sig), true);
});

test("DeterministicTestnetWalletProvider signs XDRs and validates trustlines", async () => {
  const provider = new DeterministicTestnetWalletProvider("dev-wallet-secret");
  const { publicKey } = await provider.provisionWallet({ userId: "usr_1", email: "a@example.com" });
  const sampleXdr = Buffer.from("sample-soroban-tx-envelope").toString("base64");
  const signed = await signUserTransactionXdr("usr_1", sampleXdr, provider);
  assert.equal(signed.publicKey, publicKey);
  assert.ok(Buffer.from(signed.signedXdr, "base64").length > Buffer.from(sampleXdr, "base64").length);
  await assert.rejects(() => provider.signXdr({ userId: "usr_1", xdr: "   " }), /non-empty/);
  assert.deepEqual(await provider.ensureUsdcTrustline({ userId: "usr_1", publicKey }), { ready: true });
});

test("ensureUserEmbeddedWallet provisions once, reuses stored key, and triggers trustline", async () => {
  const records = new Map<string, string | null>([["usr_new", null]]);
  let trustlineCalls = 0, provisionCalls = 0;
  const mockProvider: EmbeddedWalletProvider = {
    name: "deterministic-testnet",
    async provisionWallet({ userId }) { provisionCalls++; return { publicKey: deriveDeterministicStellarKeypair(userId, "secret").publicKey }; },
    async signXdr() { throw new Error("unused"); },
    async ensureUsdcTrustline() { trustlineCalls++; return { ready: true }; },
  };
  const userStore = {
    async findUnique({ where }: { where: { id: string } }) { return records.has(where.id) ? { stellarPublicKey: records.get(where.id) ?? null } : null; },
    async update({ where, data }: { where: { id: string }; data: { stellarPublicKey: string } }) { records.set(where.id, data.stellarPublicKey); },
  };
  const first = await ensureUserEmbeddedWallet("usr_new", "u@example.com", { userStore, provider: mockProvider });
  const second = await ensureUserEmbeddedWallet("usr_new", "u@example.com", { userStore, provider: mockProvider });
  assert.equal(first, second);
  assert.equal(provisionCalls, 1);
  assert.equal(trustlineCalls, 2);
});

test("getEmbeddedWalletProvider selects Privy only when configured", () => {
  const prev = [process.env.EMBEDDED_WALLET_PROVIDER, process.env.EMBEDDED_WALLET_APP_ID, process.env.EMBEDDED_WALLET_APP_SECRET];
  process.env.EMBEDDED_WALLET_PROVIDER = "privy";
  process.env.EMBEDDED_WALLET_APP_ID = "replace-with-embedded-wallet-app-id";
  process.env.EMBEDDED_WALLET_APP_SECRET = "secret-123";
  assert.ok(getEmbeddedWalletProvider() instanceof DeterministicTestnetWalletProvider);
  process.env.EMBEDDED_WALLET_APP_ID = "real-app-id";
  assert.ok(getEmbeddedWalletProvider() instanceof PrivyWalletProvider);
  [process.env.EMBEDDED_WALLET_PROVIDER, process.env.EMBEDDED_WALLET_APP_ID, process.env.EMBEDDED_WALLET_APP_SECRET] = prev;
});
