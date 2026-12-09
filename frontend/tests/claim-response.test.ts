import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { computePolicySettlement } from "../lib/fee-policy.ts";
import { buildFiscalReceiptBreakdown } from "../lib/legal-cr.ts";
import { TrustlessWorkClient } from "../lib/trustless-work.ts";
import {
  CLAIM_RECEIPT_AUDIT_EVENTS,
  escalateExpiredClaims,
  getGuestClaimDeadline,
  respondToPartialClaim,
  type ClaimResponseDeps,
  type EscalateClaimsDeps,
} from "../server/deposits/claim-response.ts";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";
import type { HorizonTransactionStatus } from "../server/stellar/transactions.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";

// A claim without an explicit category defaults to DAMAGE, whose notice asks for tax advice
// instead of promising an invoice.
const DAMAGE_INVOICE_NOTICE = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", claimCategory: "DAMAGE" }).invoiceNotice;

function createHarness(opts: { balance?: number } = {}) {
  const tw = createEscrowTestDeps({ platformFeePercent: 1, balance: opts.balance ?? 200 });
  const claim = { id: "cl_1", depositRequestId: "dep_1", claimedAmount: "65.000000", currency: "USDC", reason: "[DAMAGE] Broken lamp", status: "PROPOSED", createdAt: new Date("2026-06-01T12:00:00Z") };
  const escrow = { id: "esc_1", contractId: "C_1", approverAddress: tw.userKey("h_1").publicKey(), serviceProviderAddress: tw.userKey("g_1").publicKey(), disputeResolverAddress: tw.platform.disputeResolver.publicKey(), releaseTxHash: null as string | null } as Record<string, unknown> & { id: string; contractId: string; approverAddress: string; serviceProviderAddress: string; disputeResolverAddress: string; releaseTxHash: string | null };
  const deposit = {
    id: "dep_1", publicSlug: "villa-azul", currency: "USDC", hostId: "h_1", guestId: "g_1", guestEmail: "guest@test.com", amount: "200.000000", status: "CLAIM_PROPOSED" as DepositStatus,
    escrowOperation: null as string | null, escrowOperationStartedAt: null as Date | null,
    escrowOperationTxHash: null as string | null, escrowOperationToken: null as string | null,
    host: { id: "h_1", email: "host@test.com", stellarPublicKey: null }, guest: { id: "g_1", email: "guest@test.com", stellarPublicKey: null },
    escrowRecord: escrow, claimsDisputes: [claim],
  };
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const linkedEvidence: string[] = [];
  const payouts: Array<{ amountUsd: number; destinationPublicKey: string }> = [];
  const notifications: Array<{ to: string; template: string }> = [];
  const auditEvents: Array<Record<string, unknown>> = [];
  // Same compare-and-swap contract as Prisma: scalar equality, status.in and token fences.
  const updateMany = async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    if (where.id !== deposit.id) return { count: 0 };
    for (const [key, expected] of Object.entries(where)) {
      if (key === "id") continue;
      if (key === "status") {
        if (!(expected as { in: DepositStatus[] }).in.includes(deposit.status)) return { count: 0 };
        continue;
      }
      const actual = (deposit as Record<string, unknown>)[key] ?? null;
      const same = expected instanceof Date && actual instanceof Date ? expected.getTime() === actual.getTime() : actual === expected;
      if (!same) return { count: 0 };
    }
    Object.assign(deposit, data);
    return { count: 1 };
  };
  const deps: ClaimResponseDeps = {
    ...tw.deps,
    db: {
      depositRequest: { findUnique: async () => deposit as never, updateMany },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
      escrowRecord: { update: async ({ data }) => Object.assign(escrow, data) },
      evidenceFile: { updateMany: async ({ where }) => { linkedEvidence.push(...where.id.in); return { count: where.id.in.length }; } },
      depositHold: { findMany: async () => [] },
      auditEvent: { create: async ({ data }) => { auditEvents.push(data as unknown as Record<string, unknown>); return data; } },
    },
    paymentRail: { initiatePayout: async (input) => { payouts.push({ amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey }); return { payoutId: "pay_1", depositRequestId: "dep_1", status: "COMPLETED", mode: "simulated", method: "SINPE", amountUsd: input.amountUsd, destinationPublicKey: input.destinationPublicKey, settlementReference: "ref_1" }; } },
    notify: (async (input: { to: string; template: string }) => { notifications.push({ to: input.to, template: input.template }); return { sent: true }; }) as unknown as ClaimResponseDeps["notify"],
    transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); deposit.status = input.toStatus as DepositStatus; return { ...deposit, status: input.toStatus }; },
  };
  const escalationDeps = (overrides: Partial<EscalateClaimsDeps> = {}): EscalateClaimsDeps => ({
    ...deps,
    db: {
      depositRequest: { findMany: async () => [deposit as never], updateMany },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) },
    },
    ...overrides,
  });
  return { deps, escalationDeps, tw, claim, escrow, deposit, transitions, linkedEvidence, payouts, notifications, auditEvents };
}

