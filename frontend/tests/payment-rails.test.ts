import assert from "node:assert/strict";
import test from "node:test";
import { getPaymentRailProvider, TestnetMockRailProvider } from "../server/payments/rail-provider.ts";

test("estimateFees calculates zero fees for SINPE across all absorption policies", () => {
  const provider = new TestnetMockRailProvider();
  for (const policy of ["HOST_ABSORBS", "GUEST_PAYS", "PLATFORM_ABSORBS"] as const) {
    assert.deepEqual(provider.estimateFees({ amountUsd: 250, method: "SINPE", policy }), {
      method: "SINPE",
      policy,
      grossAmount: 250,
      feeAmount: 0,
      netUsdcAmount: 250,
      guestChargedAmount: 250,
      hostFeeAmount: 0,
    });
  }
});

test("estimateFees applies 2.9% + $0.30 for CARD across all three FeeAbsorptionPolicy modes", () => {
  const provider = new TestnetMockRailProvider();

  const hostAbsorbs = provider.estimateFees({ amountUsd: 100, method: "CARD", policy: "HOST_ABSORBS" });
  assert.deepEqual(
    { fee: hostAbsorbs.feeAmount, guest: hostAbsorbs.guestChargedAmount, host: hostAbsorbs.hostFeeAmount, net: hostAbsorbs.netUsdcAmount },
    { fee: 3.2, guest: 100, host: 3.2, net: 100 },
  );

  const guestPays = provider.estimateFees({ amountUsd: 100, method: "CARD", policy: "GUEST_PAYS" });
  assert.deepEqual(
    { fee: guestPays.feeAmount, guest: guestPays.guestChargedAmount, host: guestPays.hostFeeAmount, net: guestPays.netUsdcAmount },
    { fee: 3.2, guest: 103.2, host: 0, net: 100 },
  );

  const platformAbsorbs = provider.estimateFees({ amountUsd: 100, method: "CARD", policy: "PLATFORM_ABSORBS" });
  assert.deepEqual(
    { fee: platformAbsorbs.feeAmount, guest: platformAbsorbs.guestChargedAmount, host: platformAbsorbs.hostFeeAmount, net: platformAbsorbs.netUsdcAmount },
    { fee: 3.2, guest: 100, host: 0, net: 100 },
  );
});

test("createDepositIntent returns deterministic intent IDs and fee breakdown", async () => {
  const provider = new TestnetMockRailProvider();
  const input = { depositRequestId: "dep_901", amountUsd: 200, method: "CARD" as const, policy: "GUEST_PAYS" as const, guestPublicKey: "GGUESTTEST123" };
  const first = await provider.createDepositIntent(input);
  const second = await provider.createDepositIntent(input);

  assert.equal(first.intentId, second.intentId);
  assert.match(first.intentId, /^intent_[a-f0-9]{16}$/);
  assert.equal(first.status, "PENDING_PAYMENT");
  assert.equal(first.feeEstimate.guestChargedAmount, 206.1);
  assert.equal(first.mode, "simulated");
});

test("confirmDeposit simulates Testnet USDC delivery to guestPublicKey", async () => {
  const provider = new TestnetMockRailProvider();
  const confirmed = await provider.confirmDeposit({
    intentId: "intent_abc123",
    depositRequestId: "dep_901",
    amountUsd: 200,
    method: "SINPE",
    guestPublicKey: "GGUESTTEST123",
  });

  assert.equal(confirmed.status, "CONFIRMED");
  assert.equal(confirmed.usdcAmount, 200);
  assert.equal(confirmed.destinationPublicKey, "GGUESTTEST123");
  assert.equal(confirmed.network, "TESTNET");
  assert.match(confirmed.txHash, /^sim_usdc_[a-f0-9]{16}$/);
});

test("initiatePayout simulates off-ramp payout and getPaymentRailProvider returns singleton", async () => {
  const first = getPaymentRailProvider();
  assert.equal(first, getPaymentRailProvider());

  const payout = await first.initiatePayout({ depositRequestId: "dep_901", amountUsd: 150, method: "SINPE", destinationPublicKey: "GHOSTTEST456" });
  assert.equal(payout.status, "COMPLETED");
  assert.equal(payout.amountUsd, 150);
  assert.match(payout.payoutId, /^payout_[a-f0-9]{16}$/);
  assert.match(payout.settlementReference, /^ref_[a-f0-9]{16}$/);
});
