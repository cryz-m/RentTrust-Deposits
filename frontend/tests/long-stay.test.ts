import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";
import { reviewLongStayDeposit, type StayReviewDeps } from "../server/deposits/stay-review.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

function createStayReviewStore(status = "PENDING_REVIEW") {
  const deposit = {
    id: "dep_1",
    hostId: "host_1",
    status: "PENDING_FUND",
    checkInAt: new Date("2026-06-01T15:00:00Z"),
    checkoutAt: new Date("2026-07-16T15:00:00Z"),
    stayLengthDays: 45,
    stayReviewStatus: status,
    stayReviewNote: null as string | null,
    stayReviewedAt: null as Date | null,
    stayReviewedById: null as string | null,
  };
  const audits: Array<Record<string, unknown>> = [];
  const db: NonNullable<StayReviewDeps["db"]> = {
    depositRequest: {
      findUnique: async () => deposit,
      update: async ({ data }) => {
        Object.assign(deposit, data);
        return { ...deposit };
      },
    },
    auditEvent: { create: async ({ data }) => audits.push(data) },
  };
  return { deposit, audits, deps: { db } as StayReviewDeps };
}

test("long-stay review is restricted to mediators and records the decision", async () => {
  const { deposit, audits, deps } = createStayReviewStore();
  await assert.rejects(
    () => reviewLongStayDeposit({ depositRequestId: "dep_1", reviewerId: "host_1", reviewerRole: "HOST", decision: "APPROVE" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 403,
  );

  const approved = await reviewLongStayDeposit({
    depositRequestId: "dep_1",
    reviewerId: "med_1",
    reviewerRole: "ADMIN_MEDIATOR",
    decision: "APPROVE",
    note: "Contrato de temporada verificado.",
  }, deps);
  assert.equal(deposit.stayReviewStatus, "APPROVED");
  assert.equal(deposit.stayReviewedById, "med_1");
  assert.equal(approved.stayReviewStatus, "APPROVED");
  assert.equal(audits[0]?.eventType, "LONG_STAY_REVIEW_APPROVED");

  await assert.rejects(
    () => reviewLongStayDeposit({ depositRequestId: "dep_1", reviewerId: "med_1", reviewerRole: "ADMIN_MEDIATOR", decision: "REJECT" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 409,
  );
});

test("funding is blocked while a long stay review is pending and after rejection", async () => {
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", hostId: "host_1", guestId: "guest_1",
    amount: "250.000000", currency: "USDC", status: "PENDING_FUND" as DepositStatus,
    stayLengthDays: 45, stayReviewStatus: "PENDING_REVIEW" as string | null,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST_KEY" },
    property: { name: "Villa Azul", ...completeOnboarding() },
    escrowRecord: {
      id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1", engagementId: "rt_dep_1",
      deployTxHash: "tx_deploy", fundTxHash: null as string | null,
    },
  };
  const tw = createEscrowTestDeps();
  const deps: EscrowDeps = {
    ...tw.deps,
    platformAddress: tw.platformAddress,
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }) },
      escrowRecord: {
        upsert: async ({ create }) => ({ id: "esc_1", ...create }) as never,
        update: async ({ data }) => Object.assign(deposit.escrowRecord!, data),
      },
      auditEvent: { findFirst: async () => ({ id: "audit_terms" }) },
    },
    transitionStatus: async (input) => {
      deposit.status = input.toStatus as DepositStatus;
      return { ...deposit };
    },
  };

  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 409 && /review/i.test(error.message),
  );

  deposit.stayReviewStatus = "REJECTED";
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 409 && /rejected/i.test(error.message),
  );

  deposit.stayReviewStatus = "APPROVED";
  const funded = await fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps);
  assert.equal((funded.deposit as { status: string }).status, "FUNDED");
});