const is409 = (error: unknown) => error instanceof EscrowServiceError && error.status === 409;

test("ACCEPT opens the dispute as the guest, resolves with gross distributions signed by the platform resolver", async () => {
  const { deps, tw, claim, escrow, transitions, payouts, notifications } = createHarness();
  assert.equal(getGuestClaimDeadline(claim.createdAt).toISOString(), "2026-06-03T12:00:00.000Z");
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);

  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [
    ["startDispute", tw.userKey("g_1").publicKey()],
    ["resolveDispute", tw.platform.disputeResolver.publicKey()],
  ]);
  // Balance 200, claim 65: fees 2.6 split 1.3/1.3 (50/50), so nets are 63.7/133.7. Gross allocations
  // are scaled so the proportional on-chain fee deduction lands on those nets; they still sum 200.
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("h_1").publicKey(), amount: 64.539008 },
    { address: tw.userKey("g_1").publicKey(), amount: 135.460992 },
  ]);
  assert.equal(Math.round((resolve.distributions as Array<{ amount: number }>).reduce((a, d) => a + d.amount, 0) * 1e6) / 1e6, 200);
  assert.equal(res.claim.status, "RESOLVED_SPLIT");
  assert.match(String(escrow.releaseTxHash), /^[a-f0-9]{64}$/);
  assert.equal(escrow.feesWithheldAmount, 2.6);
  assert.deepEqual(payouts, [{ amountUsd: 133.7, destinationPublicKey: tw.userKey("g_1").publicKey() }]);
  const shown = computePolicySettlement({ depositGross: 200, retainedGross: 65, platformFeePercent: 1 }).guestNet;
  assert.equal(payouts[0].amountUsd, shown, "payout equals the net the guest UI displays");
  assert.deepEqual(transitions[0], { toStatus: "RESOLVED_SPLIT", eventType: "CLAIM_ACCEPTED_SPLIT" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(notifications, [
    { to: "host@test.com", template: "CLAIM_ACCEPTED_BY_GUEST" },
    { to: "guest@test.com", template: "CLAIM_ACCEPTED_RECEIPT" },
  ]);
});

