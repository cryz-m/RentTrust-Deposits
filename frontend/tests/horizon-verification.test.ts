import assert from "node:assert/strict";
import test from "node:test";
import { verifyHorizonTransactionSuccess } from "../server/stellar/transactions.ts";

const HASH = "a".repeat(64);
const respond = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as typeof fetch;

test("Horizon verification accepts only transactions marked successful", async () => {
  await assert.doesNotReject(() => verifyHorizonTransactionSuccess(HASH, respond({ successful: true })));
  await assert.rejects(() => verifyHorizonTransactionSuccess(HASH, respond({ successful: false })), /failed on Horizon \(successful: false\)/);
});

test("Horizon verification fails closed when the lookup itself fails", async () => {
  await assert.rejects(() => verifyHorizonTransactionSuccess(HASH, respond({}, 500)), /Horizon transaction lookup failed \(500\)/);
});
