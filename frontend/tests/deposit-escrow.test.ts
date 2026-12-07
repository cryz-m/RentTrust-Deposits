import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError, deployDepositEscrow, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

function createHarness(status: DepositStatus = "DRAFT", withEscrow = false, assignedMediatorId: string | null = null) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const tw = createEscrowTestDeps();
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", hostId: "host_1", guestId: "guest_1", assignedMediatorId, amount: "250.000000", currency: "USDC", status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: null as string | null },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: null as string | null },
    property: { name: "Villa Azul" },
    escrowRecord: withEscrow ? { id: "esc_1", depositRequestId: "dep_1", contractId: "CESCROWTEST", engagementId: "rt_dep_1", deployTxHash: "tx_deploy", fundTxHash: null } : null,
  };
  let upserted: Record<string, unknown> | null = null;
  const deps: EscrowDeps = {
    ...tw.deps,
    platformAddress: tw.platformAddress,
    db: {
      depositRequest: { findUnique: async () => deposit },
      escrowRecord: {
        upsert: async ({ create }) => { upserted = create; return { id: "esc_1", ...create } as never; },
        update: async ({ data }) => ({ ...deposit.escrowRecord!, ...data }),
      },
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