test("ACCEPT issues a fiscal receipt from the settled on-chain amounts to both parties and the audit trail", async () => {
  const { deps, auditEvents } = createHarness();
  const sent: Array<{ to: string; template: string; data?: Record<string, unknown> }> = [];
  const metadata: Array<Record<string, unknown>> = [];
  deps.notify = (async (input: { to: string; template: string; data?: Record<string, unknown> }) => { sent.push(input); return { ok: true }; }) as unknown as ClaimResponseDeps["notify"];
  const transition = deps.transitionStatus!;
  deps.transitionStatus = async (input) => { metadata.push(input.metadata as Record<string, unknown>); return transition(input); };

  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
  await new Promise((r) => setImmediate(r));

  // Gross: 200 deposit, 65 retained, 135 refunded. Fees 2.6 split 50/50 (1.3/1.3) → 63.7 / 133.7.
  const receipt = metadata[0].receipt as Record<string, unknown>;
  const { summaryHash, ...receiptValues } = receipt;
  assert.deepEqual(receiptValues, {
    depositAmount: 200, settledBalance: 200, retainedAmount: 65, refundedAmount: 135,
    currency: "USDC", platformFeePercent: 1, platformFee: 2, networkFee: 0.6,
    retainedNetAmount: 63.7, refundedNetAmount: 133.7,
    claimCategory: "DAMAGE", invoiceNotice: DAMAGE_INVOICE_NOTICE,
    invoiceNoticeId: "cr-invoice-notice-retained-v1",
  });
  assert.match(String(summaryHash), /^[a-f0-9]{64}$/);
  // Receipt nets are exactly what the escrow paid out under 50/50, and gross = nets + fees.
  assert.equal(receipt.retainedNetAmount, res.escrow?.releasedToHostAmount);
  assert.equal(receipt.refundedNetAmount, res.escrow?.releasedToGuestAmount);
  assert.equal(receipt.refundedNetAmount, res.payout?.amountUsd);
  assert.equal(Math.round(((receipt.retainedNetAmount as number) + (receipt.refundedNetAmount as number) + (receipt.platformFee as number) + (receipt.networkFee as number)) * 1e6) / 1e6, 200);

  const host = sent.find((n) => n.template === "CLAIM_ACCEPTED_BY_GUEST")!;
  const guest = sent.find((n) => n.template === "CLAIM_ACCEPTED_RECEIPT")!;
  assert.equal(guest.to, "guest@test.com");
  assert.equal(guest.data?.amount, 133.7);
  const receiptText = String(guest.data?.receipt);
  assert.equal(summaryHash, createHash("sha256").update(receiptText, "utf8").digest("hex"));
  for (const n of [host, guest]) {
    const text = String(n.data?.receipt);
    assert.match(text, /Monto bruto devuelto al huésped: \$135\.00 USD/);
    assert.match(text, /Monto bruto retenido: \$65\.00 USD/);
    assert.match(text, /comprobante electrónico/);
    assert.match(text, /Comisión de plataforma \(1%\): \$2\.00 USD/);
    assert.match(text, /Comisiones divididas 50\/50/);
    assert.match(text, /Neto recibido por el huésped: \$133\.70 USD/);
    assert.match(text, /Neto recibido por el alojamiento: \$63\.70 USD/);
  }

  // The pending receipt and the transition audit carry the same reproducible receipt.
  const pending = auditEvents.find((e) => e.eventType === "CLAIM_RECEIPT_PENDING")!;
  assert.deepEqual((pending.metadata as Record<string, unknown>).receipt, receipt);
  const notification = auditEvents.find((e) => e.eventType === "CLAIM_RECEIPT_NOTIFICATION")!;
  assert.equal((notification.metadata as Record<string, unknown>).outcome, "SENT");
});

