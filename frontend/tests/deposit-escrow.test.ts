import assert from "node:assert/strict";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError, deployDepositEscrow, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";

function createHarness(status: DepositStatus = "DRAFT", withEscrow = false) {
  const auditEvents: Array<Record<string, unknown>> = [];
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", hostId: "host_1", guestId: "guest_1", amount: "250.000000", currency: "USDC", status,
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST_KEY" },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: null as string | null },
    property: { name: "Villa Azul" },
    escrowRecord: withEscrow ? { id: "esc_1", depositRequestId: "dep_1", contractId: "C_ESCROW_1", engagementId: "rt_dep_1", deployTxHash: "tx_deploy", fundTxHash: null } : null,
  };
  let deployedRoles: Record<string, string> | null = null;
  const signedBy: string[] = [];
  const deps: EscrowDeps = {
    db: {
      depositRequest: { findUnique: async () => deposit },
      escrowRecord: {
        upsert: async ({ create }) => ({ id: "esc_1", ...create }) as never,
        update: async ({ data }) => ({ ...deposit.escrowRecord!, ...data }),
      },
    },
    trustlessWork: {
      platformFeeBps: 100, disputeResolverAddress: "GMEDIATOR_KEY", platformAddress: "GPLATFORM_KEY",
      deployEscrow: async (input) => { deployedRoles = { ...input.roles }; return { mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "dW5zaWduZWQ=", txHash: "tx_deploy" }; },
      fundEscrow: async () => ({ mode: "simulated", contractId: "C_ESCROW_1", unsignedTransaction: "ZnVuZA==", txHash: "tx_fund" }),
    },
    ensureWallet: async (userId) => (userId === "guest_1" ? "GGUEST_KEY" : "GHOST_KEY"),
    signXdr: async (userId, xdr) => { signedBy.push(userId); return { signedXdr: `${xdr}_signed`, publicKey: userId === "guest_1" ? "GGUEST_KEY" : "GHOST_KEY" }; },
    wrapFeeBump: async ({ innerXdr }) => ({ feeBumpXdr: innerXdr, txHash: "tx_feebump", sponsorPublicKey: "GSPONSOR", maxFeeStroops: 100_000, mode: "simulated" }),
    transitionStatus: async (input) => { auditEvents.push(input as unknown as Record<string, unknown>); deposit.status = input.toStatus; return { ...deposit }; },
  };
  return { deps, auditEvents, getDeployedRoles: () => deployedRoles, signedBy };
}

test("deployDepositEscrow maps roles, signs XDR, upserts EscrowRecord, and transitions DRAFT -> PENDING_FUND", async () => {
  const { deps, auditEvents, getDeployedRoles, signedBy } = createHarness("DRAFT", false);
  const res = await deployDepositEscrow({ depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST" }, deps);

  assert.equal(res.escrow.contractId, "C_ESCROW_1");
  assert.deepEqual(getDeployedRoles(), {
    approver: "GHOST_KEY", serviceProvider: "GGUEST_KEY", releaseSigner: "GHOST_KEY",
    disputeResolver: "GMEDIATOR_KEY", platformAddress: "GPLATFORM_KEY", receiver: "GGUEST_KEY",
  });
  assert.deepEqual(signedBy, ["host_1"]);
  assert.equal(auditEvents[0].toStatus, "PENDING_FUND");
  assert.equal(auditEvents[0].eventType, "ESCROW_DEPLOYED");
});

test("fundDepositEscrow signs with guest wallet, records fundTxHash, and transitions PENDING_FUND -> FUNDED", async () => {
  const { deps, auditEvents, signedBy } = createHarness("PENDING_FUND", true);
  const res = await fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps);

  assert.equal(res.escrow.fundTxHash, "tx_fund");
  assert.deepEqual(signedBy, ["guest_1"]);
  assert.equal(auditEvents[0].toStatus, "FUNDED");
  assert.equal(auditEvents[0].eventType, "ESCROW_FUNDED");
});

test("rejects unauthorized actor and invalid deposit states", async () => {
  const { deps } = createHarness("DRAFT", false);
  await assert.rejects(() => deployDepositEscrow({ depositRequestId: "dep_1", actorId: "other_user", actorRole: "GUEST" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 403);
  await assert.rejects(() => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 409);
});
