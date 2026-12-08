import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { DepositStatus } from "../lib/deposit-state-machine.ts";
import type { PaymentIntentStatus } from "../lib/fiat-domain.ts";
import { EscrowServiceError, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";
import {
  PaymentOrchestratorError,
  confirmPaymentIntent,
  createPaymentIntentForDeposit,
  getPaymentIntentStatus,
  processPaymentWebhook,
  type PaymentOrchestratorDeps,
  type WebhookEventStatus,
} from "../server/payments/orchestrator.ts";
import {
  TestnetMockRailProvider,
  type PaymentRailProvider,
  type PollPaymentIntentResult,
} from "../server/payments/rail-provider.ts";
import {
  signWebhookPayload,
  verifyWebhookSignature,
} from "../server/payments/webhook-signature.ts";
import { createEscrowTestDeps } from "./helpers/escrow-test-deps.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

type Row = Record<string, unknown> & { id: string };

function createPaymentHarness(options?: {
  depositStatus?: DepositStatus;
  depositAmount?: string;
  webhookSecret?: string;
  pollStatusResult?: {
    status: PollPaymentIntentResult["status"];
    providerStatus?: string;
    errorMessage?: string | null;
  };
}) {
  const webhookSecret = options?.webhookSecret ?? "test-webhook-secret-32-bytes-minimum";
  const deposits = new Map<string, Row>();
  const paymentIntents = new Map<string, Row>();
  const paymentAttempts: Row[] = [];
  const webhookEvents = new Map<string, Row>();
  const escrows = new Map<string, Row>();
  const audits: Row[] = [];

  deposits.set("dep_1", {
    id: "dep_1",
    publicSlug: "villa-azul",
    hostId: "host_1",
    guestId: "guest_1",
    assignedMediatorId: null,
    guestEmail: "guest@example.com",
    amount: options?.depositAmount ?? "250.000000",
    currency: "USDC",
    status: options?.depositStatus ?? "PENDING_FUND",
    stayLengthDays: 4,
    stayReviewStatus: "NOT_REQUIRED",
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: null },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUESTTEST123" },
    property: { name: "Villa Azul", ...completeOnboarding() },
    escrowRecord: null,
  });

  deposits.set("dep_2", {
    id: "dep_2",
    publicSlug: "casa-mar",
    hostId: "host_1",
    guestId: "guest_1",
    assignedMediatorId: null,
    guestEmail: "guest@example.com",
    amount: "400.000000",
    currency: "USDC",
    status: "PENDING_FUND",
    stayLengthDays: 3,
    stayReviewStatus: "NOT_REQUIRED",
    host: { id: "host_1", email: "host@example.com", stellarPublicKey: null },
    guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUESTTEST123" },
    property: { name: "Casa Mar", ...completeOnboarding() },
    escrowRecord: null,
  });

  const escrowRecord: Row = {
    id: "esc_1",
    depositRequestId: "dep_1",
    contractId: "CESCROWTEST",
    engagementId: "rt_dep_1",
    deployTxHash: "tx_deploy",
    fundTxHash: null,
    paymentIntentId: null,
  };
  escrows.set(escrowRecord.id, escrowRecord);
  deposits.get("dep_1")!.escrowRecord = escrowRecord;

  const hydrateIntent = (row: Row) => ({
    ...row,
    depositRequest: deposits.get(String(row.depositRequestId)) ?? null,
    attempts: paymentAttempts
      .filter((a) => a.paymentIntentId === row.id)
      .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime()),
  });

  const baseProvider = new TestnetMockRailProvider();
  const provider: PaymentRailProvider = {
    name: baseProvider.name,
    estimateFees: (i) => baseProvider.estimateFees(i),
    createDepositIntent: (i) => baseProvider.createDepositIntent(i),
    confirmDeposit: (i) => baseProvider.confirmDeposit(i),
    initiatePayout: (i) => baseProvider.initiatePayout(i),
    pollStatus: async (input) => {
      const configured = options?.pollStatusResult ?? {
        status: "PENDING" as PollPaymentIntentResult["status"],
        providerStatus: "pending",
      };
      return {
        providerIntentId: input.providerIntentId ?? "intent_mock",
        status: configured.status,
        providerStatus: configured.providerStatus ?? configured.status.toLowerCase(),
        usdcAmount: input.amountUsd,
        errorMessage: configured.errorMessage ?? null,
        rawPayload: { ...configured },
      };
    },
  };

  const db = {
    depositRequest: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        deposits.has(where.id) ? ({ ...deposits.get(where.id)! } as never) : null,
    },
    paymentIntent: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string; providerIntentId?: string } }) => {
        const found = [...paymentIntents.values()].find(
          (pi) =>
            (where.id && pi.id === where.id) ||
            (where.idempotencyKey && pi.idempotencyKey === where.idempotencyKey) ||
            (where.providerIntentId && pi.providerIntentId === where.providerIntentId),
        );
        return found ? (hydrateIntent(found) as never) : null;
      },
      findFirst: async ({ where }: { where: { depositRequestId?: string; status?: PaymentIntentStatus } }) => {
        const matches = [...paymentIntents.values()]
          .filter(
            (pi) =>
              (!where.depositRequestId || pi.depositRequestId === where.depositRequestId) &&
              (!where.status || pi.status === where.status),
          )
          .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
        return matches[0] ? (hydrateIntent(matches[0]) as never) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if ([...paymentIntents.values()].some((pi) => pi.idempotencyKey === data.idempotencyKey)) {
          const err = new Error("Unique constraint failed on idempotencyKey") as Error & { code?: string };
          err.code = "P2002";
          throw err;
        }
        const ts = new Date();
        const row: Row = {
          id: `pi_${randomUUID().slice(0, 8)}`,
          confirmedAt: null,
          failureReason: null,
          createdAt: ts,
          updatedAt: ts,
          ...data,
        };
        paymentIntents.set(row.id, row);
        return hydrateIntent(row) as never;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = paymentIntents.get(where.id);
        if (!existing) throw new Error(`PaymentIntent not found: ${where.id}`);
        Object.assign(existing, data, { updatedAt: new Date() });
        return hydrateIntent(existing) as never;
      },
    },
    paymentAttempt: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: `pa_${paymentAttempts.length + 1}`, createdAt: new Date(), ...data };
        paymentAttempts.push(row);
        return row as never;
      },
    },
    webhookEvent: {
      findUnique: async ({
        where,
      }: {
        where: { provider_eventId: { provider: string; eventId: string } };
      }) => {
        const key = `${where.provider_eventId.provider}:${where.provider_eventId.eventId}`;
        return (webhookEvents.get(key) as never) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const key = `${data.provider}:${data.eventId}`;
        if (webhookEvents.has(key)) {
          const err = new Error("Unique constraint failed on (provider, eventId)") as Error & { code?: string };
          err.code = "P2002";
          throw err;
        }
        const row: Row = {
          id: `wh_${webhookEvents.size + 1}`,
          status: "RECEIVED" as WebhookEventStatus,
          errorMessage: null,
          processedAt: null,
          createdAt: new Date(),
          ...data,
        };
        webhookEvents.set(key, row);
        return { ...row } as never;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = [...webhookEvents.values()].find((w) => w.id === where.id);
        if (!existing) throw new Error(`WebhookEvent not found: ${where.id}`);
        Object.assign(existing, data);
        return { ...existing } as never;
      },
    },
    escrowRecord: {
      upsert: async ({ create }: { create: Record<string, unknown> }) => ({ id: "esc_1", ...create }) as never,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const e = escrows.get(where.id);
        if (!e) throw new Error(`Escrow not found: ${where.id}`);
        return Object.assign(e, data) as never;
      },
    },
    auditEvent: {
      findFirst: async () => ({ id: "audit_terms" }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: `aud_${audits.length + 1}`, createdAt: new Date(), ...data };
        audits.push(row);
        return row as never;
      },
    },
  };

  const deps: PaymentOrchestratorDeps = {
    db: db as never,
    provider,
    webhookConfigs: {
      [provider.name]: { secret: webhookSecret, toleranceSeconds: 300 },
    },
  };

  const tw = createEscrowTestDeps();
  const escrowDeps: EscrowDeps = {
    ...tw.deps,
    platformAddress: tw.platformAddress,
    db: db as never,
    transitionStatus: async (input) => {
      const d = deposits.get(input.depositRequestId)!;
      d.status = input.toStatus;
      return { ...d };
    },
  };

  return {
    deps,
    escrowDeps,
    webhookSecret,
    provider,
    deposits,
    paymentIntents,
    paymentAttempts,
    webhookEvents,
    escrows,
    audits,
  };
}