test("ACCEPT uses the live escrow balance, not deposit.amount, as the fee and net basis everywhere", async () => {
  const { deps, tw, auditEvents } = createHarness({ balance: 190 });
  const sent: Array<{ to: string; template: string; data?: Record<string, unknown> }> = [];
  const metadata: Array<Record<string, unknown>> = [];
  deps.notify = (async (input: { to: string; template: string; data?: Record<string, unknown> }) => { sent.push(input); return { ok: true, status: "SENT", mode: "simulated", providerMessageId: null }; }) as unknown as ClaimResponseDeps["notify"];
  const transition = deps.transitionStatus!;
  deps.transitionStatus = async (input) => { metadata.push(input.metadata as Record<string, unknown>); return transition(input); };

  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);

  // The escrow holds 190, not the 200 deposit: 61.75/128.25 gross scaled for 50/50 fees (1.235 each).
  const resolve = tw.calls.find((c) => c.path.endsWith("/resolve-dispute"))!.body;
  assert.deepEqual(resolve.distributions, [
    { address: tw.userKey("h_1").publicKey(), amount: 61.312057 },
    { address: tw.userKey("g_1").publicKey(), amount: 128.687943 },
  ]);
  assert.equal(res.escrow?.releasedToHostAmount, 60.515);
  assert.equal(res.escrow?.releasedToGuestAmount, 127.015);
  assert.equal(res.escrow?.feesWithheldAmount, 2.47);
  assert.deepEqual(res.payout?.amountUsd, 127.015);

  const receipt = metadata[0].receipt as Record<string, unknown>;
  const { summaryHash, ...receiptValues } = receipt;
  assert.deepEqual(receiptValues, {
    depositAmount: 200, settledBalance: 190, retainedAmount: 65, refundedAmount: 135,
    currency: "USDC", platformFeePercent: 1, platformFee: 1.9, networkFee: 0.57,
    retainedNetAmount: 60.515, refundedNetAmount: 127.015,
    claimCategory: "DAMAGE", invoiceNotice: DAMAGE_INVOICE_NOTICE,
    invoiceNoticeId: "cr-invoice-notice-retained-v1",
  });
  assert.equal(metadata[0].settledBalance, 190);
  assert.equal(metadata[0].feesWithheld, 2.47);

  const guest = sent.find((n) => n.template === "CLAIM_ACCEPTED_RECEIPT")!;
  assert.equal(guest.data?.amount, 127.015);
  const text = String(guest.data?.receipt);
  assert.match(text, /Saldo liquidado en escrow: \$190\.00 USD/);
  assert.match(text, /Comisión de plataforma \(1%\): \$1\.90 USD/);
  assert.match(text, /Comisión de red Trustless Work \(0\.3%\): \$0\.57 USD/);
  assert.match(text, /Neto recibido por el huésped: \$127\.02 USD/);
  assert.match(text, /Neto recibido por el alojamiento: \$60\.51 USD/);
  assert.equal(summaryHash, createHash("sha256").update(text, "utf8").digest("hex"));

  const pending = auditEvents.find((e) => e.eventType === CLAIM_RECEIPT_AUDIT_EVENTS.RECEIPT_PENDING)!;
  assert.deepEqual((pending.metadata as Record<string, unknown>).receipt, receipt);
  assert.deepEqual((pending.metadata as Record<string, unknown>).settledBalance, 190);
});

test("ACCEPT records SENT, SIMULATED and FAILED guest receipt outcomes without failing the claim", async () => {
  const cases = [
    { result: { ok: true, status: "SENT", mode: "resend", providerMessageId: "msg_1" }, expected: "SENT" },
    { result: { ok: true, status: "SIMULATED", mode: "simulated", providerMessageId: null }, expected: "SIMULATED" },
    { result: { ok: true, status: "SENT", mode: "simulated", providerMessageId: null }, expected: "SIMULATED" },
    { result: new Error("provider unavailable"), expected: "FAILED" },
  ] as const;

  for (const { result, expected } of cases) {
    const { deps, auditEvents } = createHarness();
    deps.notify = (async (input: { template: string }) => {
      if (input.template !== "CLAIM_ACCEPTED_RECEIPT") return { ok: true, status: "SENT", mode: "simulated", providerMessageId: null };
      if (result instanceof Error) throw result;
      return result;
    }) as unknown as ClaimResponseDeps["notify"];

    const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
    assert.equal((res.deposit as { status: string }).status, "RESOLVED_SPLIT", expected);

    const event = auditEvents.find((e) => e.eventType === CLAIM_RECEIPT_AUDIT_EVENTS.NOTIFICATION)!;
    const eventMetadata = event.metadata as Record<string, unknown>;
    assert.equal(eventMetadata.outcome, expected);
    assert.equal(eventMetadata.template, "CLAIM_ACCEPTED_RECEIPT");
    if (expected === "FAILED") assert.match(String(eventMetadata.error), /provider unavailable/);
  }
});

