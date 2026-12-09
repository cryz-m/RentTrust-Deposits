import assert from "node:assert/strict";
import test from "node:test";
import {
  createDepositPaymentIntent,
  PaymentIntentError,
  type PaymentIntentDeps,
} from "../server/payments/intent.ts";
import { TestnetMockRailProvider } from "../server/payments/rail-provider.ts";

function createHarness(currency: string) {
  let providerCalls = 0;
  const audits: Array<Record<string, unknown>> = [];
  const baseProvider = new TestnetMockRailProvider();
  const deps: PaymentIntentDeps = {
    db: {
      depositRequest: {
        findUnique: async () => ({
          id: "dep_1",
          hostId: "host_1",
          guestId: "guest_1",
          assignedMediatorId: null,
          guestEmail: "guest@example.com",
          amount: "1000.000000",
          currency,
          guest: { stellarPublicKey: "GGUESTTEST123" },
        }),
      },
      auditEvent: {
        create: async ({ data }) => {
          audits.push(data);
        },
      },
    },
    provider: {
      estimateFees: (input) => {
        providerCalls += 1;
        return baseProvider.estimateFees(input);
      },
      createDepositIntent: (input) => {
        providerCalls += 1;
        return baseProvider.createDepositIntent(input);
      },
    },
  };
  return { deps, audits, getProviderCalls: () => providerCalls };
}

test("createDepositPaymentIntent rejects non-USDC deposits (e.g. CRC) with 422 before quoting or creating an intent", async () => {
  for (const currency of ["CRC", "USD"]) {
    const { deps, audits, getProviderCalls } = createHarness(currency);
    await assert.rejects(
      () =>
        createDepositPaymentIntent(
          {
            userId: "guest_1",
            email: "guest@example.com",
            role: "GUEST",
            stellarPublicKey: "GGUESTTEST123",
          },
          { depositRequestId: "dep_1", method: "SINPE", feePolicy: "HOST_ABSORBS" },
          deps,
        ),
      (error: unknown) =>
        error instanceof PaymentIntentError && error.status === 422 && /USDC/i.test(error.message),
    );
    assert.equal(getProviderCalls(), 0);
    assert.equal(audits.length, 0);
  }
});

test("createDepositPaymentIntent creates intent and fee estimate for USDC deposits", async () => {
  const { deps } = createHarness("USDC");
  const result = await createDepositPaymentIntent(
    {
      userId: "guest_1",
      email: "guest@example.com",
      role: "GUEST",
      stellarPublicKey: "GGUESTTEST123",
    },
    { depositRequestId: "dep_1", method: "CARD", feePolicy: "GUEST_PAYS" },
    deps,
  );
  assert.equal(result.feeEstimate.grossAmount, 1000);
  assert.equal(result.intent.status, "PENDING_PAYMENT");
  assert.equal(result.intent.depositRequestId, "dep_1");
});
