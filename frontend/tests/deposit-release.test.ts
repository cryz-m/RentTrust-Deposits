import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { computePolicySettlement } from "../lib/fee-policy.ts";
import { EscrowServiceError, getEscrowErrorStatus } from "../server/deposits/escrow.ts";
import { approveAndReleaseDeposit, type ReleaseDepositDeps } from "../server/deposits/release.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

function createHarness(status: DepositStatus = "CHECKED_IN", withEscrow = true) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  const escrowRecord = withEscrow
    ? {
        id: "esc_1", depositRequestId: "dep_1", contractId: "CESCROWTEST", approverAddress: tw.userKey("host_1").publicKey(),
        serviceProviderAddress: tw.userKey("guest_1").publicKey(), releaseSignerAddress: tw.platform.releaseSigner.publicKey(),
        releaseTxHash: null as string | null, releasedToGuestAmount: "0" as unknown, resolvedAt: null as Date | null,
      }
    : null;
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com", amount: "250.000000", status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: null },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: null },
    escrowRecord,
  };
  const deps: ReleaseDepositDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }) },
      escrowRecord: { update: async ({ data }) => Object.assign(deposit.escrowRecord!, data) },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => data },
    },
    paymentRail: {
      initiatePayout: async (input) => {
        payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey });
        return { payoutId: "payout_1", depositRequestId: input.depositRequestId, method: input.method, status: "COMPLETED", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1", mode: "simulated" };
      },
    },
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, auditEvents, tw, payouts };
}

test("approveAndReleaseDeposit: host approves, platform release signer releases, DB and payout use the net amount", async () => {
  const { deps, auditEvents, tw, payouts } = createHarness("CHECKED_IN");
  const res = await approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", reason: "Clean checkout" }, deps);

  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [
    ["approveMilestone", tw.userKey("host_1").publicKey()],
    ["releaseFunds", tw.platform.releaseSigner.publicKey()],
  ]);
  assert.deepEqual(tw.calls.find((c) => c.path.endsWith("/approve-milestone"))!.body, { contractId: "CESCROWTEST", milestoneIndex: "0", approver: tw.userKey("host_1").publicKey() });
  assert.deepEqual(tw.calls.find((c) => c.path.endsWith("/release-funds"))!.body, { contractId: "CESCROWTEST", releaseSigner: tw.platform.releaseSigner.publicKey() });

  // 250 gross - 1% platform (2.5) - 0.3% Trustless Work (0.75) = 246.75 net from the escrow. Under the
  // 50/50 policy the host owes half the fees (1.625): RentTrust advances it, so the guest is paid 248.375.
  assert.equal(res.escrow.releasedToGuestAmount, 246.75);
  assert.equal(res.escrow.feesWithheldAmount, 3.25);
  assert.deepEqual(payouts, [{ amountUsd: 248.375, destinationPublicKey: tw.userKey("guest_1").publicKey() }]);
  const shown = computePolicySettlement({ depositGross: 250, retainedGross: 0, platformFeePercent: 1 }).guestNet;
  assert.equal(payouts[0].amountUsd, shown, "payout equals the net the guest UI displays");
  assert.match(String(res.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(res.escrow.releaseTxHash, res.releaseTxHash);
  assert.ok(res.escrow.resolvedAt instanceof Date);
  assert.equal(auditEvents[0].toStatus, "RELEASED");
  assert.equal(auditEvents[0].eventType, "DEPOSIT_RELEASED");
});

test("approveAndReleaseDeposit supports CHECKOUT_REVIEW and isAutoRelease timeout audit", async () => {
  const { deps, auditEvents } = createHarness("CHECKOUT_REVIEW");
  await approveAndReleaseDeposit({ depositRequestId: "dep_1", isAutoRelease: true }, deps);

  assert.equal(auditEvents[0].toStatus, "RELEASED");
  assert.equal(auditEvents[0].eventType, "AUTO_RELEASED_TIMEOUT");
  assert.equal(auditEvents[0].actorId, undefined);
});

test("approveAndReleaseDeposit rejects non-owner HOST with 403 and invalid state or missing escrow with 409", async () => {
  const wrongHost = createHarness("CHECKED_IN");
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_other", actorRole: "HOST" }, wrongHost.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);

  const invalidState = createHarness("DRAFT");
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, invalidState.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);

  const noEscrow = createHarness("CHECKED_IN", false);
  await assert.rejects(() => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, noEscrow.deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);
});

test("approveAndReleaseDeposit: production without a live rail fails with 503 before any escrow transaction", async () => {
  const { deps, auditEvents, tw, payouts } = createHarness("CHECKED_IN");
  delete (deps as { paymentRail?: unknown }).paymentRail;
  const previous = process.env.APP_ENV;
  process.env.APP_ENV = "production";
  try {
    await assert.rejects(
      () => approveAndReleaseDeposit({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps),
      (error: unknown) => getEscrowErrorStatus(error).status === 503 && /payment rail/i.test((error as Error).message),
    );
  } finally {
    if (previous === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = previous;
  }
  assert.equal(tw.sent.length, 0);
  assert.equal(payouts.length, 0);
  assert.equal(auditEvents.length, 0);
});