test("DISPUTE requires a note, links evidence, opens the on-chain dispute and transitions to DISPUTE_OPEN", async () => {
  const { deps, tw, transitions, linkedEvidence, notifications, deposit } = createHarness();
  await assert.rejects(() => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "   " }, deps), (e: unknown) => e instanceof EscrowServiceError && e.status === 400);
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "It was already cracked", evidenceFileIds: ["ev_1"] }, deps);
  assert.equal(res.claim.status, "DISPUTED");
  assert.deepEqual(linkedEvidence, ["ev_1"]);
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["startDispute", tw.userKey("g_1").publicKey()]]);
  assert.equal(tw.state.disputed, true);
  assert.deepEqual(transitions[0], { toStatus: "DISPUTE_OPEN", eventType: "CLAIM_DISPUTED_BY_GUEST" });
  assert.equal(deposit.escrowOperation, null);
  assert.equal(deposit.escrowOperationToken, null);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    notifications.map(({ to, template }) => ({ to, template })),
    [{ to: "host@test.com", template: "CLAIM_DISPUTED_BY_GUEST" }],
  );
});

test("a retry after the dispute landed on-chain consults Horizon and never resubmits", async () => {
  const { deps, tw, deposit } = createHarness();
  const crashing: ClaimResponseDeps = {
    ...deps,
    db: {
      ...deps.db!,
      claimDispute: { update: async () => { throw new Error("database connection lost"); } },
    },
  };
  await assert.rejects(
    () => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "Cracked" }, crashing),
    /database connection lost/,
  );
  // The signed hash was recorded before the submit, so the claim is kept.
  assert.equal(deposit.escrowOperation, "dispute");
  const landedHash = deposit.escrowOperationTxHash;
  assert.match(String(landedHash), /^[a-f0-9]{64}$/);

  const looked: string[] = [];
  const retry: ClaimResponseDeps = {
    ...deps,
    escrowOperation: { txStatus: async (hash: string): Promise<HorizonTransactionStatus> => { looked.push(hash); return "SUCCESS"; } },
  };
  await assert.rejects(
    () => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "Cracked" }, retry),
    (error: unknown) => is409(error) && /reconciliation required/.test((error as Error).message),
  );
  assert.deepEqual(looked, [landedHash]);
  assert.equal(tw.sent.filter((t) => t.operation === "startDispute").length, 1);
  assert.equal(deposit.status, "CLAIM_PROPOSED");
});

test("a simulated dispute completes under the claim and releases it", async () => {
  const { deps, tw, deposit, claim } = createHarness();
  const simulated: ClaimResponseDeps = {
    ...deps,
    trustlessWork: new TrustlessWorkClient({ apiKey: "replace-with-test", platformFeePercent: 1 }),
  };
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "Simulated run" }, simulated);
  assert.equal(res.claim.status, "DISPUTED");
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(deposit.escrowOperation, null);
  assert.equal(claim.status, "DISPUTED");
  assert.deepEqual(tw.sent, []);
  // A second attempt sees DISPUTE_OPEN and refuses before any escrow call.
  await assert.rejects(
    () => respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "again" }, simulated),
    is409,
  );
  assert.deepEqual(tw.sent, []);
});

test("a guest dispute and the escalation cron cannot both open the dispute", async () => {
  const { deps, escalationDeps, tw, deposit, claim } = createHarness();
  // Pause the winner right before its status write so the loser always races a held claim.
  let releaseTransition!: () => void;
  const gate = new Promise<void>((resolve) => { releaseTransition = resolve; });
  let entered!: () => void;
  const atTransition = new Promise<void>((resolve) => { entered = resolve; });
  const transitionStatus = async (input: Parameters<NonNullable<ClaimResponseDeps["transitionStatus"]>>[0]) => {
    if (input.toStatus === "DISPUTE_OPEN") {
      entered();
      await gate;
    }
    deposit.status = input.toStatus as DepositStatus;
    return { ...deposit, status: input.toStatus };
  };
  const guestDeps: ClaimResponseDeps = { ...deps, transitionStatus };
  const cronDeps = escalationDeps({ transitionStatus });

  const guest = respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "DISPUTE", note: "Cracked" }, guestDeps);
  const cron = escalateExpiredClaims({ now: new Date("2026-06-04T00:00:00Z") }, cronDeps);
  await atTransition;
  releaseTransition();
  const [guestResult, cronResult] = await Promise.allSettled([guest, cron]);

  assert.equal(tw.sent.filter((t) => t.operation === "startDispute").length, 1);
  assert.equal(deposit.status, "DISPUTE_OPEN");
  assert.equal(claim.status, "DISPUTED");
  const guestWon = guestResult.status === "fulfilled";
  if (guestWon) {
    assert.equal(cronResult.status, "fulfilled");
    const escalation = (cronResult as PromiseFulfilledResult<{ escalatedIds: string[]; errors: Array<{ depositId: string; message: string }> }>).value;
    assert.deepEqual(escalation.escalatedIds, []);
    assert.equal(escalation.errors.length, 1);
    assert.match(escalation.errors[0].message, /in progress|taken over|reconciliation/);
  } else {
    assert.equal(cronResult.status, "fulfilled");
    const escalation = (cronResult as PromiseFulfilledResult<{ escalatedIds: string[] }>).value;
    assert.deepEqual(escalation.escalatedIds, ["dep_1"]);
    assert.ok(is409((guestResult as PromiseRejectedResult).reason));
  }
});

