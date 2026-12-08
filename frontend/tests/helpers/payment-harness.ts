import { randomUUID } from "node:crypto";
import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { PaymentIntentStatus } from "../../lib/fiat-domain.ts";
import type { EscrowDeps } from "../../server/deposits/escrow.ts";
import type {
  PaymentOrchestratorDeps,
  WebhookEventStatus,
} from "../../server/payments/orchestrator.ts";
import {
  TestnetMockRailProvider,
  type PaymentRailProvider,
  type PollPaymentIntentResult,
} from "../../server/payments/rail-provider.ts";
import { createEscrowTestDeps } from "./escrow-test-deps.ts";
import { completeOnboarding } from "./onboarding-fixtures.ts";

export type Row = Record<string, unknown> & { id: string };

export function createPaymentHarness(options?: {
  depositStatus?: DepositStatus;
  depositAmount?: string;
  webhookSecret?: string;
  /** Replaces the default mock-backed provider (e.g. a failure-injecting fake). */
  provider?: PaymentRailProvider;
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
      .sort(
        (a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime(),
      ),
  });

  const baseProvider = new TestnetMockRailProvider();
  const provider: PaymentRailProvider = options?.provider ?? {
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
      findUnique: async ({
        where,
      }: {
        where: { id?: string; idempotencyKey?: string; providerIntentId?: string };
      }) => {
        const found = [...paymentIntents.values()].find(
          (pi) =>
            (where.id && pi.id === where.id) ||
            (where.idempotencyKey && pi.idempotencyKey === where.idempotencyKey) ||
            (where.providerIntentId && pi.providerIntentId === where.providerIntentId),
        );
        return found ? (hydrateIntent(found) as never) : null;
      },
      findFirst: async ({
        where,
      }: {
        where: { depositRequestId?: string; status?: PaymentIntentStatus };
      }) => {
        const matches = [...paymentIntents.values()]
          .filter(
            (pi) =>
              (!where.depositRequestId || pi.depositRequestId === where.depositRequestId) &&
              (!where.status || pi.status === where.status),
          )
          .sort(
            (a, b) =>
              new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime(),
          );
        return matches[0] ? (hydrateIntent(matches[0]) as never) : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if ([...paymentIntents.values()].some((pi) => pi.idempotencyKey === data.idempotencyKey)) {
          const err = new Error("Unique constraint failed on idempotencyKey") as Error & {
            code?: string;
          };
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
          const err = new Error("Unique constraint failed on (provider, eventId)") as Error & {
            code?: string;
          };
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
      upsert: async ({ create }: { create: Record<string, unknown> }) =>
        ({ id: "esc_1", ...create }) as never,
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
