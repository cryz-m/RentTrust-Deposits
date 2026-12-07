import assert from "node:assert/strict";
import test from "node:test";
import { Account, FeeBumpTransaction, Keypair, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { TrustlessWorkClient, type SendTransactionInput, type SentTransactionResponse, type UnsignedTransactionResponse } from "../lib/trustless-work.ts";
import { executeEscrowTx, type EscrowTwClient, type ResolvedEscrowTxDeps } from "../server/deposits/escrow-tx.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

const hex = (h: Uint8Array) => Buffer.from(h).toString("hex");

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const prev = Object.fromEntries(Object.keys(vars).map((k) => [k, env[k]]));
  Object.assign(env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete env[k];
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) if (v === undefined) delete env[k]; else env[k] = v;
  });
}

/** Unsigned stand-in shaped like a Trustless Work response; the source is the required signer. */
function unsigned(source: string, operation: string, mode: "live" | "simulated" = "live"): UnsignedTransactionResponse {
  const tx = new TransactionBuilder(new Account(source, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ name: `tw:${operation}`, value: "x" }))
    .setTimeout(300)
    .build();
  return { mode, unsignedTransaction: tx.toXDR() };
}

const innerOf = (signedXdr: unknown) => {
  const envelope = TransactionBuilder.fromXDR(String(signedXdr), Networks.TESTNET);
  assert.ok(envelope instanceof Transaction, "the inner transaction must not be a fee-bump envelope");
  return envelope;
};

test("a sponsored deploy goes through the TW helper with the inner XDR and returns its contract id", async () => {
  const sponsor = Keypair.random();
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: sponsor.secret() }, async () => {
    const tw = createEscrowTestDeps();
    const host = tw.userKey("host_1").publicKey();
    const deps: ResolvedEscrowTxDeps = {
      ...tw.deps,
      wrapFeeBump: async () => {
        throw new Error("a deploy must never build a fee-bump");
      },
    };
    const res = await executeEscrowTx(
      { depositId: "dep_1", operation: "deployEscrow", tx: unsigned(host, "deployEscrow"), signer: { kind: "user", userId: "host_1" } },
      deps,
    );

    assert.equal(tw.bumps.length, 0, "deploys are never fee-bumped");
    const call = tw.calls.find((c) => c.path === "/helper/send-transaction")!;
    const inner = innerOf(call.body.signedXdr);
    assert.equal(inner.source, host);
    assert.equal(res.txHash, hex(inner.hash()));
    assert.equal(res.contractId, "CESCROWTEST", "the TW helper returns the deployed contract id");
    assert.deepEqual(tw.sent.map((t) => [t.operation, t.source, t.sponsored]), [["deployEscrow", host, false]]);
    assert.deepEqual(tw.verified, [res.txHash]);
  });
});

test("a sponsored non-deploy operation is fee-bumped straight to Horizon, never through TW", async () => {
  const sponsor = Keypair.random();
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: sponsor.secret() }, async () => {
    const tw = createEscrowTestDeps();
    const host = tw.userKey("host_1").publicKey();
    const res = await executeEscrowTx(
      { depositId: "dep_1", operation: "fundEscrow", tx: unsigned(host, "fundEscrow"), signer: { kind: "user", userId: "host_1" } },
      tw.deps,
    );

    assert.deepEqual(tw.calls, [], "Trustless Work must not receive a fee-bump envelope");
    assert.equal(tw.bumps.length, 1, "the fee-bump envelope goes to Horizon exactly once");
    const bump = TransactionBuilder.fromXDR(tw.bumps[0], Networks.TESTNET);
    assert.ok(bump instanceof FeeBumpTransaction);
    assert.equal(bump.feeSource, sponsor.publicKey());
    assert.equal(res.txHash, hex(bump.hash()), "the submitted fee-bump hash is reported");
    assert.equal(res.contractId, null, "only deployEscrow has a contract id");
    assert.deepEqual(tw.sent.map((t) => [t.operation, t.source, t.sponsored]), [["fundEscrow", host, true]]);
    assert.deepEqual(tw.verified, [hex((bump as FeeBumpTransaction).innerTransaction.hash())], "Horizon confirms the inner hash");
  });
});

test("without a sponsor, deploy and non-deploy both go through the TW helper with the inner XDR", async () => {
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: undefined }, async () => {
    for (const operation of ["deployEscrow", "fundEscrow"]) {
      const tw = createEscrowTestDeps();
      const host = tw.userKey("host_1").publicKey();
      const res = await executeEscrowTx(
        { depositId: "dep_1", operation, tx: unsigned(host, operation), signer: { kind: "user", userId: "host_1" } },
        tw.deps,
      );

      assert.equal(tw.bumps.length, 0, `${operation}: nothing is submitted directly to Horizon`);
      const call = tw.calls.find((c) => c.path === "/helper/send-transaction")!;
      const inner = innerOf(call.body.signedXdr);
      assert.equal(inner.source, host);
      assert.equal(res.txHash, hex(inner.hash()));
      assert.equal(res.contractId, operation === "deployEscrow" ? "CESCROWTEST" : null);
      assert.deepEqual(tw.verified, [res.txHash]);
    }
  });
});

test("a simulated deploy goes through the TW helper with the inner XDR and never reaches Horizon", async () => {
  const sponsor = Keypair.random();
  await withEnv({ STELLAR_SPONSOR_SECRET_KEY: sponsor.secret() }, async () => {
    const tw = createEscrowTestDeps();
    const host = tw.userKey("host_1").publicKey();
    const simulated = new TrustlessWorkClient({ apiKey: "" });
    const sentXdr: string[] = [];
    const trustlessWork: EscrowTwClient = {
      sendTransaction: (input: SendTransactionInput & { txHash: string }): Promise<SentTransactionResponse> => {
        sentXdr.push(input.signedXdr);
        return simulated.sendTransaction(input);
      },
    } as unknown as EscrowTwClient;
    let submittedToHorizon = 0;
    const deps: ResolvedEscrowTxDeps = {
      ...tw.deps,
      trustlessWork,
      submitFeeBumpXdr: async () => { submittedToHorizon++; return { hash: "should-not-be-used" }; },
      verifyTx: async () => { throw new Error("simulated deploys must not be verified on Horizon"); },
    };

    const res = await executeEscrowTx(
      { depositId: "dep_1", operation: "deployEscrow", tx: unsigned(host, "deployEscrow", "simulated"), signer: { kind: "user", userId: "host_1" } },
      deps,
    );

    assert.equal(submittedToHorizon, 0);
    assert.equal(sentXdr.length, 1);
    assert.equal(innerOf(sentXdr[0]).source, host);
    assert.match(res.txHash, /^[a-f0-9]{64}$/);
    assert.match(String(res.contractId), /^C[A-F0-9]{55}$/);
  });
});