test("escalateExpiredClaims: unanswered claims past the deadline go to mediation, opened by the host", async () => {
  const { tw, claim, deposit, escalationDeps } = createHarness();
  const transitions: Array<{ toStatus: string; eventType?: string }> = [];
  const notifications: string[] = [];
  let where: unknown;
  const deps: EscalateClaimsDeps = {
    ...escalationDeps({
      notify: (async (input: { to: string; template: string }) => { notifications.push(`${input.template}:${input.to}`); return { sent: true }; }) as unknown as EscalateClaimsDeps["notify"],
      transitionStatus: async (input) => { transitions.push({ toStatus: input.toStatus, eventType: input.eventType }); return {}; },
    }),
    db: {
      depositRequest: {
        findMany: async (args) => { where = args.where; return [deposit as never]; },
        updateMany: async ({ data }) => { Object.assign(deposit, data); return { count: 1 }; },
      },
      claimDispute: { update: async ({ data }) => Object.assign(claim, data) as never },
    },
  };
  const now = new Date("2026-06-04T00:00:00Z");
  const res = await escalateExpiredClaims({ now }, deps);
  assert.deepEqual(where, { status: "CLAIM_PROPOSED", reviewDeadlineAt: { lte: now } });
  assert.deepEqual(res, { escalatedIds: ["dep_1"], errors: [] });
  assert.deepEqual(tw.sent.map((t) => [t.operation, t.source]), [["startDispute", tw.userKey("h_1").publicKey()]]);
  assert.equal(claim.status, "DISPUTED");
  assert.deepEqual(transitions, [{ toStatus: "DISPUTE_OPEN", eventType: "CLAIM_ESCALATED_NO_RESPONSE" }]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(notifications.sort(), ["CLAIM_ESCALATED:guest@test.com", "CLAIM_ESCALATED:host@test.com"]);
});

test("escalateExpiredClaims skips claims already answered", async () => {
  const { tw, claim, deposit } = createHarness();
  claim.status = "DISPUTED";
  const res = await escalateExpiredClaims({}, { ...tw.deps, db: { depositRequest: { findMany: async () => [deposit as never] }, claimDispute: { update: async () => { throw new Error("must not update"); } } }, transitionStatus: async () => { throw new Error("must not transition"); } });
  assert.deepEqual(res, { escalatedIds: [], errors: [] });
  assert.deepEqual(tw.sent, []);
});

test("ACCEPT delivers the guest receipt in the guest's preferred locale through sendTransactionalNotification", async () => {
  const { sendTransactionalNotification } = await import("../server/notifications/service.ts");
  const previousKey = process.env.EMAIL_PROVIDER_API_KEY;
  process.env.EMAIL_PROVIDER_API_KEY = "re_test_key";
  try {
    for (const { locale, subject } of [{ locale: "en", subject: /Claim settled — your receipt/ }, { locale: undefined, subject: /Reclamo liquidado/ }]) {
      const { deps, deposit } = createHarness();
      (deposit.guest as { locale?: string }).locale = locale;
      const bodies: Array<{ to: string[]; subject: string }> = [];
      deps.notify = ((input: Parameters<typeof sendTransactionalNotification>[0]) => sendTransactionalNotification(input, {
        db: { auditEvent: { create: async () => ({}) } },
        fetch: (async (_url: unknown, init: { body: string }) => { bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: "m1" }), { status: 200 }); }) as unknown as typeof fetch,
      })) as unknown as ClaimResponseDeps["notify"];
      await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
      await new Promise((r) => setImmediate(r));
      const guestMail = bodies.find((b) => b.to[0] === "guest@test.com")!;
      assert.match(guestMail.subject, subject);
    }
  } finally {
    if (previousKey === undefined) delete process.env.EMAIL_PROVIDER_API_KEY; else process.env.EMAIL_PROVIDER_API_KEY = previousKey;
  }
});

