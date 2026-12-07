import assert from "node:assert/strict";
import test from "node:test";
import { Account, FeeBumpTransaction, Keypair, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { StellarConfigurationError, checkSponsorXlmBalance, sponsorAccountAndUsdcTrustline, wrapFeeBumpTransaction } from "../server/stellar/sponsor.ts";
import { buildSponsoredOnboardingXdr } from "../server/stellar/transactions.ts";

const hex = (h: Uint8Array) => Buffer.from(h).toString("hex");
/** Raw 64-byte Ed25519 signature from a DecoratedSignature (hint + length-prefixed bytes). */
const sig = (s: { toXDR(): Uint8Array }) => Buffer.from(s.toXDR()).subarray(-64);
const SPONSOR = Keypair.random();
const USER = Keypair.random();
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const prev = Object.fromEntries(Object.keys(vars).map((k) => [k, env[k]]));
  Object.assign(env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete env[k];
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) if (v === undefined) delete env[k]; else env[k] = v;
  });
}

const signedInner = () => {
  const tx = new TransactionBuilder(new Account(USER.publicKey(), "10"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ name: "tw:approve", value: "dep_1" }))
    .setTimeout(300)
    .build();
  tx.sign(USER);
  return tx;
};

test("wrapFeeBumpTransaction builds a real FeeBumpTransaction paid and signed by the sponsor", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const inner = signedInner();
    const res = await wrapFeeBumpTransaction({ innerXdr: inner.toXDR(), maxFeeStroops: 50_000 });
    assert.equal(res.mode, "sponsored");
    const bump = TransactionBuilder.fromXDR(res.feeBumpXdr, Networks.TESTNET);
    assert.ok(bump instanceof FeeBumpTransaction);
    assert.equal(bump.feeSource, SPONSOR.publicKey());
    assert.equal(res.txHash, hex(bump.hash()));
    assert.ok(SPONSOR.verify(Buffer.from(bump.hash()), sig(bump.signatures[0])));
    assert.ok(USER.verify(Buffer.from(bump.innerTransaction.hash()), sig(bump.innerTransaction.signatures[0])));
  });
});

test("sponsored onboarding defaults to a 100_000 stroop base fee, above Testnet p90 surge", () => {
  const xdr = buildSponsoredOnboardingXdr({ sponsorPublicKey: SPONSOR.publicKey(), sponsorSequence: "1", targetPublicKey: USER.publicKey(), createAccount: true });
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
  assert.equal(tx.operations.length, 4, "begin sponsoring, createAccount, changeTrust, end sponsoring");
  assert.equal(tx.source, SPONSOR.publicKey(), "the sponsor pays the fee and the 1 XLM starting balance");
  assert.equal(Number((tx.operations[1] as Operation.CreateAccount).startingBalance), 1, "a created host starts with 1 XLM");
  assert.equal(Number(tx.fee), 100_000 * 4, "fee is per operation and must clear the ~95_722 stroop p90 surge");
  const custom = TransactionBuilder.fromXDR(
    buildSponsoredOnboardingXdr({ sponsorPublicKey: SPONSOR.publicKey(), sponsorSequence: "1", targetPublicKey: USER.publicKey(), createAccount: false, baseFeeStroops: 7_500 }),
    Networks.TESTNET,
  ) as Transaction;
  assert.equal(Number(custom.fee), 7_500 * custom.operations.length, "the base fee stays configurable");
});

test("wrapFeeBumpTransaction defaults to a 1_000_000 stroop ceiling for surge pricing", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const res = await wrapFeeBumpTransaction({ innerXdr: signedInner().toXDR() });
    assert.equal(res.maxFeeStroops, 1_000_000);
    const bump = TransactionBuilder.fromXDR(res.feeBumpXdr, Networks.TESTNET) as FeeBumpTransaction;
    assert.equal(Number(bump.fee), 1_000_000, "the cap covers the inner operation plus the fee-bump itself");
  });
});

