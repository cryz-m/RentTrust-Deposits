import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { TrustlessWorkApiError, TrustlessWorkClient } from "../lib/trustless-work.ts";
import { loadHorizonAccount, fetchWithRetry, verifyHorizonTransactionSuccess } from "../server/stellar/transactions.ts";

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

type StubResponse = { status?: number; body?: unknown; headers?: Record<string, string> };

/** Serves queued stub responses, then a 200 with `body` for every later call. */
function sequenceFetch(stubs: StubResponse[], body: unknown = {}) {
  let calls = 0;
  const fetchFn = (async () => {
    const stub = stubs[calls] ?? { body };
    calls += 1;
    return Response.json(stub.body ?? {}, { status: stub.status ?? 200, headers: stub.headers });
  }) as typeof fetch;
  return { fetchFn, calls: () => calls };
}

/** Always answers 404 so the caller has to exhaust its polling attempts. */
const always404 = () => sequenceFetch(Array.from({ length: 5 }, () => ({ status: 404 })));

/** Records requested waits without sleeping, so budget tests stay off real timers. */
function recordingSleep() {
  const waits: number[] = [];
  const sleepFn = (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  };
  return { waits, sleepFn };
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

test("loadHorizonAccount retries a rate-limited 429 and then succeeds", async () => {
  const { fetchFn, calls } = sequenceFetch([{ status: 429 }], { sequence: "9", balances: [] });
  const account = await loadHorizonAccount(Keypair.random().publicKey(), fetchFn, noWait);
  assert.equal(account?.sequence, "9");
  assert.equal(calls(), 2, "429 is retried once");
});

test("verifyHorizonTransactionSuccess retries a 503 and then succeeds", async () => {
  const { fetchFn, calls } = sequenceFetch([{ status: 503 }], { successful: true });
  await assert.doesNotReject(() => verifyHorizonTransactionSuccess(HASH, fetchFn, noWait));
  assert.equal(calls(), 2, "503 is retried once");
});

test("fetchWithRetry returns a plain 400 untouched", async () => {
  const { fetchFn, calls } = sequenceFetch([{ status: 400 }]);
  const res = await fetchWithRetry(fetchFn, "https://horizon.test/accounts/G", undefined, noWait);
  assert.equal(res.status, 400);
  assert.equal(calls(), 1, "4xx other than 429 is final");
});

test("verifyHorizonTransactionSuccess treats successful: false as final", async () => {
  const { fetchFn, calls } = sequenceFetch([{ body: { successful: false } }], { successful: true });
  await assert.rejects(() => verifyHorizonTransactionSuccess(HASH, fetchFn, noWait), /successful: false/);
  assert.equal(calls(), 1, "a later poll must never run");
});

test("verifyHorizonTransactionSuccess stops polling when the budget is exhausted", async () => {
  const bounded = always404();
  await assert.rejects(() => verifyHorizonTransactionSuccess(HASH, bounded.fetchFn, noWait, { budgetMs: 0 }), /was not found on Horizon/);
  assert.equal(bounded.calls(), 0, "a zero budget must not poll at all");

  // The same always-404 fetch with the default budget does reach every poll; the injected timer keeps it fast.
  const unbounded = always404();
  const { sleepFn } = recordingSleep();
  await assert.rejects(
    () => verifyHorizonTransactionSuccess(HASH, unbounded.fetchFn, { retryDelaysMs: [0, 0], sleepFn }),
    /was not found on Horizon/,
  );
  assert.equal(unbounded.calls(), 5, "the unbounded path polls five times");
  assert.ok(bounded.calls() < unbounded.calls(), "the exhausted budget polls fewer times");
});

test("fetchWithRetry honors a small Retry-After hint", async () => {
  const { waits, sleepFn } = recordingSleep();
  const { fetchFn, calls } = sequenceFetch([{ status: 429, headers: { "retry-after": "2" } }]);
  const res = await fetchWithRetry(fetchFn, "https://horizon.test/x", undefined, { retryDelaysMs: [7], retryAfterCapMs: 5_000, sleepFn });
  assert.equal(res.status, 200);
  assert.equal(calls(), 2);
  assert.deepEqual(waits, [2_000], "the server hint wins over the configured delay");
});

test("fetchWithRetry caps Retry-After and ignores a malformed value", async () => {
  const capped = recordingSleep();
  const first = sequenceFetch([{ status: 503, headers: { "retry-after": "120" } }]);
  await fetchWithRetry(first.fetchFn, "https://horizon.test/x", undefined, { retryDelaysMs: [0], retryAfterCapMs: 2_000, sleepFn: capped.sleepFn });
  assert.deepEqual(capped.waits, [2_000], "120s is capped at 2s");

  const malformed = recordingSleep();
  const second = sequenceFetch([{ status: 429, headers: { "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT" } }]);
  await fetchWithRetry(second.fetchFn, "https://horizon.test/x", undefined, { retryDelaysMs: [9], retryAfterCapMs: 5_000, sleepFn: malformed.sleepFn });
  assert.deepEqual(malformed.waits, [9], "an HTTP-date is ignored in favor of the configured delay");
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
