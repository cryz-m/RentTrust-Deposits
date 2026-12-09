import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import type { OnboardingPropertySnapshot } from "../lib/property-onboarding.ts";
import { TrustlessWorkClient } from "../lib/trustless-work.ts";
import { EscrowServiceError, deployDepositEscrow, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

type HarnessProperty = OnboardingPropertySnapshot & { name: string };

function createHarness(
  status: DepositStatus = "DRAFT",
  withEscrow = false,
  third: string | null | HarnessProperty = null,
  currency = "USDC",
) {
  const assignedMediatorId = typeof third === "string" ? third : null;
  const property: HarnessProperty =
    third && typeof third === "object" ? third : { name: "Villa Azul", ...completeOnboarding() };
  const auditEvents: Array<Record<string, unknown>> = [];
  const tw = createEscrowTestDeps();
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", hostId: "host_1", guestId: "guest_1", assignedMediatorId, amount: "250.000000", currency, status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: null as string | null },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: null as string | null },
    property,
    escrowRecord: withEscrow ? { id: "esc_1", depositRequestId: "dep_1", contractId: "CESCROWTEST", engagementId: "rt_dep_1", deployTxHash: "tx_deploy", fundTxHash: null } : null,
  };
  let upserted: Record<string, unknown> | null = null;
  const deps: EscrowDeps = {
    ...tw.deps,
    platformAddress: tw.platformAddress,
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: async () => ({ count: 1 }) },
      escrowRecord: {
        upsert: async ({ create }) => { upserted = create; return { id: "esc_1", ...create } as never; },
        update: async ({ data }) => ({ ...deposit.escrowRecord!, ...data }),
      },
      auditEvent: { findFirst: async () => ({ id: "audit_terms" }) },
    },
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, auditEvents, tw, getUpserted: () => upserted };
}

test("deployDepositEscrow gives release and dispute roles to platform keys, never to the host", async () => {
  const { deps, auditEvents, tw, getUpserted } = createHarness("DRAFT", false);
  const res = await deployDepositEscrow({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps);

  const deploy = tw.calls.find((c) => c.path === "/deployer/single-release")!;
  const host = tw.userKey("host_1").publicKey();
  const guest = tw.userKey("guest_1").publicKey();
  assert.deepEqual(deploy.body.roles, {
    approver: host, serviceProvider: guest, receiver: guest,
    releaseSigner: tw.platform.releaseSigner.publicKey(), disputeResolver: tw.platform.disputeResolver.publicKey(),
    platformAddress: tw.platformAddress(),
  });
  assert.equal(deploy.body.signer, host);
  assert.equal(deploy.body.amount, 250);
  assert.equal(deploy.body.platformFee, 1);
  assert.notEqual((deploy.body.roles as Record<string, string>).releaseSigner, host);
  assert.notEqual((deploy.body.roles as Record<string, string>).disputeResolver, host);

  assert.equal(res.escrow.contractId, "CESCROWTEST");
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["deployEscrow", host]]);
  assert.match(String(res.escrow.deployTxHash), /^[a-f0-9]{64}$/);
  assert.equal(getUpserted()!.platformFeeBps, 100);
  assert.equal(auditEvents[0].toStatus, "PENDING_FUND");
  assert.equal(auditEvents[0].eventType, "ESCROW_DEPLOYED");
});

test("fundDepositEscrow sends the amount, signs with the guest wallet and records the real tx hash", async () => {
  const { deps, auditEvents, tw } = createHarness("PENDING_FUND", true);
  const res = await fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps);

  const fund = tw.calls.find((c) => c.path === "/escrow/single-release/fund-escrow")!;
  assert.deepEqual(fund.body, { contractId: "CESCROWTEST", signer: tw.userKey("guest_1").publicKey(), amount: 250 });
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["fundEscrow", tw.userKey("guest_1").publicKey()]]);
  assert.match(String(res.escrow.fundTxHash), /^[a-f0-9]{64}$/);
  assert.equal(auditEvents[0].toStatus, "FUNDED");
  assert.equal(auditEvents[0].eventType, "ESCROW_FUNDED");
});

test("rejects unauthorized actor and invalid deposit states", async () => {
  const { deps } = createHarness("DRAFT", false);
  await assert.rejects(() => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "other_user", actorRole: "GUEST" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);
  await assert.rejects(() => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);
});