test("ACCEPT still pays out and persists when the RECEIPT_PENDING audit write fails", async () => {
  const { deps, payouts, transitions, claim, escrow } = createHarness();
  const auditEvent = deps.db!.auditEvent;
  const create = auditEvent.create.bind(auditEvent);
  auditEvent.create = (async (args: Parameters<typeof create>[0]) => {
    if (args.data.eventType === CLAIM_RECEIPT_AUDIT_EVENTS.RECEIPT_PENDING) throw new Error("audit db down");
    return create(args);
  }) as typeof create;
  const res = await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
  assert.equal(payouts.length, 1);
  assert.equal(transitions[0]?.toStatus, "RESOLVED_SPLIT");
  assert.equal(claim.status, "RESOLVED_SPLIT");
  assert.ok(escrow.releasedToGuestAmount);
  assert.equal(res.claim.status, "RESOLVED_SPLIT");
});

test("ACCEPT audits the host notification outcome like the guest receipt", async () => {
  const cases = [
    { result: { ok: true, status: "SENT", mode: "resend", providerMessageId: "msg_h" }, expected: "SENT" },
    { result: new Error("host mail down"), expected: "FAILED" },
  ] as const;
  for (const { result, expected } of cases) {
    const { deps, auditEvents } = createHarness();
    deps.notify = (async (input: { template: string }) => {
      if (input.template === "CLAIM_ACCEPTED_BY_GUEST") { if (result instanceof Error) throw result; return result; }
      return { ok: true, status: "SIMULATED", mode: "simulated", providerMessageId: null };
    }) as unknown as ClaimResponseDeps["notify"];
    await respondToPartialClaim({ depositRequestId: "dep_1", actorId: "g_1", actorEmail: "guest@test.com", actorRole: "GUEST", action: "ACCEPT" }, deps);
    await new Promise((r) => setImmediate(r));
    const event = auditEvents.find((e) => e.eventType === CLAIM_RECEIPT_AUDIT_EVENTS.HOST_NOTIFICATION)!;
    const metadata = event.metadata as Record<string, unknown>;
    assert.equal(metadata.outcome, expected);
    assert.equal(metadata.template, "CLAIM_ACCEPTED_BY_GUEST");
    if (expected === "FAILED") assert.match(String(metadata.error), /host mail down/);
  }
});

test("escalation after a landed dispute requires reconciliation instead of resubmitting", async () => {
  const { tw, deposit, escalationDeps } = createHarness();
  // Simulate a crash after submit: the claim row carries the signed hash.
  deposit.escrowOperation = "dispute";
  deposit.escrowOperationStartedAt = new Date();
  deposit.escrowOperationToken = "token_old";
  deposit.escrowOperationTxHash = "ab".repeat(32);
  const looked: string[] = [];
  const deps = escalationDeps({
    escrowOperation: { txStatus: async (hash: string): Promise<HorizonTransactionStatus> => { looked.push(hash); return "SUCCESS"; } },
  });
  const res = await escalateExpiredClaims({}, deps);
  assert.deepEqual(res.escalatedIds, []);
  assert.equal(res.errors.length, 1);
  assert.match(res.errors[0].message, /reconciliation required/);
  assert.deepEqual(looked, ["ab".repeat(32)]);
  assert.deepEqual(tw.sent, []);
});