test("wrapFeeBumpTransaction rejects garbage and unsigned envelopes", async () => {  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    await assert.rejects(() => wrapFeeBumpTransaction({ innerXdr: Buffer.from("not-a-tx").toString("base64") }));
    const unsigned = new TransactionBuilder(new Account(USER.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" })).setTimeout(30).build();
    await assert.rejects(() => wrapFeeBumpTransaction({ innerXdr: unsigned.toXDR() }), /must be signed/);
  });
});

test("without a sponsor the inner envelope is returned unchanged in dev and refused in production", async () => {
  const inner = signedInner();
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: undefined }, async () => {
    const res = await wrapFeeBumpTransaction({ innerXdr: inner.toXDR() });
    assert.equal(res.mode, "unsponsored");
    assert.equal(res.feeBumpXdr, inner.toXDR());
    assert.equal(res.txHash, hex(inner.hash()));
  });
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: undefined, NODE_ENV: "production" }, async () => {
    await assert.rejects(() => wrapFeeBumpTransaction({ innerXdr: inner.toXDR() }), StellarConfigurationError);
  });
});

function horizon(state: { target: { sequence: string; balances: unknown[] } | null }, submitted: string[]) {
  return (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith(`/accounts/${USER.publicKey()}`)) return state.target ? Response.json(state.target) : new Response("{}", { status: 404 });
    if (u.endsWith(`/accounts/${SPONSOR.publicKey()}`)) return Response.json({ sequence: "100", balances: [{ asset_type: "native", balance: "500" }] });
    if (u.endsWith("/transactions")) {
      const xdr = decodeURIComponent(String(init?.body).replace(/^tx=/, ""));
      submitted.push(xdr);
      return Response.json({ hash: hex(TransactionBuilder.fromXDR(xdr, Networks.TESTNET).hash()) });
    }
    return new Response("{}", { status: 500 });
  }) as typeof fetch;
}

test("sponsorAccountAndUsdcTrustline submits begin-sponsoring / createAccount(1) / changeTrust / end, signed by both", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async (xdr) => { const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET); tx.sign(USER); return tx.toXDR(); },
      fetchFn: horizon({ target: null }, submitted),
    });
    assert.equal(res.sponsored, true);
    assert.equal(submitted.length, 1);
    const tx = TransactionBuilder.fromXDR(submitted[0], Networks.TESTNET) as Transaction;
    assert.equal(tx.source, SPONSOR.publicKey());
    assert.deepEqual(tx.operations.map((o) => o.type), ["beginSponsoringFutureReserves", "createAccount", "changeTrust", "endSponsoringFutureReserves"]);
    const create = tx.operations[1] as Operation.CreateAccount;
    assert.equal(Number(create.startingBalance), 1, "the host needs XLM to pay the TW-helper deploy fee");
    const trust = tx.operations[2] as Operation.ChangeTrust;
    assert.equal(trust.source, USER.publicKey());
    assert.equal("issuer" in trust.line ? trust.line.issuer : "", USDC_ISSUER);
    assert.equal(res.txHash, hex(tx.hash()));
    const verified = (kp: Keypair) => tx.signatures.some((s) => kp.verify(Buffer.from(tx.hash()), sig(s)));
    assert.ok(verified(USER) && verified(SPONSOR));
  });
});

test("sponsorAccountAndUsdcTrustline is a no-op when the USDC trustline already exists", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async () => { throw new Error("must not sign"); },
      fetchFn: horizon({ target: { sequence: "5", balances: [{ asset_code: "USDC", asset_issuer: USDC_ISSUER, balance: "0" }] } }, submitted),
    });
    assert.deepEqual(res, { ready: true, sponsored: false });
    assert.equal(submitted.length, 0);
  });
});

const usdcTrustline = { asset_code: "USDC", asset_issuer: USDC_ISSUER, balance: "0" };
const targetWith = (nativeBalance: string | undefined, sequence = "5") => ({
  sequence,
  balances: [
    ...(nativeBalance === undefined ? [] : [{ asset_type: "native", balance: nativeBalance }]),
    usdcTrustline,
  ],
});