test("createPaymentIntentForDeposit is idempotent for same deposit/user and conflicts on different deposit", async () => {
  const { deps } = createPaymentHarness();
  const first = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "SINPE",
      feePolicy: "HOST_ABSORBS",
      idempotencyKey: "idem_same_1",
    },
    deps,
  );
  assert.equal(first.paymentIntent.status, "PENDING");
  assert.equal(first.idempotentReplay, false);
  assert.equal(first.nextStep.type, "SINPE_TRANSFER");

  const replay = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "SINPE",
      feePolicy: "HOST_ABSORBS",
      idempotencyKey: "idem_same_1",
    },
    deps,
  );
  assert.equal(replay.paymentIntent.id, first.paymentIntent.id);
  assert.equal(replay.idempotentReplay, true);

  await assert.rejects(
    () =>
      createPaymentIntentForDeposit(
        {
          depositRequestId: "dep_2",
          actorId: "guest_1",
          actorRole: "GUEST",
          method: "SINPE",
          feePolicy: "HOST_ABSORBS",
          idempotencyKey: "idem_same_1",
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 409,
  );
});

test("processPaymentWebhook rejects invalid or missing HMAC signature with 401 before persisting or processing", async () => {
  const { deps, paymentIntents, webhookEvents, paymentAttempts } = createPaymentHarness();
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "CARD",
      idempotencyKey: "idem_wh_sig",
    },
    deps,
  );

  const rawBody = JSON.stringify({
    eventId: "evt_bad_sig",
    eventType: "payment.confirmed",
    providerIntentId: created.paymentIntent.providerIntentId,
    status: "CONFIRMED",
  });

  await assert.rejects(
    () =>
      processPaymentWebhook(
        {
          provider: "testnet-mock-rail",
          rawBody,
          signatureHeader: "t=1700000000,v1=" + "0".repeat(64),
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 401,
  );

  await assert.rejects(
    () =>
      processPaymentWebhook(
        {
          provider: "testnet-mock-rail",
          rawBody,
          signatureHeader: null,
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 401,
  );

  assert.equal(webhookEvents.size, 0);
  assert.equal(paymentAttempts.length, 0);
  assert.equal(paymentIntents.get(created.paymentIntent.id)!.status, "PENDING");
});

test("processPaymentWebhook persists RECEIVED first, deduplicates (provider, eventId), and applies monotonic out-of-order transitions", async () => {
  const { deps, webhookSecret, paymentIntents, webhookEvents, paymentAttempts } = createPaymentHarness();
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "CARD",
      idempotencyKey: "idem_wh_mono",
    },
    deps,
  );

  const now = new Date();
  const ts = Math.floor(now.getTime() / 1000);

  const confirmedBody = JSON.stringify({
    eventId: "evt_confirm_1",
    eventType: "payment.confirmed",
    providerIntentId: created.paymentIntent.providerIntentId,
    status: "CONFIRMED",
  });
  const confirmedSig = signWebhookPayload({
    rawBody: confirmedBody,
    secret: webhookSecret,
    timestampSeconds: ts,
  });

  const firstResult = await processPaymentWebhook(
    {
      provider: "testnet-mock-rail",
      rawBody: confirmedBody,
      signatureHeader: confirmedSig,
      now,
    },
    deps,
  );
  assert.equal(firstResult.deduplicated, false);
  assert.equal(firstResult.ignored, false);
  assert.equal(firstResult.webhookEvent.signatureVerified, true);
  assert.equal(firstResult.webhookEvent.status, "PROCESSED");
  assert.equal(paymentIntents.get(created.paymentIntent.id)!.status, "CONFIRMED");
  assert.equal(paymentAttempts.length, 1);

  // Duplicate delivery of evt_confirm_1 is deduplicated cleanly
  const dupResult = await processPaymentWebhook(
    {
      provider: "testnet-mock-rail",
      rawBody: confirmedBody,
      signatureHeader: confirmedSig,
      now,
    },
    deps,
  );
  assert.equal(dupResult.deduplicated, true);
  assert.equal(paymentAttempts.length, 1);

  // Out-of-order stale PROCESSING webhook after CONFIRMED must be ignored without regression
  const staleBody = JSON.stringify({
    eventId: "evt_stale_proc_1",
    eventType: "payment.processing",
    providerIntentId: created.paymentIntent.providerIntentId,
    status: "PROCESSING",
  });
  const staleSig = signWebhookPayload({
    rawBody: staleBody,
    secret: webhookSecret,
    timestampSeconds: ts,
  });

  const staleResult = await processPaymentWebhook(
    {
      provider: "testnet-mock-rail",
      rawBody: staleBody,
      signatureHeader: staleSig,
      now,
    },
    deps,
  );
  assert.equal(staleResult.deduplicated, false);
  assert.equal(staleResult.ignored, true);
  assert.equal(staleResult.webhookEvent.status, "IGNORED");
  assert.equal(paymentIntents.get(created.paymentIntent.id)!.status, "CONFIRMED");
  assert.equal(webhookEvents.size, 2);
  assert.equal(paymentAttempts.length, 2);
});

