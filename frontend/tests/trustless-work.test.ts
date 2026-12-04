import assert from "node:assert/strict";
import test from "node:test";
import { TrustlessWorkApiError, TrustlessWorkClient, type EscrowRoles } from "../lib/trustless-work.ts";

const ROLES: EscrowRoles = {
  approver: "GHOSTAPPROVER123",
  serviceProvider: "GGUESTPROVIDER123",
  releaseSigner: "GHOSTAPPROVER123",
  disputeResolver: "GMEDIATOR123",
  platformAddress: "GPLATFORM123",
  receiver: "GGUESTPROVIDER123",
};

const DEPLOY_BASE = { depositId: "dep_100", engagementId: "eng_100", title: "Deposit", description: "Stay", amount: "250", roles: ROLES };

test("returns deterministic simulated Testnet responses when API key is unset or placeholder", async () => {
  const first = await new TrustlessWorkClient({ apiKey: "" }).deployEscrow(DEPLOY_BASE);
  const second = await new TrustlessWorkClient({ apiKey: "replace-with-trustless-work-api-key" }).deployEscrow(DEPLOY_BASE);

  assert.equal(first.mode, "simulated");
  assert.equal(first.contractId, second.contractId);
  assert.equal(first.txHash, second.txHash);
  assert.ok(first.unsignedTransaction && first.signedTransaction);
});

test("sends Idempotency-Key headers and handles deploy, fund, release, and dispute", async () => {
  const calls: Array<{ url: string; key: string | null }> = [];
  const client = new TrustlessWorkClient({
    apiUrl: "https://mock.trustlesswork.test",
    apiKey: "tw_live_test_key",
    retryDelayMs: 0,
    fetchFn: async (url, init) => {
      calls.push({ url: String(url), key: new Headers(init?.headers).get("Idempotency-Key") });
      return new Response(JSON.stringify({ contractId: "C_ESCROW_1", txHash: "tx_ok", unsignedTransaction: "xdr_1" }), { status: 200 });
    },
  });

  const deployed = await client.deployEscrow({ ...DEPLOY_BASE, depositId: "dep_1" });
  await client.fundEscrow({ depositId: "dep_1", contractId: deployed.contractId, signer: ROLES.serviceProvider });
  await client.releaseFunds({ depositId: "dep_1", contractId: deployed.contractId, signer: ROLES.releaseSigner });
  await client.startDispute({ depositId: "dep_1", contractId: deployed.contractId, signer: ROLES.approver });

  assert.equal(deployed.mode, "live");
  assert.deepEqual(calls.map((c) => c.key), ["rt:dep_1:deployEscrow", "rt:dep_1:fundEscrow", "rt:dep_1:releaseFunds", "rt:dep_1:startDispute"]);
  assert.match(calls[0].url, /\/deployer\/single-release$/);
  assert.match(calls[3].url, /\/escrow\/single-release\/dispute-escrow$/);
});

test("retries transient 503 responses and succeeds on subsequent attempt", async () => {
  let attempts = 0;
  const client = new TrustlessWorkClient({
    apiKey: "tw_live_test_key",
    retryDelayMs: 0,
    fetchFn: async () => {
      attempts += 1;
      if (attempts < 3) return new Response(JSON.stringify({ message: "Service unavailable" }), { status: 503 });
      return new Response(JSON.stringify({ contractId: "C_ESCROW_2", status: "FUNDED" }), { status: 200 });
    },
  });

  const res = await client.getEscrow({ depositId: "dep_2", contractId: "C_ESCROW_2" });
  assert.equal(attempts, 3);
  assert.equal(res.status, "FUNDED");
});

test("does not retry 400 client errors and throws TrustlessWorkApiError", async () => {
  let attempts = 0;
  const client = new TrustlessWorkClient({
    apiKey: "tw_live_test_key",
    retryDelayMs: 0,
    fetchFn: async () => {
      attempts += 1;
      return new Response(JSON.stringify({ message: "Invalid contractId", code: "BAD_REQUEST" }), { status: 400 });
    },
  });

  await assert.rejects(
    () => client.releaseFunds({ depositId: "dep_3", contractId: "bad", signer: ROLES.releaseSigner }),
    (err: unknown) => err instanceof TrustlessWorkApiError && err.status === 400 && err.code === "BAD_REQUEST" && !err.retryable,
  );
  assert.equal(attempts, 1);
});