test("fundDepositEscrow refuses HOST, ADMIN_MEDIATOR and unrelated guests before building any transaction", async () => {
  for (const actor of [
    { actorId: "host_1", actorRole: "HOST" as const },
    { actorId: "admin_1", actorRole: "ADMIN_MEDIATOR" as const },
    { actorId: "guest_2", actorRole: "GUEST" as const },
  ]) {
    const { deps, tw, auditEvents } = createHarness("PENDING_FUND", true);
    await assert.rejects(
      () => fundDepositEscrow({ depositRequestId: "dep_1", ...actor }, deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
    );
    assert.deepEqual(tw.calls, [], `${actor.actorRole} must not reach Trustless Work`);
    assert.deepEqual(tw.sent, [], `${actor.actorRole} must not submit a transaction`);
    assert.deepEqual(tw.verified, []);
    assert.equal(auditEvents.length, 0);
  }
});

test("fundDepositEscrow fails closed when Horizon does not confirm the live transaction", async () => {
  const { deps, tw, auditEvents } = createHarness("PENDING_FUND", true);
  const verified: string[] = [];
  const failing: EscrowDeps = {
    ...deps,
    verifyTx: async (txHash) => {
      verified.push(txHash);
      throw new Error(`Transaction ${txHash} failed on Horizon (successful: false).`);
    },
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, failing),
    /failed on Horizon/,
  );
  assert.deepEqual(verified, [tw.sent.find((t) => t.operation === "fundEscrow")!.txHash]);
  assert.equal(auditEvents.length, 0, "a failed live transaction must not transition the deposit");
});

test("fundDepositEscrow skips Horizon verification for simulated transactions", async () => {
  const { deps, auditEvents } = createHarness("PENDING_FUND", true);
  const simulated: EscrowDeps = {
    ...deps,
    trustlessWork: new TrustlessWorkClient({ apiKey: "replace-with-test-key", platformFeePercent: 1 }),
    verifyTx: async () => {
      throw new Error("simulated transactions must not be verified on Horizon");
    },
  };
  const res = await fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, simulated);
  assert.match(String(res.escrow.fundTxHash), /^[a-f0-9]{64}$/);
  assert.equal(auditEvents[0].toStatus, "FUNDED");
});

test("deploying and funding are blocked when the host onboarding gate is incomplete", async () => {
  const { deps } = createHarness("DRAFT", false, {
    name: "Villa Azul",
    ictVerificationStatus: "NOT_SUBMITTED",
    swornDeclarationAcceptedAt: null,
    documents: [],
  });
  await assert.rejects(
    () => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 422 && /onboarding is incomplete/i.test(error.message),
  );

  const { deps: fundDeps } = createHarness("PENDING_FUND", true, {
    name: "Villa Azul",
    ictVerificationStatus: "NOT_SUBMITTED",
    swornDeclarationAcceptedAt: null,
    documents: [],
  });
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, fundDeps),
    (error: unknown) => error instanceof EscrowServiceError && error.status === 422 && /onboarding is incomplete/i.test(error.message),
  );
});

test("admin mediator actions are limited to cases explicitly assigned to them", async () => {
  const assigned = createHarness("DRAFT", false, "med_1");
  await assert.rejects(
    () => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "med_2", actorRole: "ADMIN_MEDIATOR" }, assigned.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );
  const deployed = await deployDepositEscrow({ depositRequestId: "dep_1", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, assigned.deps);
  assert.equal(deployed.escrow.contractId, "CESCROWTEST");

  const unassigned = createHarness("DRAFT", false, null);
  await assert.rejects(
    () => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, unassigned.deps),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 403,
  );
});

test("deployDepositEscrow and fundDepositEscrow reject legacy non-USDC (e.g. CRC) deposits with 422 before touching Trustless Work", async () => {
  for (const currency of ["CRC", "USD"]) {
    const deployHarness = createHarness("PENDING_FUND", false, null, currency);
    await assert.rejects(
      () => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deployHarness.deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 422 && /USDC/i.test(e.message),
    );
    assert.deepEqual(deployHarness.tw.calls, []);
    assert.deepEqual(deployHarness.tw.sent, []);
    assert.equal(deployHarness.auditEvents.length, 0);

    const fundWithoutEscrow = createHarness("PENDING_FUND", false, null, currency);
    await assert.rejects(
      () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, fundWithoutEscrow.deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 422 && /USDC/i.test(e.message),
    );
    assert.deepEqual(fundWithoutEscrow.tw.calls, []);
    assert.deepEqual(fundWithoutEscrow.tw.sent, []);
    assert.equal(fundWithoutEscrow.auditEvents.length, 0);

    const fundWithEscrow = createHarness("PENDING_FUND", true, null, currency);
    await assert.rejects(
      () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, fundWithEscrow.deps),
      (e: unknown) => e instanceof EscrowServiceError && e.status === 422 && /USDC/i.test(e.message),
    );
    assert.deepEqual(fundWithEscrow.tw.calls, []);
    assert.deepEqual(fundWithEscrow.tw.sent, []);
    assert.equal(fundWithEscrow.auditEvents.length, 0);
  }
});