test("confirmPaymentIntent rejects forged client status and confirms only via verified webhook or provider poll", async () => {
  const pendingHarness = createPaymentHarness({
    pollStatusResult: { status: "PENDING", providerStatus: "awaiting_funds" },
  });
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "SINPE",
      idempotencyKey: "idem_confirm_1",
    },
    pendingHarness.deps,
  );

  // Attempt with forged client status must be rejected
  await assert.rejects(
    () =>
      confirmPaymentIntent(
        {
          paymentIntentId: created.paymentIntent.id,
          actorId: "guest_1",
          actorRole: "GUEST",
          status: "CONFIRMED",
        } as never,
        pendingHarness.deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && (err.status === 400 || err.status === 409),
  );
  assert.equal(pendingHarness.paymentIntents.get(created.paymentIntent.id)!.status, "PENDING");

  // Even without forged status, if provider poll says PENDING, confirmPaymentIntent refuses to confirm
  await assert.rejects(
    () =>
      confirmPaymentIntent(
        {
          paymentIntentId: created.paymentIntent.id,
          actorId: "guest_1",
          actorRole: "GUEST",
        },
        pendingHarness.deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 409,
  );
  assert.equal(pendingHarness.paymentIntents.get(created.paymentIntent.id)!.status, "PENDING");

  // Now simulate verified webhook confirming the intent -> confirmPaymentIntent succeeds idempotently
  const now = new Date();
  const webhookBody = JSON.stringify({
    eventId: "evt_wh_confirm_2",
    eventType: "payment.confirmed",
    paymentIntentId: created.paymentIntent.id,
    status: "CONFIRMED",
  });
  await processPaymentWebhook(
    {
      provider: "testnet-mock-rail",
      rawBody: webhookBody,
      signatureHeader: signWebhookPayload({
        rawBody: webhookBody,
        secret: pendingHarness.webhookSecret,
        timestampSeconds: Math.floor(now.getTime() / 1000),
      }),
      now,
    },
    pendingHarness.deps,
  );
  const confirmedFromWebhook = await confirmPaymentIntent(
    {
      paymentIntentId: created.paymentIntent.id,
      actorId: "guest_1",
      actorRole: "GUEST",
    },
    pendingHarness.deps,
  );
  assert.equal(confirmedFromWebhook.paymentIntent.status, "CONFIRMED");

  // Live provider poll returning CONFIRMED also confirms cleanly
  const pollHarness = createPaymentHarness({
    pollStatusResult: { status: "CONFIRMED", providerStatus: "settled" },
  });
  const created2 = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "CARD",
      idempotencyKey: "idem_confirm_poll",
    },
    pollHarness.deps,
  );
  const confirmedFromPoll = await confirmPaymentIntent(
    {
      paymentIntentId: created2.paymentIntent.id,
      actorId: "guest_1",
      actorRole: "GUEST",
    },
    pollHarness.deps,
  );
  assert.equal(confirmedFromPoll.paymentIntent.status, "CONFIRMED");
  assert.equal(confirmedFromPoll.source, "provider_poll");
});

