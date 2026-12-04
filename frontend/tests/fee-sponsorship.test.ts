import assert from "node:assert/strict";
import test from "node:test";
import { deriveDeterministicStellarKeypair } from "../server/stellar/strkey.ts";
import {
  checkSponsorXlmBalance,
  isSponsorConfigured,
  sponsorAccountAndUsdcTrustline,
  wrapFeeBumpTransaction,
} from "../server/stellar/sponsor.ts";

const VALID_SPONSOR = deriveDeterministicStellarKeypair("sponsor-test", "unit-test-secret");
const USER_WALLET = deriveDeterministicStellarKeypair("user-0xlm", "unit-test-secret");

const restoreSponsorEnv = (prev: string | undefined) => {
  if (prev === undefined) delete process.env.STELLAR_SPONSOR_SECRET_KEY;
  else process.env.STELLAR_SPONSOR_SECRET_KEY = prev;
};

test("isSponsorConfigured rejects placeholders and accepts valid S StrKey", () => {
  const prev = process.env.STELLAR_SPONSOR_SECRET_KEY;
  delete process.env.STELLAR_SPONSOR_SECRET_KEY;
  assert.equal(isSponsorConfigured(), false);
  process.env.STELLAR_SPONSOR_SECRET_KEY = "replace-with-stellar-sponsor-secret";
  assert.equal(isSponsorConfigured(), false);
  process.env.STELLAR_SPONSOR_SECRET_KEY = "SINVALIDKEY";
  assert.equal(isSponsorConfigured(), false);
  process.env.STELLAR_SPONSOR_SECRET_KEY = VALID_SPONSOR.secretSeed;
  assert.equal(isSponsorConfigured(), true);
  restoreSponsorEnv(prev);
});

test("wrapFeeBumpTransaction runs in simulated mode and submits to Horizon when configured", async () => {
  const prev = process.env.STELLAR_SPONSOR_SECRET_KEY;
  process.env.STELLAR_SPONSOR_SECRET_KEY = "replace-with-sponsor";
  const innerXdr = Buffer.from("sample-inner-tx").toString("base64");

  const sim = await wrapFeeBumpTransaction({ innerXdr, maxFeeStroops: 50_000 });
  assert.equal(sim.mode, "simulated");
  assert.equal(sim.sponsorPublicKey, null);
  assert.equal(sim.maxFeeStroops, 50_000);
  assert.ok(sim.feeBumpXdr.length > innerXdr.length);

  process.env.STELLAR_SPONSOR_SECRET_KEY = VALID_SPONSOR.secretSeed;
  let calledUrl = "";
  const live = await wrapFeeBumpTransaction({
    innerXdr,
    fetchFn: async (url) => {
      calledUrl = String(url);
      return new Response(JSON.stringify({ hash: "horizon_tx_hash_123" }), { status: 200 });
    },
  });
  assert.equal(live.mode, "horizon");
  assert.equal(live.txHash, "horizon_tx_hash_123");
  assert.equal(live.sponsorPublicKey, VALID_SPONSOR.publicKey);
  assert.match(calledUrl, /\/transactions$/);
  restoreSponsorEnv(prev);
});

test("checkSponsorXlmBalance detects low balance and logs structured warning", async () => {
  const prev = process.env.STELLAR_SPONSOR_SECRET_KEY;
  process.env.STELLAR_SPONSOR_SECRET_KEY = VALID_SPONSOR.secretSeed;
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (msg: unknown) => warnings.push(String(msg));

  try {
    const low = await checkSponsorXlmBalance({
      thresholdXlm: 20,
      fetchFn: async () => new Response(JSON.stringify({ balances: [{ asset_type: "native", balance: "12.5000000" }] }), { status: 200 }),
    });
    assert.deepEqual({ isLow: low.isLow, balanceXlm: low.balanceXlm }, { isLow: true, balanceXlm: 12.5 });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /stellar_sponsor_low_balance/);

    const ok = await checkSponsorXlmBalance({
      thresholdXlm: 20,
      fetchFn: async () => new Response(JSON.stringify({ balances: [{ asset_type: "native", balance: "45.0000000" }] }), { status: 200 }),
    });
    assert.equal(ok.isLow, false);
    assert.equal(warnings.length, 1);
  } finally {
    console.warn = origWarn;
    restoreSponsorEnv(prev);
  }
});

test("sponsorAccountAndUsdcTrustline supports 0-XLM user onboarding", async () => {
  const prev = process.env.STELLAR_SPONSOR_SECRET_KEY;
  delete process.env.STELLAR_SPONSOR_SECRET_KEY;

  const sim = await sponsorAccountAndUsdcTrustline({ targetPublicKey: USER_WALLET.publicKey });
  assert.deepEqual(sim, { sponsored: true, publicKey: USER_WALLET.publicKey, mode: "simulated" });

  process.env.STELLAR_SPONSOR_SECRET_KEY = VALID_SPONSOR.secretSeed;
  const live = await sponsorAccountAndUsdcTrustline({
    targetPublicKey: USER_WALLET.publicKey,
    fetchFn: async (url, init) => {
      if (!init?.method || init.method === "GET") {
        assert.match(String(url), new RegExp(`/accounts/${USER_WALLET.publicKey}$`));
        return new Response("Not Found", { status: 404 });
      }
      return new Response(JSON.stringify({ hash: "trustline_tx_456" }), { status: 200 });
    },
  });
  assert.deepEqual(live, { sponsored: true, publicKey: USER_WALLET.publicKey, txHash: "trustline_tx_456", mode: "testnet" });
  restoreSponsorEnv(prev);
});
