import assert from "node:assert/strict";
import test from "node:test";
import { TrustlessWorkClient } from "../lib/trustless-work.ts";
import { resolveEscrowSplit } from "../server/deposits/escrow-split.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

const input = {
  depositId: "dep_1",
  contractId: "C_1",
  depositGross: 100,
  hostGross: 40,
  host: { id: "host_1", email: "host@example.com" },
  guest: { id: "guest_1", email: "guest@example.com" },
  alreadyDisputed: true,
  opener: { id: "guest_1", email: "guest@example.com" },
};

test("live escrow with an unknown balance rejects without resolving", async () => {
  const tw = createEscrowTestDeps();
  await assert.rejects(() => resolveEscrowSplit(input, tw.deps), /no confirmed balance to distribute \(mode: live\)/);
  assert.equal(tw.calls.filter((c) => c.path.endsWith("/resolve-dispute")).length, 0);
  assert.deepEqual(tw.sent, []);
});

test("live escrow with a zero balance rejects without resolving", async () => {
  const tw = createEscrowTestDeps({ balance: 0 });
  await assert.rejects(() => resolveEscrowSplit(input, tw.deps), /no confirmed balance to distribute \(mode: live\)/);
  assert.equal(tw.calls.filter((c) => c.path.endsWith("/resolve-dispute")).length, 0);
  assert.deepEqual(tw.sent, []);
});

test("live escrow splits the confirmed balance, not the product gross", async () => {
  const tw = createEscrowTestDeps({ balance: 80, platformFeePercent: 1 });
  tw.state.disputed = true;
  const res = await resolveEscrowSplit(input, tw.deps);
  // Balance 80: gross distributions 32/48 sum the balance; net 31.584/47.376 after 1% + 0.3%.
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("host_1").publicKey(), amount: 32 },
    { address: tw.userKey("guest_1").publicKey(), amount: 48 },
  ]);
  assert.equal(res.hostDistribution + res.guestDistribution, 80, "distributions sum the live balance");
  assert.equal(res.hostNet, 31.584);
  assert.equal(res.guestNet, 47.376);
  assert.equal(res.feesWithheld, 1.04);
  assert.equal(tw.verified.length, 1);
});

test("simulated escrow keeps the funded-gross fallback and resolves", async () => {
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const simulated = { ...tw.deps, trustlessWork: new TrustlessWorkClient({ apiKey: "replace-with-test-key", platformFeePercent: 1 }) };
  const res = await resolveEscrowSplit(input, simulated);
  // No ledger balance in simulated mode: gross 100 → distributions 40/60 sum 100; net 98.7.
  assert.equal(res.hostDistribution + res.guestDistribution, 100, "distributions sum the simulated balance");
  assert.equal(res.hostNet, 39.48);
  assert.equal(res.guestNet, 59.22);
  assert.equal(res.feesWithheld, 1.3);
  assert.match(res.resolveTxHash, /^[a-f0-9]{64}$/);
});
