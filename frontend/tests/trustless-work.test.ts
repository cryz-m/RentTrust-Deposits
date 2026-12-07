import assert from "node:assert/strict";
import test from "node:test";
import { Keypair, TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { TrustlessWorkApiError, TrustlessWorkClient, type EscrowRoles } from "../lib/trustless-work.ts";

const kp = () => Keypair.random().publicKey();
const ROLES: EscrowRoles = { approver: kp(), serviceProvider: kp(), receiver: kp(), releaseSigner: kp(), disputeResolver: kp(), platformAddress: kp() };

/**
 * Request schemas from https://dev.api.trustlesswork.com/docs-json (required + allowed properties).
 * The API validates with a whitelist, so unknown properties (e.g. our internal depositId) are bugs.
 */
const CONTRACT: Record<string, { required: string[]; allowed: string[] }> = {
  "/deployer/single-release": {
    required: ["signer", "engagementId", "title", "description", "roles", "amount", "platformFee", "milestones", "trustline"],
    allowed: ["signer", "engagementId", "title", "description", "roles", "amount", "platformFee", "milestones", "trustline", "receiverMemo"],
  },
  "/escrow/single-release/fund-escrow": { required: ["contractId", "signer", "amount"], allowed: ["contractId", "signer", "amount"] },
  "/escrow/single-release/approve-milestone": { required: ["contractId", "milestoneIndex", "approver"], allowed: ["contractId", "milestoneIndex", "approver"] },
  "/escrow/single-release/change-milestone-status": {
    required: ["contractId", "milestoneIndex", "newEvidence", "newStatus", "serviceProvider"],
    allowed: ["contractId", "milestoneIndex", "newEvidence", "newStatus", "serviceProvider"],
  },
  "/escrow/single-release/release-funds": { required: ["contractId", "releaseSigner"], allowed: ["contractId", "releaseSigner"] },
  "/escrow/single-release/dispute-escrow": { required: ["contractId", "signer"], allowed: ["contractId", "signer"] },
  "/escrow/single-release/resolve-dispute": { required: ["contractId", "disputeResolver", "distributions"], allowed: ["contractId", "disputeResolver", "distributions"] },
  "/helper/send-transaction": { required: ["signedXdr"], allowed: ["signedXdr"] },
};

function contractFetch(calls: Array<{ path: string; body: Record<string, unknown>; headers: Headers }>) {
  return (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ path, body, headers: new Headers(init?.headers) });
    const schema = CONTRACT[path];
    if (schema) {
      const missing = schema.required.filter((k) => body[k] === undefined);
      const unknown = Object.keys(body).filter((k) => !schema.allowed.includes(k));
      if (missing.length || unknown.length) return Response.json({ status: "FAILED", message: `missing=${missing} unknown=${unknown}` }, { status: 400 });
    }
    if (path === "/helper/send-transaction") return Response.json({ status: "SUCCESS", contractId: "CESCROW" });
    return Response.json({ status: "SUCCESS", unsignedTransaction: "AAAA" }, { status: 201 });
  }) as typeof fetch;
}

const live = (calls: Parameters<typeof contractFetch>[0], extra: Partial<ConstructorParameters<typeof TrustlessWorkClient>[0]> = {}) =>
  new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "tw_key", retryDelayMs: 0, fetchFn: contractFetch(calls), ...extra });

test("every write call matches the Swagger request schema (required fields, no unknown properties)", async () => {
  const calls: Parameters<typeof contractFetch>[0] = [];
  const tw = live(calls);
  const ref = { depositId: "dep_1", contractId: "CESCROW" };
  await tw.deployEscrow({ depositId: "dep_1", signer: ROLES.approver, engagementId: "rt_dep_1", title: "Deposit", description: "Stay", amount: 250, roles: ROLES });
  await tw.fundEscrow({ ...ref, signer: ROLES.serviceProvider, amount: 250 });
  await tw.approveMilestone({ ...ref, approver: ROLES.approver });
  await tw.changeMilestoneStatus({ ...ref, serviceProvider: ROLES.serviceProvider, newStatus: "Completed", newEvidence: "checkout ok" });
  await tw.releaseFunds({ ...ref, releaseSigner: ROLES.releaseSigner });
  await tw.startDispute({ ...ref, signer: ROLES.receiver });
  await tw.resolveDispute({ ...ref, disputeResolver: ROLES.disputeResolver, distributions: [{ address: ROLES.approver, amount: 50 }, { address: ROLES.receiver, amount: 196.75 }] });
  await tw.sendTransaction({ depositId: "dep_1", operation: "deployEscrow", signedXdr: "AAAA", txHash: "ab".repeat(32) });
  assert.equal(calls.length, 8);
  for (const c of calls) assert.ok(!("depositId" in c.body), `${c.path} must not leak depositId`);
});