test("getPaymentIntentStatus auto-marks EXPIRED when past expiresAt", async () => {
  const { deps } = createPaymentHarness();
  const createdAt = new Date("2026-12-08T00:00:00.000Z");
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "CARD",
      idempotencyKey: "idem_expiry_1",
      ttlMs: 15 * 60_000,
      now: createdAt,
    },
    deps,
  );

  const expiredRead = await getPaymentIntentStatus(
    {
      paymentIntentId: created.paymentIntent.id,
      actorId: "guest_1",
      actorRole: "GUEST",
      now: new Date("2026-12-08T00:16:00.000Z"),
    },
    deps,
  );
  assert.equal(expiredRead.status, "EXPIRED");
  assert.equal(expiredRead.nextStep.type, "RETRY_PAYMENT");
});

test("fundDepositEscrow returns 409 without CONFIRMED PaymentIntent or if usdcAmount < deposit.amount, and links EscrowRecord.paymentIntentId", async () => {
  const harness = createPaymentHarness({
    depositAmount: "250.000000",
    pollStatusResult: { status: "CONFIRMED", providerStatus: "settled" },
  });

  // 1. Missing confirmed PaymentIntent -> 409
  await assert.rejects(
    () =>
      fundDepositEscrow(
        { depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" },
        harness.escrowDeps,
      ),
    (err: unknown) => err instanceof EscrowServiceError && err.status === 409,
  );

  // 2. PENDING PaymentIntent -> 409
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "SINPE",
      idempotencyKey: "idem_gate_1",
    },
    harness.deps,
  );
  await assert.rejects(
    () =>
      fundDepositEscrow(
        {
          depositRequestId: "dep_1",
          actorId: "guest_1",
          actorRole: "GUEST",
          paymentIntentId: created.paymentIntent.id,
        },
        harness.escrowDeps,
      ),
    (err: unknown) => err instanceof EscrowServiceError && err.status === 409,
  );

  // 3. CONFIRMED PaymentIntent with insufficient usdcAmount -> 409
  await confirmPaymentIntent(
    {
      paymentIntentId: created.paymentIntent.id,
      actorId: "guest_1",
      actorRole: "GUEST",
    },
    harness.deps,
  );
  harness.paymentIntents.get(created.paymentIntent.id)!.usdcAmount = "249.000000";
  await assert.rejects(
    () =>
      fundDepositEscrow(
        {
          depositRequestId: "dep_1",
          actorId: "guest_1",
          actorRole: "GUEST",
          paymentIntentId: created.paymentIntent.id,
        },
        harness.escrowDeps,
      ),
    (err: unknown) => err instanceof EscrowServiceError && err.status === 409,
  );

  // 4. CONFIRMED PaymentIntent with sufficient usdcAmount -> succeeds and links EscrowRecord.paymentIntentId
  harness.paymentIntents.get(created.paymentIntent.id)!.usdcAmount = "250.000000";
  const funded = await fundDepositEscrow(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      paymentIntentId: created.paymentIntent.id,
    },
    harness.escrowDeps,
  );
  assert.equal((funded.deposit as { status: string }).status, "FUNDED");
  assert.equal(funded.escrow.paymentIntentId, created.paymentIntent.id);
});

