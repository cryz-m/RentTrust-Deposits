import assert from "node:assert/strict";
import test from "node:test";
import { computeEscrowFees, splitDistributable } from "../lib/escrow-fees.ts";

test("computeEscrowFees deducts the platform fee and the 0.3% Trustless Work fee", () => {
  assert.deepEqual(computeEscrowFees(250, 1), { gross: 250, platformFeePercent: 1, platformFee: 2.5, trustlessWorkFee: 0.75, net: 246.75 });
  assert.deepEqual(computeEscrowFees(100, 0), { gross: 100, platformFeePercent: 0, platformFee: 0, trustlessWorkFee: 0.3, net: 99.7 });
  assert.throws(() => computeEscrowFees(-1, 1), /non-negative/);
});

test("splitDistributable splits the post-fee balance in the agreed proportion and totals it exactly", () => {
  const split = splitDistributable({ balance: 200, platformFeePercent: 1, hostGross: 65, depositGross: 200 });
  assert.deepEqual(split, { distributable: 197.4, hostNet: 64.155, guestNet: 133.245 });
  assert.equal(Math.round((split.hostNet + split.guestNet) * 1e6) / 1e6, split.distributable);
  // Uneven division still sums to the distributable amount (guest absorbs rounding).
  const odd = splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 33.33, depositGross: 100 });
  assert.equal(Math.round((odd.hostNet + odd.guestNet) * 1e6) / 1e6, odd.distributable);
  assert.throws(() => splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 101, depositGross: 100 }), /between 0/);
  assert.throws(() => splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 0, depositGross: 0 }), /greater than zero/);
});
