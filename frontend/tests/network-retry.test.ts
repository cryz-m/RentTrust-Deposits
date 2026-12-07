import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { TrustlessWorkApiError, TrustlessWorkClient } from "../lib/trustless-work.ts";
import { loadHorizonAccount, verifyHorizonTransactionSuccess } from "../server/stellar/transactions.ts";

const HASH = "c".repeat(64);
// Testnet E2E run hit a 10s Horizon connect timeout; tests must not sleep through the real backoff.
const noWait = { retryDelaysMs: [0, 0] };
const networkError = () => new TypeError("fetch failed");

/** Fails the first `failures` calls, then returns `body`. */
function flakyFetch(failures: number, body: unknown) {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    if (calls <= failures) throw networkError();
    return Response.json(body);
  }) as typeof fetch;
  return { fetchFn, calls: () => calls };
}

test("loadHorizonAccount retries a network failure once and twice, then succeeds", async () => {
  for (const failures of [1, 2]) {
    const { fetchFn, calls } = flakyFetch(failures, { sequence: "7", balances: [] });
    const account = await loadHorizonAccount(Keypair.random().publicKey(), fetchFn, noWait);
    assert.equal(account?.sequence, "7");
    assert.equal(calls(), failures + 1);
  }
});

test("verifyHorizonTransactionSuccess retries a transport error and still requires successful: true", async () => {
  const { fetchFn, calls } = flakyFetch(1, { successful: true });
  await assert.doesNotReject(() => verifyHorizonTransactionSuccess(HASH, fetchFn, noWait));
  assert.equal(calls(), 2);
});

test("TrustlessWorkClient.request retries a POST after a transport error and succeeds", async () => {
  const { fetchFn, calls } = flakyFetch(1, { unsignedTransaction: "AAAA" });
  const tw = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", retryDelayMs: 0, fetchFn });
  const res = await tw.fundEscrow({ depositId: "dep_1", contractId: "C", signer: Keypair.random().publicKey(), amount: 1 });
  assert.equal(res.unsignedTransaction, "AAAA");
  assert.equal(calls(), 2);
});

test("exhausted horizon retries rethrow the transport error", async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    throw networkError();
  }) as typeof fetch;
  await assert.rejects(() => loadHorizonAccount(Keypair.random().publicKey(), fetchFn, noWait), /fetch failed/);
  assert.equal(calls, 3, "one attempt plus two retries");
});

test("exhausted Trustless Work retries fail closed as a retryable network error", async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    throw networkError();
  }) as typeof fetch;
  const tw = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", retryDelayMs: 0, fetchFn });
  await assert.rejects(
    () => tw.fundEscrow({ depositId: "dep_1", contractId: "C", signer: Keypair.random().publicKey(), amount: 1 }),
    (error: unknown) => error instanceof TrustlessWorkApiError && error.code === "NETWORK_ERROR" && error.retryable && error.status === 503,
  );
  assert.equal(calls, 3, "MAX_RETRIES=2 means three attempts");
});