test("webhook-signature supports t=...,v1=... rotation, sha256=hex, raw hex, base64, and rejects expired/tampered payloads", () => {
  const secret = "whsec_test_secret_123456";
  const rawBody = '{"eventId":"evt_1","status":"CONFIRMED"}';
  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  const tsSig = signWebhookPayload({ rawBody, secret, timestampSeconds: nowSec, format: "timestamped" });
  assert.equal(
    verifyWebhookSignature({
      provider: "tilopay",
      rawBody,
      signatureHeader: `t=${nowSec},v1=${"a".repeat(64)},${tsSig.split(",")[1]}`,
      secret,
      nowMs,
      toleranceSeconds: 300,
    }).valid,
    true,
  );

  // Expired timestamp rejected
  assert.equal(
    verifyWebhookSignature({
      provider: "tilopay",
      rawBody,
      signatureHeader: signWebhookPayload({ rawBody, secret, timestampSeconds: nowSec - 600 }),
      secret,
      nowMs,
      toleranceSeconds: 300,
    }).valid,
    false,
  );

  // Raw hex, sha256=<hex>, and base64
  const hexSig = signWebhookPayload({ rawBody, secret, format: "hex" });
  assert.equal(
    verifyWebhookSignature({ provider: "tilopay", rawBody, signatureHeader: hexSig, secret }).valid,
    true,
  );
  assert.equal(
    verifyWebhookSignature({
      provider: "tilopay",
      rawBody,
      signatureHeader: `sha256=${hexSig}`,
      secret,
    }).valid,
    true,
  );
  const b64Sig = signWebhookPayload({ rawBody, secret, format: "base64" });
  assert.equal(
    verifyWebhookSignature({ provider: "tilopay", rawBody, signatureHeader: b64Sig, secret }).valid,
    true,
  );

  // Tampered body rejected
  assert.equal(
    verifyWebhookSignature({
      provider: "tilopay",
      rawBody: '{"eventId":"evt_1","status":"FAILED"}',
      signatureHeader: hexSig,
      secret,
    }).valid,
    false,
  );
});