test("deploy sends platformFee as a percent, trustline {address, symbol} and roles as an object", async () => {
  const calls: Parameters<typeof contractFetch>[0] = [];
  await live(calls, { platformFeePercent: 1 }).deployEscrow({ depositId: "dep_1", signer: ROLES.approver, engagementId: "rt_dep_1", title: "Deposit", description: "Stay", amount: 250, roles: ROLES });
  const body = calls[0].body;
  assert.equal(body.platformFee, 1);
  assert.equal(body.amount, 250);
  assert.deepEqual(body.trustline, { address: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", symbol: "USDC" });
  assert.deepEqual(body.roles, ROLES);
  assert.throws(() => new TrustlessWorkClient({ platformFeePercent: 100 }).platformFeePercent, /between 0 and 99/);
});

test("approve uses approver, release uses releaseSigner, resolve sends a distributions array", async () => {
  const calls: Parameters<typeof contractFetch>[0] = [];
  const tw = live(calls);
  await tw.approveMilestone({ depositId: "d", contractId: "C", approver: ROLES.approver });
  await tw.releaseFunds({ depositId: "d", contractId: "C", releaseSigner: ROLES.releaseSigner });
  await tw.resolveDispute({ depositId: "d", contractId: "C", disputeResolver: ROLES.disputeResolver, distributions: [{ address: ROLES.approver, amount: 10 }] });
  assert.deepEqual(calls[0].body, { contractId: "C", milestoneIndex: "0", approver: ROLES.approver });
  assert.deepEqual(calls[1].body, { contractId: "C", releaseSigner: ROLES.releaseSigner });
  assert.ok(Array.isArray(calls[2].body.distributions));
  assert.throws(() => tw.resolveDispute({ depositId: "d", contractId: "C", disputeResolver: ROLES.disputeResolver, distributions: [{ address: ROLES.approver, amount: 0 }] }), /greater than zero/);
});

test("getEscrow reads /helper/get-escrow-by-contract-ids and parses balance and flags", async () => {
  let url = "";
  const tw = new TrustlessWorkClient({
    apiUrl: "https://tw.test", apiKey: "k",
    fetchFn: (async (u: string) => { url = String(u); return Response.json([{ contractId: "C1", balance: 250, flags: { disputed: true } }]); }) as typeof fetch,
  });
  const state = await tw.getEscrow({ depositId: "d", contractId: "C1" });
  const params = new URL(url).searchParams;
  assert.equal(params.get("contractIds[]"), "C1", "TW v1 requires an array-style contractIds key");
  assert.equal(params.get("contractIds"), null, "the bare contractIds key is rejected by TW");
  assert.equal(params.get("validateOnChain"), "true");
  assert.equal(state.balance, 250);
  assert.equal(state.flags.disputed, true);

  const unknown = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", fetchFn: (async () => Response.json([{ contractId: "C1", balance: null, flags: {} }])) as typeof fetch });
  assert.equal((await unknown.getEscrow({ depositId: "d", contractId: "C1" })).balance, null, "a missing balance is unknown, not 0");
});

test("resolveDispute refuses an empty distributions list", () => {
  const tw = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", fetchFn: (async () => Response.json({})) as typeof fetch });
  assert.throws(() => tw.resolveDispute({ depositId: "d", contractId: "C", disputeResolver: ROLES.disputeResolver, distributions: [] }), /at least one distribution/);
});

test("sends Idempotency-Key headers per deposit and operation", async () => {
  const calls: Parameters<typeof contractFetch>[0] = [];
  const tw = live(calls);
  await tw.fundEscrow({ depositId: "dep_9", contractId: "C", signer: ROLES.serviceProvider, amount: 1 });
  await tw.sendTransaction({ depositId: "dep_9", operation: "fundEscrow", signedXdr: "AAAA", txHash: "h" });
  assert.deepEqual(calls.map((c) => c.headers.get("Idempotency-Key")), ["rt:dep_9:fundEscrow", "rt:dep_9:send:fundEscrow"]);
});

test("retries transient 503 and surfaces non-retryable 4xx and FAILED bodies as TrustlessWorkApiError", async () => {
  let attempts = 0;
  const flaky = new TrustlessWorkClient({
    apiUrl: "https://tw.test", apiKey: "k", retryDelayMs: 0,
    fetchFn: (async () => (++attempts < 2 ? new Response("{}", { status: 503 }) : Response.json({ unsignedTransaction: "AAAA" }))) as typeof fetch,
  });
  assert.equal((await flaky.releaseFunds({ depositId: "d", contractId: "C", releaseSigner: ROLES.releaseSigner })).unsignedTransaction, "AAAA");
  assert.equal(attempts, 2);

  const failing = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", retryDelayMs: 0, fetchFn: (async () => Response.json({ message: "Escrow not in dispute" }, { status: 400 })) as typeof fetch });
  await assert.rejects(() => failing.resolveDispute({ depositId: "d", contractId: "C", disputeResolver: ROLES.disputeResolver, distributions: [{ address: ROLES.approver, amount: 1 }] }), (e: unknown) => e instanceof TrustlessWorkApiError && e.status === 400 && !e.retryable);

  const failedBody = new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "k", retryDelayMs: 0, fetchFn: (async () => Response.json({ status: "FAILED", message: "boom" })) as typeof fetch });
  await assert.rejects(() => failedBody.startDispute({ depositId: "d", contractId: "C", signer: ROLES.receiver }), /boom/);
});

test("simulated mode builds a real, signable envelope from the required signer and is refused in production", async () => {
  const signer = Keypair.random();
  const sim = await new TrustlessWorkClient({ apiKey: "" }).releaseFunds({ depositId: "dep_1", contractId: "C", releaseSigner: signer.publicKey() });
  assert.equal(sim.mode, "simulated");
  const tx = TransactionBuilder.fromXDR(sim.unsignedTransaction, Networks.TESTNET);
  assert.equal("source" in tx ? tx.source : "", signer.publicKey());

  const prev = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  try {
    await assert.rejects(() => new TrustlessWorkClient({ apiKey: "replace-with-key" }).releaseFunds({ depositId: "d", contractId: "C", releaseSigner: signer.publicKey() }), (e: unknown) => e instanceof TrustlessWorkApiError && e.code === "TW_NOT_CONFIGURED");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prev;
  }
});
