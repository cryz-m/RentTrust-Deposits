import assert from "node:assert/strict";
import test from "node:test";
import { createOtpChallenge, generateOtpCode, verifyOtpChallenge } from "../server/auth/otp.ts";
import { runAutoReleaseCron } from "../server/cron/auto-release.ts";
import { proposePartialClaim } from "../server/deposits/claim.ts";
import { respondToPartialClaim } from "../server/deposits/claim-response.ts";
import { createDepositLink } from "../server/deposits/create.ts";
import { deployDepositEscrow, fundDepositEscrow } from "../server/deposits/escrow.ts";
import { cancelDepositBeforeCheckIn, extendDepositDates } from "../server/deposits/lifecycle.ts";
import { proposeInternalReviewResolution, recordPartyResolutionConsent } from "../server/deposits/mediation.ts";
import { approveAndReleaseDeposit } from "../server/deposits/release.ts";
import { createE2EDeps } from "./helpers/e2e-harness.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

async function setupFundedDeposit(amount = 250, reviewWindowHours = 48) {
  const e2e = createE2EDeps();
  const { store, deps, deriveKeypair } = e2e;
  await store.user.create({ data: { id: "host_1", email: "host@renttrust.cr", role: "HOST" } });
  await store.user.create({ data: { id: "guest_1", email: "guest@renttrust.cr", role: "GUEST" } });
  await store.user.create({ data: { id: "med_1", email: "mediator@renttrust.cr", role: "ADMIN_MEDIATOR" } });
  await store.property.create({ data: { id: "prop_1", hostId: "host_1", name: "Casa Tamarindo", reviewWindowHours, currency: "USDC", isActive: true, ...completeOnboarding() } });

  const checkInAt = new Date(Date.now() + 86_400_000);
  const checkoutAt = new Date(Date.now() + 4 * 86_400_000);
  const deposit = await createDepositLink("host_1", { propertyId: "prop_1", guestEmail: "guest@renttrust.cr", guestName: "Ana", amount, checkInAt, checkoutAt }, { db: store });

  const otpCode = generateOtpCode();
  const challenge = createOtpChallenge({ email: "guest@renttrust.cr", role: "GUEST", code: otpCode });
  const verified = verifyOtpChallenge(challenge.token, "guest@renttrust.cr", otpCode);
  assert.equal(verified.ok, true);

  await store.depositRequest.update({ where: { id: deposit.id }, data: { guestId: "guest_1" } });
  const hostPub = await deps.ensureWallet("host_1", "host@renttrust.cr");
  const guestPub = await deps.ensureWallet("guest_1", "guest@renttrust.cr");
  assert.equal(hostPub, deriveKeypair("host_1").publicKey);
  assert.equal(guestPub, deriveKeypair("guest_1").publicKey);

  await store.auditEvent.create({ data: { depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST", eventType: "TERMS_ACCEPTED" } });
  const deployed = await deployDepositEscrow({ depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST" }, deps);
  assert.ok(deployed.escrow.contractId.startsWith("C"));
  assert.ok(deployed.escrow.deployTxHash);

  const funded = await fundDepositEscrow({ depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST" }, deps);
  assert.equal((funded.deposit as { status: string }).status, "FUNDED");
  assert.ok(funded.escrow.fundTxHash);
  return { ...e2e, depositId: deposit.id, checkoutAt };
}

test("Scenario 1: Link -> OTP -> Wallet -> Deploy & Fund -> Host approve & release 100%", async () => {
  const { store, deps, depositId } = await setupFundedDeposit(300);
  const released = await approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", reason: "No damages" }, deps);

  assert.equal((released.deposit as { status: string }).status, "RELEASED");
  assert.ok(released.releaseTxHash);
  // Net of on-chain fees: 300 - 1% platform - 0.3% Trustless Work.
  assert.equal(released.escrow.releasedToGuestAmount, 296.1);
  assert.equal(released.escrow.feesWithheldAmount, 3.9);
  assert.equal(released.payout.status, "COMPLETED");
  assert.ok(store.audits.some((a) => a.depositRequestId === depositId && a.eventType === "DEPOSIT_RELEASED"));
});

test("Scenario 2: Fund -> Expired reviewDeadlineAt -> runAutoReleaseCron auto-releases", async () => {
  const { store, deps, depositId } = await setupFundedDeposit(200);
  const expiredAt = new Date(Date.now() - 60_000);
  await store.depositRequest.update({ where: { id: depositId }, data: { reviewDeadlineAt: expiredAt } });

  const cronResult = await runAutoReleaseCron(
    { now: new Date() },
    { db: store, releaseDeposit: (input) => approveAndReleaseDeposit(input, deps) },
  );

  assert.deepEqual(cronResult.releasedIds, [depositId]);
  assert.deepEqual(cronResult.errors, []);
  const finalDeposit = await store.depositRequest.findUnique({ where: { id: depositId } }) as { status: string };
  assert.equal(finalDeposit.status, "RELEASED");
  assert.ok(store.audits.some((a) => a.depositRequestId === depositId && a.eventType === "AUTO_RELEASED_TIMEOUT"));
});

test("Scenario 3: Fund -> Partial claim with evidence -> Guest accepts -> RESOLVED_SPLIT", async () => {
  const { store, deps, depositId } = await setupFundedDeposit(400);
  const ev = await store.evidenceFile.create({ data: { depositRequestId: depositId, uploaderId: "host_1", uploaderRole: "HOST", stage: "CHECKOUT_CLAIM", storageKey: "k1", mimeType: "image/jpeg", sizeBytes: 1024, sha256Hash: "abc", verifiedAt: new Date() } });

  const proposed = await proposePartialClaim({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: 120, reason: "Broken lamp", evidenceFileIds: [ev.id] }, { db: store });
  assert.equal((proposed.deposit as { status: string }).status, "CLAIM_PROPOSED");
  assert.equal(proposed.breakdown.guestRefundAmount, 280);

  const accepted = await respondToPartialClaim({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST", action: "ACCEPT" }, deps);
  assert.equal((accepted.deposit as { status: string }).status, "RESOLVED_SPLIT");
  // 394.8 distributable, split 120/280 of the gross.
  assert.equal(accepted.escrow?.releasedToHostAmount, 118.44);
  assert.equal(accepted.escrow?.releasedToGuestAmount, 276.36);
  assert.equal(accepted.escrow?.feesWithheldAmount, 5.2);
  assert.ok(accepted.escrow?.releaseTxHash);
});

test("Scenario 4: Fund -> Partial claim -> Guest disputes -> Internal review proposal -> Bilateral consent -> RESOLVED_SPLIT", async () => {
  const { store, deps, depositId } = await setupFundedDeposit(500);
  const hostEv = await store.evidenceFile.create({ data: { depositRequestId: depositId, uploaderId: "host_1", uploaderRole: "HOST", stage: "CHECKOUT_CLAIM", storageKey: "k2", mimeType: "image/jpeg", sizeBytes: 1024, sha256Hash: "def", verifiedAt: new Date() } });
  const guestEv = await store.evidenceFile.create({ data: { depositRequestId: depositId, uploaderId: "guest_1", uploaderRole: "GUEST", stage: "DISPUTE_RESPONSE", storageKey: "k3", mimeType: "image/jpeg", sizeBytes: 1024, sha256Hash: "ghi", verifiedAt: new Date() } });

  await proposePartialClaim({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", category: "KEYS", claimedAmount: 200, reason: "Lost smart key", evidenceFileIds: [hostEv.id] }, { db: store });
  const disputed = await respondToPartialClaim({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST", action: "DISPUTE", note: "Key was left in lockbox", evidenceFileIds: [guestEv.id] }, deps);
  assert.equal((disputed.deposit as { status: string }).status, "DISPUTE_OPEN");
  await store.depositRequest.update({ where: { id: depositId }, data: { assignedMediatorId: "med_1" } });

  const proposed = await proposeInternalReviewResolution({ depositRequestId: depositId, reviewerId: "med_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: 75, guestAmount: 425, justification: "Shared responsibility for lockbox" }, deps);
  assert.equal(proposed.claim.status, "PROPOSED_RESOLUTION");
  const hostConsent = await recordPartyResolutionConsent({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, deps);
  assert.equal(hostConsent.executed, false);
  const resolved = await recordPartyResolutionConsent({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" }, deps);
  assert.equal(resolved.executed, true);
  assert.equal((resolved.deposit as { status: string }).status, "RESOLVED_SPLIT");
  // 493.5 distributable, split 75/425 of the gross.
  assert.ok("escrow" in resolved && resolved.escrow);
  assert.equal(resolved.escrow.releasedToHostAmount, 74.025);
  assert.equal(resolved.escrow.releasedToGuestAmount, 419.475);
  assert.equal(resolved.escrow.feesWithheldAmount, 6.5);
  assert.ok(resolved.releaseTxHash);
  assert.ok(store.audits.some((a) => a.depositRequestId === depositId && a.eventType === "INTERNAL_REVIEW_PROPOSED"));
  assert.ok(store.audits.some((a) => a.depositRequestId === depositId && a.eventType === "DISPUTE_RESOLVED_SPLIT"));
});

test("Scenario 5: Pre-check-in cancellation (CANCELLED + refund) and stay extension (reviewDeadlineAt postponed)", async () => {
  const ext = await setupFundedDeposit(250, 48);
  const newCheckoutAt = new Date(ext.checkoutAt.getTime() + 2 * 86_400_000);
  const extended = await extendDepositDates({ depositRequestId: ext.depositId, actorId: "host_1", actorRole: "HOST", newCheckoutAt, reason: "Guest extended 2 nights" }, ext.deps);
  assert.equal(extended.reviewDeadlineAt.getTime(), newCheckoutAt.getTime() + 48 * 3600_000);
  assert.ok(ext.store.audits.some((a) => a.depositRequestId === ext.depositId && a.eventType === "STAY_EXTENDED"));

  const can = await setupFundedDeposit(250, 48);
  const cancelled = await cancelDepositBeforeCheckIn({ depositRequestId: can.depositId, actorId: "guest_1", actorRole: "GUEST", reason: "Flight cancelled" }, can.deps);
  assert.equal((cancelled.deposit as { status: string }).status, "CANCELLED");
  assert.ok(cancelled.releaseTxHash);
  assert.equal(cancelled.escrow?.releasedToGuestAmount, 246.75);
  assert.ok(can.store.audits.some((a) => a.depositRequestId === can.depositId && a.eventType === "DEPOSIT_CANCELLED"));
});