test("sponsorAccountAndUsdcTrustline tops a drained host up to 1 XLM with one sponsor payment", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async () => { throw new Error("must not sign"); },
      fetchFn: horizon({ target: targetWith("0.0000000") }, submitted),
    });
    assert.equal(res.ready, true);
    assert.equal(res.sponsored, false);
    assert.equal(submitted.length, 1, "exactly one top-up payment is submitted");
    const tx = TransactionBuilder.fromXDR(submitted[0], Networks.TESTNET) as Transaction;
    assert.equal(tx.source, SPONSOR.publicKey(), "the sponsor pays the payment fee");
    assert.equal(tx.operations.length, 1);
    const payment = tx.operations[0] as Operation.Payment;
    assert.equal(payment.type, "payment");
    assert.equal(payment.destination, USER.publicKey());
    assert.equal(payment.asset.isNative(), true);
    assert.equal(payment.amount, "1.0000000", "the host is refilled to the starting balance");
    assert.equal(res.txHash, hex(tx.hash()));
    assert.ok(SPONSOR.verify(Buffer.from(tx.hash()), sig(tx.signatures[0])));
  });
});

test("sponsorAccountAndUsdcTrustline leaves a host above the starting balance alone", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async () => { throw new Error("must not sign"); },
      fetchFn: horizon({ target: targetWith("2.5000000") }, submitted),
    });
    assert.deepEqual(res, { ready: true, sponsored: false });
    assert.equal(submitted.length, 0);
  });
});

test("sponsorAccountAndUsdcTrustline tops up only the shortfall", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async () => { throw new Error("must not sign"); },
      fetchFn: horizon({ target: targetWith("0.4000000") }, submitted),
    });
    assert.equal(submitted.length, 1);
    const payment = (TransactionBuilder.fromXDR(submitted[0], Networks.TESTNET) as Transaction).operations[0] as Operation.Payment;
    assert.equal(payment.amount, "0.6000000");
    assert.equal(res.txHash, hex(TransactionBuilder.fromXDR(submitted[0], Networks.TESTNET).hash()));
  });
});

test("sponsorAccountAndUsdcTrustline does not top up when the native balance entry is missing", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const submitted: string[] = [];
    const res = await sponsorAccountAndUsdcTrustline({
      targetPublicKey: USER.publicKey(),
      signAsTarget: async () => { throw new Error("must not sign"); },
      fetchFn: horizon({ target: targetWith(undefined) }, submitted),
    });
    assert.deepEqual(res, { ready: true, sponsored: false });
    assert.equal(submitted.length, 0, "an unknown balance must not spend sponsor funds");
  });
});

test("sponsorAccountAndUsdcTrustline refuses a low host without a sponsor instead of returning ready", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: undefined }, async () => {
    const submitted: string[] = [];
    await assert.rejects(
      () => sponsorAccountAndUsdcTrustline({
        targetPublicKey: USER.publicKey(),
        signAsTarget: async () => { throw new Error("must not sign"); },
        fetchFn: horizon({ target: targetWith("0.0000000") }, submitted),
      }),
      (error: unknown) => error instanceof StellarConfigurationError && /STELLAR_SPONSOR_SECRET_KEY/.test(error.message),
    );
    assert.equal(submitted.length, 0);
  });
});

test("checkSponsorXlmBalance detects low balance and logs a structured warning", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: SPONSOR.secret() }, async () => {
    const warn = console.warn;
    const logs: string[] = [];
    console.warn = (m: string) => logs.push(m);
    try {
      const fetchFn = (async () => Response.json({ sequence: "1", balances: [{ asset_type: "native", balance: "12.5" }] })) as typeof fetch;
      const low = await checkSponsorXlmBalance({ thresholdXlm: 20, fetchFn });
      assert.equal(low.isLow, true);
      assert.equal(low.publicKey, SPONSOR.publicKey());
      assert.ok(logs.some((l) => l.includes("stellar_sponsor_low_balance")));
    } finally {
      console.warn = warn;
    }
  });
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: undefined }, async () => {
    assert.equal((await checkSponsorXlmBalance()).configured, false);
  });
});
