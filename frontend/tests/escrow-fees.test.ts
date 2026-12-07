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
  assert.deepEqual(split, { distributable: 197.4, hostNet: 64.155, guestNet: 133.245, hostDistribution: 65, guestDistribution: 135 });
  assert.equal(Math.round((split.hostNet + split.guestNet) * 1e6) / 1e6, split.distributable);
  assert.equal(Math.round((split.hostDistribution + split.guestDistribution) * 1e6) / 1e6, 200, "gross distributions total the balance");
  // Uneven division still sums to the distributable and the balance (guest absorbs rounding).
  const odd = splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 33.33, depositGross: 100 });
  assert.equal(Math.round((odd.hostNet + odd.guestNet) * 1e6) / 1e6, odd.distributable);
  assert.equal(Math.round((odd.hostDistribution + odd.guestDistribution) * 1e6) / 1e6, 100);
  // Live evidence: balance 1, 1% platform fee, 30/70 split. Distributions are gross (sum 1), payouts net.
  const live = splitDistributable({ balance: 1, platformFeePercent: 1, hostGross: 0.3, depositGross: 1 });
  assert.equal(live.hostDistribution, 0.3);
  assert.equal(live.guestDistribution, 0.7);
  assert.equal(Math.round((live.hostDistribution + live.guestDistribution) * 1e6) / 1e6, 1);
  assert.equal(live.distributable, 0.987);
  // Live balances can carry 7 decimals; the guest remainder keeps the sum at stroop precision.
  const seven = splitDistributable({ balance: 1.2345678, platformFeePercent: 1, hostGross: 1, depositGross: 3 });
  assert.equal(seven.hostDistribution, 0.411522);
  assert.equal(seven.guestDistribution, 0.8230458);
  assert.equal(Math.round((seven.hostDistribution + seven.guestDistribution) * 1e7) / 1e7, 1.2345678);
  assert.throws(() => splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 101, depositGross: 100 }), /between 0/);
  assert.throws(() => splitDistributable({ balance: 100, platformFeePercent: 1, hostGross: 0, depositGross: 0 }), /greater than zero/);
});