test("createPaymentIntentForDeposit enforces guest participant, PENDING_FUND status, and amount/currency validation", async () => {
  const { deps, deposits } = createPaymentHarness({ depositStatus: "DRAFT" });

  await assert.rejects(
    () =>
      createPaymentIntentForDeposit(
        {
          depositRequestId: "dep_1",
          actorId: "host_1",
          actorRole: "HOST",
          method: "CARD",
          idempotencyKey: "idem_host",
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 403,
  );

  await assert.rejects(
    () =>
      createPaymentIntentForDeposit(
        {
          depositRequestId: "dep_1",
          actorId: "guest_1",
          actorRole: "GUEST",
          method: "CARD",
          idempotencyKey: "idem_draft",
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 409,
  );

  deposits.get("dep_1")!.status = "PENDING_FUND";
  await assert.rejects(
    () =>
      createPaymentIntentForDeposit(
        {
          depositRequestId: "dep_1",
          actorId: "guest_1",
          actorRole: "GUEST",
          method: "CARD",
          fiatCurrency: "EUR",
          idempotencyKey: "idem_cur",
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 400,
  );

  await assert.rejects(
    () =>
      createPaymentIntentForDeposit(
        {
          depositRequestId: "dep_1",
          actorId: "guest_1",
          actorRole: "GUEST",
          method: "CARD",
          amount: 100,
          idempotencyKey: "idem_amt",
        },
        deps,
      ),
    (err: unknown) => err instanceof PaymentOrchestratorError && err.status === 400,
  );

  // Unlinked guest with matching guestEmail is allowed
  deposits.get("dep_1")!.guestId = null;
  const emailMatched = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_new",
      actorRole: "GUEST",
      actorEmail: "GUEST@example.com",
      method: "SINPE",
      idempotencyKey: "idem_email_match",
    },
    deps,
  );
  assert.equal(emailMatched.paymentIntent.status, "PENDING");
});

test("late webhook arriving after EXPIRED is marked IGNORED without reviving PaymentIntent", async () => {
  const { deps, webhookSecret, paymentIntents } = createPaymentHarness();
  const createdAt = new Date("2026-12-08T00:00:00.000Z");
  const created = await createPaymentIntentForDeposit(
    {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      method: "CARD",
      idempotencyKey: "idem_late_wh",
      ttlMs: 15 * 60_000,
      now: createdAt,
    },
    deps,
  );

  const expiredAt = new Date("2026-12-08T00:20:00.000Z");
  await getPaymentIntentStatus(
    {
      paymentIntentId: created.paymentIntent.id,
      actorId: "guest_1",
      actorRole: "GUEST",
      now: expiredAt,
    },
    deps,
  );
  assert.equal(paymentIntents.get(created.paymentIntent.id)!.status, "EXPIRED");

  const lateBody = JSON.stringify({
    eventId: "evt_late_1",
    eventType: "payment.confirmed",
    paymentIntentId: created.paymentIntent.id,
    status: "CONFIRMED",
  });
  const res = await processPaymentWebhook(
    {
      provider: "testnet-mock-rail",
      rawBody: lateBody,
      signatureHeader: signWebhookPayload({
        rawBody: lateBody,
        secret: webhookSecret,
        timestampSeconds: Math.floor(expiredAt.getTime() / 1000),
      }),
      now: expiredAt,
    },
    deps,
  );
  assert.equal(res.ignored, true);
  assert.equal(res.webhookEvent.status, "IGNORED");
  assert.equal(paymentIntents.get(created.paymentIntent.id)!.status, "EXPIRED");
});
