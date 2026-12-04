import assert from "node:assert/strict";
import test from "node:test";
import {
  DEPOSIT_STATUSES,
  DEPOSIT_TRANSITIONS,
  InvalidDepositTransitionError,
  assertDepositTransition,
  canTransitionDepositStatus,
  getAllowedDepositTransitions,
  isTerminalDepositStatus,
} from "../lib/deposit-state-machine.ts";

test("happy path lifecycle transitions are allowed", () => {
  assert.equal(canTransitionDepositStatus("DRAFT", "PENDING_FUND"), true);
  assert.equal(canTransitionDepositStatus("PENDING_FUND", "FUNDED"), true);
  assert.equal(canTransitionDepositStatus("FUNDED", "CHECKED_IN"), true);
  assert.equal(canTransitionDepositStatus("CHECKED_IN", "CHECKOUT_REVIEW"), true);
  assert.equal(canTransitionDepositStatus("CHECKOUT_REVIEW", "RELEASED"), true);
});

test("claim and dispute transitions are allowed", () => {
  assert.equal(canTransitionDepositStatus("CHECKOUT_REVIEW", "CLAIM_PROPOSED"), true);
  assert.equal(canTransitionDepositStatus("CLAIM_PROPOSED", "RESOLVED_SPLIT"), true);
  assert.equal(canTransitionDepositStatus("CLAIM_PROPOSED", "DISPUTE_OPEN"), true);
  assert.equal(canTransitionDepositStatus("CLAIM_PROPOSED", "RELEASED"), true);
  assert.equal(canTransitionDepositStatus("DISPUTE_OPEN", "RESOLVED_SPLIT"), true);
  assert.equal(canTransitionDepositStatus("DISPUTE_OPEN", "RELEASED"), true);
});

test("self-transitions and invalid jumps are rejected", () => {
  for (const status of DEPOSIT_STATUSES) {
    assert.equal(canTransitionDepositStatus(status, status), false);
  }

  assert.equal(canTransitionDepositStatus("DRAFT", "FUNDED"), false);
  assert.equal(canTransitionDepositStatus("DRAFT", "CHECKED_IN"), false);
  assert.equal(canTransitionDepositStatus("PENDING_FUND", "CHECKED_IN"), false);
  assert.equal(canTransitionDepositStatus("CHECKED_IN", "CANCELLED"), false);
  assert.equal(canTransitionDepositStatus("DISPUTE_OPEN", "CHECKED_IN"), false);
});

test("terminal states reject all outgoing transitions", () => {
  const terminals = ["RELEASED", "RESOLVED_SPLIT", "CANCELLED"] as const;

  for (const terminal of terminals) {
    assert.equal(isTerminalDepositStatus(terminal), true);
    assert.deepEqual(getAllowedDepositTransitions(terminal), []);

    for (const target of DEPOSIT_STATUSES) {
      assert.equal(canTransitionDepositStatus(terminal, target), false);
    }
  }
});

test("assertDepositTransition throws InvalidDepositTransitionError on invalid transition", () => {
  assert.doesNotThrow(() => assertDepositTransition("DRAFT", "PENDING_FUND"));

  assert.throws(
    () => assertDepositTransition("DRAFT", "RELEASED"),
    (error: unknown) => {
      assert.ok(error instanceof InvalidDepositTransitionError);
      assert.equal(error.fromStatus, "DRAFT");
      assert.equal(error.toStatus, "RELEASED");
      assert.deepEqual(error.allowedStatuses, DEPOSIT_TRANSITIONS.DRAFT);
      return true;
    },
  );
});
