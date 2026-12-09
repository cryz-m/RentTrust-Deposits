import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_CATEGORIES,
  CLAIM_CATEGORY_LABELS,
  buildFiscalReceiptBreakdown,
  isClaimCategory,
} from "../lib/legal-cr.ts";
import { proposePartialClaim, type ClaimDb } from "../server/deposits/claim.ts";
import { respondToPartialClaim, type ClaimResponseDeps } from "../server/deposits/claim-response.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import { resolveDisputeSplit, type MediationDeps } from "../server/deposits/mediation.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

// Same compare-and-swap contract the escrow operation claim expects from Prisma's updateMany.
function claimUpdateMany(deposit: Record<string, unknown>) {
  return async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    if (where.id !== deposit.id) return { count: 0 };
    for (const [key, expected] of Object.entries(where)) {
      if (key === "id") continue;
      if (key === "status") {
        if (!(expected as { in: unknown[] }).in.includes(deposit.status)) return { count: 0 };
        continue;
      }
      const actual = deposit[key] ?? null;
      const same = expected instanceof Date && actual instanceof Date ? expected.getTime() === actual.getTime() : actual === expected;
      if (!same) return { count: 0 };
    }
    Object.assign(deposit, data);
    return { count: 1 };
  };
}

const FORBIDDEN_IVA_LABEL = ["exenta", "de", "iva"].join(" ");

test("custodyLabel uses 'no sujeta / fuera del hecho generador' and avoids legacy exempt wording", () => {
  for (const retainedAmount of [0, 50]) {
    const r = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount, currency: "USDC" });
    assert.ok(!r.custodyLabel.toLowerCase().includes(FORBIDDEN_IVA_LABEL));
    assert.ok(!r.summaryText.toLowerCase().includes(FORBIDDEN_IVA_LABEL));
    assert.match(r.custodyLabel, /no sujeta \/ fuera del hecho generador del IVA mientras sea reembolsable/i);
    assert.match(r.summaryText, /no sujeta \/ fuera del hecho generador/i);
  }
});

test("ClaimCategory exports, labels, validation, and parsing cover all 4 fiscal categories", () => {
  assert.deepEqual(CLAIM_CATEGORIES, [
    "DAMAGE",
    "KEYS",
    "EXTRA_CONSUMPTION",
    "UNPAID_RENT",
  ]);
  assert.equal(isClaimCategory("DAMAGE"), true);
  assert.equal(isClaimCategory("KEYS"), true);
  assert.equal(isClaimCategory("EXTRA_CONSUMPTION"), true);
  assert.equal(isClaimCategory("UNPAID_RENT"), true);
  assert.equal(isClaimCategory("OTHER"), false);
  assert.equal(isClaimCategory("INVALID"), false);

  assert.ok(CLAIM_CATEGORY_LABELS.DAMAGE);
  assert.ok(CLAIM_CATEGORY_LABELS.KEYS);
  assert.ok(CLAIM_CATEGORY_LABELS.EXTRA_CONSUMPTION);
  assert.ok(CLAIM_CATEGORY_LABELS.UNPAID_RENT);
});

test("buildFiscalReceiptBreakdown produces category-specific invoiceNotice for all 4 categories", () => {
  const extra = buildFiscalReceiptBreakdown({
    depositAmount: 300,
    retainedAmount: 80,
    currency: "USDC",
    claimCategory: "EXTRA_CONSUMPTION",
  });
  assert.match(String(extra.invoiceNotice), /comprobante electrónico/i);
  assert.match(String(extra.invoiceNotice), /Hacienda/i);
  assert.match(String(extra.invoiceNotice), /13%/);
  assert.match(String(extra.invoiceNotice), /\$80\.00 USD/);

  const unpaid = buildFiscalReceiptBreakdown({
    depositAmount: 300,
    retainedAmount: 120,
    currency: "USDC",
    claimCategory: "UNPAID_RENT",
  });
  assert.match(String(unpaid.invoiceNotice), /comprobante electrónico/i);
  assert.match(String(unpaid.invoiceNotice), /Hacienda/i);
  assert.match(String(unpaid.invoiceNotice), /13%/);
  assert.match(String(unpaid.invoiceNotice), /\$120\.00 USD/);

  const damage = buildFiscalReceiptBreakdown({
    depositAmount: 300,
    retainedAmount: 90,
    currency: "USDC",
    claimCategory: "DAMAGE",
  });
  assert.match(String(damage.invoiceNotice), /indemnización|reposición/i);
  assert.match(String(damage.invoiceNotice), /daños físicos/i);
  assert.match(String(damage.invoiceNotice), /no.*servicio de hospedaje/i);
  assert.match(String(damage.invoiceNotice), /asesor fiscal/i);

  const keys = buildFiscalReceiptBreakdown({
    depositAmount: 300,
    retainedAmount: 40,
    currency: "USDC",
    claimCategory: "KEYS",
  });
  assert.match(String(keys.invoiceNotice), /indemnización|reposición/i);
  assert.match(String(keys.invoiceNotice), /llaves|accesos/i);
  assert.match(String(keys.invoiceNotice), /no.*servicio de hospedaje/i);
  assert.match(String(keys.invoiceNotice), /asesor fiscal/i);
});

test("buildFiscalReceiptBreakdown splits escrow fees 50/50 and keeps the non-subject custody label", () => {
  const r = buildFiscalReceiptBreakdown({
    depositAmount: 250,
    retainedAmount: 75,
    currency: "USDC",
    platformFeePercent: 1,
  });
  assert.equal(r.platformFee, 2.5);
  assert.equal(r.networkFee, 0.75);
  assert.equal(r.guestFeeShare, 1.625);
  assert.equal(r.hostFeeShare, 1.625);
  assert.match(r.custodyLabel, /no sujeta/);
  assert.match(r.summaryText, /Comisiones divididas 50\/50/);

  const noFees = buildFiscalReceiptBreakdown({
    depositAmount: 250,
    retainedAmount: 0,
    currency: "USDC",
  });
  assert.equal(noFees.platformFee, 0);
  assert.equal(noFees.networkFee, 0);
});

test("proposePartialClaim validates, defaults to DAMAGE, and persists category on ClaimDispute", async () => {
  const createdClaims: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const deposit = { id: "dep_1", hostId: "host_1", amount: "200.000000", currency: "USDC", status: "CHECKOUT_REVIEW" as const };
  const db: ClaimDb = {
    depositRequest: { findUnique: async () => deposit, update: async ({ data }) => Object.assign(deposit, data) },
    evidenceFile: {
      findMany: async ({ where }) => where.id.in.map((id) => ({ id })),
      updateMany: async ({ where }) => ({ count: where.id.in.length }),
    },
    claimDispute: {
      create: async ({ data }) => {
        createdClaims.push(data);
        return {
          id: "clm_1",
          depositRequestId: String(data.depositRequestId),
          proposedById: String(data.proposedById),
          category: data.category as never,
          claimedAmount: data.claimedAmount,
          currency: String(data.currency),
          reason: String(data.reason),
          status: "PROPOSED",
        };
      },
    },
    auditEvent: { create: async ({ data }) => audits.push(data) },
  };

  await assert.rejects(
    () =>
      proposePartialClaim(
        { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "OTHER" as never, claimedAmount: 50, reason: "Other", evidenceFileIds: ["ev_1"] },
        { db },
      ),
    (e: unknown) => e instanceof EscrowServiceError && e.status === 400,
  );

  await proposePartialClaim(
    { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", claimedAmount: 50, reason: "Broken chair", evidenceFileIds: ["ev_1"] },
    { db },
  );
  assert.equal(createdClaims[0]?.category, "DAMAGE");
  assert.equal((audits[0]?.metadata as { category?: string })?.category, "DAMAGE");

  deposit.status = "CHECKOUT_REVIEW";
  await proposePartialClaim(
    { depositRequestId: "dep_1", actorId: "host_1", actorRole: "HOST", category: "UNPAID_RENT" as never, claimedAmount: 100, reason: "Late checkout extra night", evidenceFileIds: ["ev_1"] },
    { db },
  );
  assert.equal(createdClaims[1]?.category, "UNPAID_RENT");
  assert.equal((audits[1]?.metadata as { category?: string })?.category, "UNPAID_RENT");
});

test("respondToPartialClaim passes claim.category into buildFiscalReceiptBreakdown", async () => {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  const claim = {
    id: "cl_1",
    depositRequestId: "dep_1",
    category: "EXTRA_CONSUMPTION",
    claimedAmount: "65.000000",
    currency: "USDC",
    reason: "[EXTRA_CONSUMPTION] Minibar",
    status: "PROPOSED",
    createdAt: new Date("2026-06-01T12:00:00Z"),
  };
  const escrow = {
    id: "esc_1",
    contractId: "C_1",
    approverAddress: tw.userKey("h_1").publicKey(),
    serviceProviderAddress: tw.userKey("g_1").publicKey(),
    disputeResolverAddress: tw.platform.disputeResolver.publicKey(),
    releaseTxHash: null as string | null,
  };
  const deposit = {
    id: "dep_1",
    publicSlug: "villa-azul",
    currency: "USDC",
    hostId: "h_1",
    guestId: "g_1",
    guestEmail: "guest@test.com",
    amount: "200.000000",
    status: "CLAIM_PROPOSED" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null },
    guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow,
    claimsDisputes: [claim],
  };
  const notifications: Array<{ template: string; data?: Record<string, string | number | undefined> }> = [];
  const deps: ClaimResponseDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit, updateMany: claimUpdateMany(deposit) },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      evidenceFile: { updateMany: async () => ({ count: 0 }) },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => data },
    },
    paymentRail: {
      initiatePayout: async (input) => ({
        payoutId: "pay_1",
        depositRequestId: "dep_1",
        status: "COMPLETED",
        mode: "simulated",
        method: "SINPE",
        amountUsd: input.amountUsd,
        destinationPublicKey: input.destinationPublicKey,
        settlementReference: "ref_1",
      }),
    },
    notify: (async (input: { template: string; data?: Record<string, string | number | undefined> }) => {
      notifications.push(input);
      return { sent: true };
    }) as unknown as ClaimResponseDeps["notify"],
    transitionStatus: async (input) => ({ ...deposit, status: input.toStatus }),
  };

  await respondToPartialClaim(
    { depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" },
    deps,
  );
  await new Promise((r) => setImmediate(r));
  for (const item of notifications) {
    const receipt = String(item.data?.receipt ?? "");
    assert.match(receipt, /Consumo extra/i);
    assert.match(receipt, /Hacienda/i);
    assert.match(receipt, /IVA del 13%/);
    assert.ok(!receipt.toLowerCase().includes(FORBIDDEN_IVA_LABEL));
  }
});

test("resolveDisputeSplit remains consistent when claim carries category", async () => {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: 200 });
  tw.state.disputed = true;
  const claim = {
    id: "cl_1",
    category: "KEYS",
    claimedAmount: "70.000000",
    reason: "[KEYS] Lost keys",
    status: "DISPUTED",
    guestResponseNote: "Left in lockbox",
    createdAt: new Date("2026-06-01T12:00:00Z"),
  };
  const escrow = {
    id: "esc_1",
    contractId: "C_1",
    approverAddress: tw.userKey("h_1").publicKey(),
    serviceProviderAddress: tw.userKey("g_1").publicKey(),
    disputeResolverAddress: tw.platform.disputeResolver.publicKey(),
    releaseTxHash: null as string | null,
  };
  const deposit = {
    id: "dep_1",
    publicSlug: "slug-1",
    hostId: "h_1",
    guestId: "g_1",
    assignedMediatorId: "m_1",
    guestEmail: "guest@test.com",
    amount: "200.000000",
    currency: "USDC",
    status: "DISPUTE_OPEN" as const,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null },
    guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow,
    claimsDisputes: [claim],
  };
  const deps: MediationDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findMany: async () => [deposit], findUnique: async () => deposit, updateMany: claimUpdateMany(deposit) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => data },
    },
    paymentRail: {
      initiatePayout: async (input) => ({
        payoutId: "pay_1",
        depositRequestId: "dep_1",
        status: "COMPLETED",
        mode: "simulated",
        method: "SINPE",
        amountUsd: input.amountUsd,
        destinationPublicKey: input.destinationPublicKey,
        settlementReference: "ref_1",
      }),
    },
    transitionStatus: async (input) => ({ ...deposit, status: input.toStatus }),
  };

  const res = await resolveDisputeSplit(
    { depositRequestId: "dep_1", mediatorId: "m_1", mediatorRole: "ADMIN_MEDIATOR", hostAmount: 40, guestAmount: 160, justification: "Replacement key copy" },
    deps,
  );
  assert.equal((res as { fiscalReceipt?: { claimCategory?: string } }).fiscalReceipt?.claimCategory, "KEYS");
});
