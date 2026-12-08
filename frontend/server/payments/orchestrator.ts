import {
  InvalidPaymentIntentTransitionError,
  assertPaymentIntentTransition,
  canTransitionPaymentIntentStatus,
  toLedgerMicroUnits,
  type PaymentIntentStatus,
} from "../../lib/fiat-domain.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import {
  FEE_ABSORPTION_POLICIES,
  PAYMENT_METHODS,
  getPaymentRailProvider,
  type FeeAbsorptionPolicy,
  type FeeEstimate,
  type PaymentMethod,
  type PaymentRailProvider,
  type PollPaymentIntentInput,
  type PollPaymentIntentResult,
} from "./rail-provider.ts";
import {
  verifyWebhookSignature,
  type WebhookSignatureConfig,
} from "./webhook-signature.ts";

export type PaymentActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";
export type WebhookEventStatus = "RECEIVED" | "PROCESSED" | "IGNORED" | "FAILED";

export const SUPPORTED_FIAT_CURRENCIES = ["USD", "CRC"] as const;
export type SupportedFiatCurrency = (typeof SUPPORTED_FIAT_CURRENCIES)[number];

export const DEFAULT_PAYMENT_INTENT_TTL_MS: Record<PaymentMethod, number> = {
  CARD: 15 * 60_000,
  SINPE: 30 * 60_000,
};

export class PaymentOrchestratorError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PaymentOrchestratorError";
    this.status = status;
  }
}

export function getPaymentOrchestratorErrorStatus(error: unknown): {
  status: number;
  message: string;
} {
  if (error instanceof PaymentOrchestratorError) {
    return { status: error.status, message: error.message };
  }
  if (error instanceof InvalidPaymentIntentTransitionError) {
    return { status: 409, message: error.message };
  }
  return {
    status: 500,
    message: error instanceof Error ? error.message : "Internal server error.",
  };
}

export type DepositSnapshot = {
  id: string;
  publicSlug: string;
  hostId: string;
  guestId: string | null;
  assignedMediatorId?: string | null;
  guestEmail: string;
  amount: unknown;
  currency: string;
  status: string;
  guest?: { id: string; email: string; stellarPublicKey: string | null } | null;
};

export type PaymentAttemptRecord = {
  id: string;
  paymentIntentId: string;
  providerEvent: string;
  providerStatus: string;
  rawPayload: unknown;
  errorMessage: string | null;
  createdAt: Date | string;
};

export type PaymentIntentRecord = {
  id: string;
  depositRequestId: string;
  userId: string;
  provider: string;
  method: string;
  fiatCurrency: string;
  fiatAmount: unknown;
  usdcAmount: unknown;
  fxQuoteId?: string | null;
  feePolicy: string;
  status: PaymentIntentStatus;
  providerIntentId: string | null;
  idempotencyKey: string;
  expiresAt: Date | string;
  confirmedAt: Date | string | null;
  failureReason: string | null;
  metadata: unknown;
  createdAt: Date | string;
  updatedAt: Date | string;
  depositRequest?: DepositSnapshot | null;
  attempts?: PaymentAttemptRecord[];
};

export type WebhookEventRecord = {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
  signatureVerified: boolean;
  status: WebhookEventStatus;
  errorMessage: string | null;
  processedAt: Date | string | null;
  createdAt: Date | string;
};

export type PaymentNextStep =
  | {
      type: "SINPE_TRANSFER" | "CARD_CHECKOUT";
      instructions: string;
      checkoutUrl: string | null;
      confirmEndpoint: string;
      expiresAt: string;
    }
  | {
      type: "WAIT_FOR_CONFIRMATION";
      instructions: string;
      confirmEndpoint: string;
      expiresAt: string;
    }
  | {
      type: "FUND_ESCROW";
      fundEndpoint: string;
    }
  | {
      type: "RETRY_PAYMENT";
      reason: string;
    };

export interface PaymentOrchestratorDb {
  depositRequest: {
    findUnique(args: {
      where: { id: string };
      include?: { guest?: { select: { id: true; email: true; stellarPublicKey: true } } };
    }): Promise<DepositSnapshot | null>;
  };
  paymentIntent: {
    findUnique(args: {
      where: { id?: string; idempotencyKey?: string; providerIntentId?: string };
      include?: Record<string, unknown>;
    }): Promise<PaymentIntentRecord | null>;
    findFirst?(args: {
      where: Record<string, unknown>;
      orderBy?: Record<string, unknown>;
    }): Promise<PaymentIntentRecord | null>;
    create(args: { data: Record<string, unknown> }): Promise<PaymentIntentRecord>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
      include?: Record<string, unknown>;
    }): Promise<PaymentIntentRecord>;
  };
  paymentAttempt: {
    create(args: { data: Record<string, unknown> }): Promise<PaymentAttemptRecord>;
  };
  webhookEvent: {
    findUnique(args: {
      where: { provider_eventId: { provider: string; eventId: string } };
    }): Promise<WebhookEventRecord | null>;
    create(args: { data: Record<string, unknown> }): Promise<WebhookEventRecord>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<WebhookEventRecord>;
  };
}

export interface PaymentOrchestratorDeps {
  db?: PaymentOrchestratorDb;
  provider?: PaymentRailProvider;
  pollProviderStatus?: (input: PollPaymentIntentInput) => Promise<PollPaymentIntentResult>;
  webhookConfigs?: Record<string, WebhookSignatureConfig>;
  env?: NodeJS.ProcessEnv;
}

export type CreatePaymentIntentForDepositInput = {
  depositRequestId: string;
  actorId: string;
  actorRole?: PaymentActorRole;
  actorEmail?: string;
  method: PaymentMethod;
  feePolicy?: FeeAbsorptionPolicy;
  fiatCurrency?: string;
  amount?: number;
  idempotencyKey: string;
  ttlMs?: number;
  now?: Date;
};

export type GetPaymentIntentStatusInput = {
  paymentIntentId: string;
  actorId: string;
  actorRole?: PaymentActorRole;
  actorEmail?: string;
  now?: Date;
};

export type ProcessPaymentWebhookInput = {
  provider: string;
  rawBody: string | Buffer;
  signatureHeader: string | null | undefined;
  now?: Date;
};

export type ConfirmPaymentIntentInput = {
  paymentIntentId: string;
  actorId: string;
  actorRole?: PaymentActorRole;
  actorEmail?: string;
  now?: Date;
};

async function resolveDeps(deps?: PaymentOrchestratorDeps) {
  const db =
    deps?.db ??
    ((await import("@/server/db")).prisma as unknown as PaymentOrchestratorDb);
  const provider = deps?.provider ?? getPaymentRailProvider();
  return {
    db,
    provider,
    pollProviderStatus:
      deps?.pollProviderStatus ??
      (provider.pollStatus ? (input: PollPaymentIntentInput) => provider.pollStatus!(input) : null),
    webhookConfigs: deps?.webhookConfigs,
    env: deps?.env ?? process.env,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === "P2002";
}

function isDepositGuest(
  deposit: DepositSnapshot,
  actorId: string,
  actorRole?: PaymentActorRole,
  actorEmail?: string,
): boolean {
  if (actorRole && actorRole !== "GUEST") return false;
  if (deposit.guestId) return deposit.guestId === actorId;
  if (!actorEmail) return false;
  return deposit.guestEmail.trim().toLowerCase() === actorEmail.trim().toLowerCase();
}

function isDepositParticipant(
  intent: PaymentIntentRecord,
  deposit: DepositSnapshot | null | undefined,
  actorId: string,
  actorRole?: PaymentActorRole,
  actorEmail?: string,
): boolean {
  if (intent.userId === actorId) return true;
  if (!deposit) return false;
  if (isDepositGuest(deposit, actorId, actorRole === "GUEST" ? "GUEST" : undefined, actorEmail)) {
    return true;
  }
  if (actorRole === "HOST" && deposit.hostId === actorId) return true;
  if (actorRole === "ADMIN_MEDIATOR" && isAdminAssignedToCase(actorId, deposit.assignedMediatorId)) {
    return true;
  }
  return false;
}

function extractIntentMetadata(intent: PaymentIntentRecord): {
  instructions: string | null;
  checkoutUrl: string | null;
  feeEstimate: FeeEstimate | null;
} {
  const meta =
    intent.metadata && typeof intent.metadata === "object" && !Array.isArray(intent.metadata)
      ? (intent.metadata as Record<string, unknown>)
      : {};
  return {
    instructions: typeof meta.instructions === "string" ? meta.instructions : null,
    checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null,
    feeEstimate:
      meta.feeEstimate && typeof meta.feeEstimate === "object"
        ? (meta.feeEstimate as FeeEstimate)
        : null,
  };
}

function buildNextStep(intent: PaymentIntentRecord): PaymentNextStep {
  const { instructions, checkoutUrl } = extractIntentMetadata(intent);
  const expiresAtIso = new Date(intent.expiresAt).toISOString();
  const confirmEndpoint = `/api/payments/intents/${encodeURIComponent(intent.id)}/confirm`;

  if (intent.status === "CONFIRMED") {
    return {
      type: "FUND_ESCROW",
      fundEndpoint: `/api/deposits/${encodeURIComponent(intent.depositRequestId)}/fund`,
    };
  }
  if (intent.status === "PROCESSING") {
    return {
      type: "WAIT_FOR_CONFIRMATION",
      instructions: instructions ?? "Payment is being processed by the provider.",
      confirmEndpoint,
      expiresAt: expiresAtIso,
    };
  }
  if (intent.status === "FAILED" || intent.status === "EXPIRED" || intent.status === "REFUNDED") {
    return {
      type: "RETRY_PAYMENT",
      reason:
        intent.failureReason ??
        `Payment intent is ${intent.status.toLowerCase()}. Create a new payment intent to retry.`,
    };
  }
  return {
    type: intent.method === "SINPE" ? "SINPE_TRANSFER" : "CARD_CHECKOUT",
    instructions: instructions ?? `Complete ${intent.method} payment to confirm deposit funding.`,
    checkoutUrl,
    confirmEndpoint,
    expiresAt: expiresAtIso,
  };
}

function assertIdempotentIntentMatch(
  existing: PaymentIntentRecord,
  expected: {
    depositRequestId: string;
    actorId: string;
    method: PaymentMethod;
    feePolicy: FeeAbsorptionPolicy;
    fiatCurrency: string;
  },
): void {
  if (
    existing.depositRequestId !== expected.depositRequestId ||
    existing.userId !== expected.actorId ||
    existing.method !== expected.method ||
    existing.feePolicy !== expected.feePolicy ||
    existing.fiatCurrency !== expected.fiatCurrency
  ) {
    throw new PaymentOrchestratorError(
      "Idempotency key conflict: key is already associated with a different payment intent.",
      409,
    );
  }
}

/**
 * Creates (or idempotently replays) a persisted `PaymentIntent` for a deposit in `PENDING_FUND`.
 */
export async function createPaymentIntentForDeposit(
  input: CreatePaymentIntentForDepositInput,
  deps?: PaymentOrchestratorDeps,
) {
  const depositRequestId = input.depositRequestId?.trim();
  const actorId = input.actorId?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();

  if (!depositRequestId || !actorId || !idempotencyKey) {
    throw new PaymentOrchestratorError(
      "depositRequestId, actorId, and idempotencyKey are required.",
      400,
    );
  }

  if (!PAYMENT_METHODS.includes(input.method)) {
    throw new PaymentOrchestratorError("Unsupported payment method.", 400);
  }

  const feePolicy: FeeAbsorptionPolicy = input.feePolicy ?? "HOST_ABSORBS";
  if (!FEE_ABSORPTION_POLICIES.includes(feePolicy)) {
    throw new PaymentOrchestratorError("Unsupported fee policy.", 400);
  }

  const fiatCurrency = (input.fiatCurrency ?? "USD").trim().toUpperCase();
  if (!SUPPORTED_FIAT_CURRENCIES.includes(fiatCurrency as SupportedFiatCurrency)) {
    throw new PaymentOrchestratorError(
      `Unsupported fiat currency "${fiatCurrency}". Supported: ${SUPPORTED_FIAT_CURRENCIES.join(", ")}.`,
      400,
    );
  }

  const { db, provider } = await resolveDeps(deps);
  const deposit = await db.depositRequest.findUnique({
    where: { id: depositRequestId },
    include: { guest: { select: { id: true, email: true, stellarPublicKey: true } } },
  });
  if (!deposit) {
    throw new PaymentOrchestratorError("Deposit request not found.", 404);
  }

  if (!isDepositGuest(deposit, actorId, input.actorRole, input.actorEmail)) {
    throw new PaymentOrchestratorError("Only the deposit guest can initiate payment.", 403);
  }

  if (deposit.status !== "PENDING_FUND") {
    throw new PaymentOrchestratorError(
      `Deposit must be PENDING_FUND to initiate payment (current: ${deposit.status}).`,
      409,
    );
  }

  const amountUsd = Number(deposit.amount);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new PaymentOrchestratorError("Deposit amount must be a positive finite number.", 422);
  }

  if (input.amount !== undefined) {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new PaymentOrchestratorError("Provided payment amount must be a positive finite number.", 400);
    }
    if (toLedgerMicroUnits(input.amount, "amount") !== toLedgerMicroUnits(String(deposit.amount), "deposit.amount")) {
      throw new PaymentOrchestratorError("Provided amount does not match deposit amount.", 400);
    }
  }

  const existing = await db.paymentIntent.findUnique({
    where: { idempotencyKey },
  });
  if (existing) {
    assertIdempotentIntentMatch(existing, {
      depositRequestId: deposit.id,
      actorId,
      method: input.method,
      feePolicy,
      fiatCurrency,
    });
    const meta = extractIntentMetadata(existing);
    return {
      paymentIntent: existing,
      checkoutUrl: meta.checkoutUrl,
      nextStep: buildNextStep(existing),
      feeEstimate:
        meta.feeEstimate ?? provider.estimateFees({ amountUsd, method: input.method, policy: feePolicy }),
      idempotentReplay: true,
    };
  }

  const feeEstimate = provider.estimateFees({
    amountUsd,
    method: input.method,
    policy: feePolicy,
  });
  const providerIntent = await provider.createDepositIntent({
    depositRequestId: deposit.id,
    amountUsd,
    method: input.method,
    policy: feePolicy,
    guestPublicKey: deposit.guest?.stellarPublicKey ?? undefined,
    idempotencyKey,
  });

  const now = input.now ?? new Date();
  const ttlMs = input.ttlMs ?? DEFAULT_PAYMENT_INTENT_TTL_MS[input.method];
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new PaymentOrchestratorError("ttlMs must be a positive duration.", 400);
  }
  const expiresAt = new Date(now.getTime() + ttlMs);
  const checkoutUrl = providerIntent.checkoutUrl ?? null;

  try {
    const created = await db.paymentIntent.create({
      data: {
        depositRequestId: deposit.id,
        userId: actorId,
        provider: provider.name,
        method: input.method,
        fiatCurrency,
        fiatAmount: feeEstimate.guestChargedAmount,
        usdcAmount: feeEstimate.netUsdcAmount,
        feePolicy,
        status: "PENDING",
        providerIntentId: providerIntent.intentId,
        idempotencyKey,
        expiresAt,
        metadata: {
          instructions: providerIntent.instructions,
          checkoutUrl,
          feeEstimate,
          mode: providerIntent.mode,
        },
      },
    });

    return {
      paymentIntent: created,
      checkoutUrl,
      nextStep: buildNextStep(created),
      feeEstimate,
      idempotentReplay: false,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const raced = await db.paymentIntent.findUnique({ where: { idempotencyKey } });
      if (raced) {
        assertIdempotentIntentMatch(raced, {
          depositRequestId: deposit.id,
          actorId,
          method: input.method,
          feePolicy,
          fiatCurrency,
        });
        const meta = extractIntentMetadata(raced);
        return {
          paymentIntent: raced,
          checkoutUrl: meta.checkoutUrl,
          nextStep: buildNextStep(raced),
          feeEstimate: meta.feeEstimate ?? feeEstimate,
          idempotentReplay: true,
        };
      }
    }
    throw error;
  }
}

async function expireIntentIfNeeded(
  db: PaymentOrchestratorDb,
  intent: PaymentIntentRecord,
  now: Date,
): Promise<PaymentIntentRecord> {
  if (
    (intent.status === "CREATED" || intent.status === "PENDING") &&
    new Date(intent.expiresAt).getTime() <= now.getTime()
  ) {
    assertPaymentIntentTransition(intent.status, "EXPIRED");
    return db.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: "EXPIRED",
        failureReason: intent.failureReason ?? "Payment intent expired before confirmation.",
      },
      include: {
        depositRequest: true,
        attempts: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });
  }
  return intent;
}

/**
 * Participant-scoped read for `PaymentIntent` status, auto-expiring `CREATED`/`PENDING` intents past `expiresAt`.
 */
export async function getPaymentIntentStatus(
  input: GetPaymentIntentStatusInput,
  deps?: PaymentOrchestratorDeps,
) {
  const paymentIntentId = input.paymentIntentId?.trim();
  const actorId = input.actorId?.trim();
  if (!paymentIntentId || !actorId) {
    throw new PaymentOrchestratorError("paymentIntentId and actorId are required.", 400);
  }

  const { db } = await resolveDeps(deps);
  const loaded = await db.paymentIntent.findUnique({
    where: { id: paymentIntentId },
    include: {
      depositRequest: true,
      attempts: { orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
  if (!loaded) {
    throw new PaymentOrchestratorError("Payment intent not found.", 404);
  }

  const deposit =
    loaded.depositRequest ??
    (await db.depositRequest.findUnique({ where: { id: loaded.depositRequestId } }));
  if (!isDepositParticipant(loaded, deposit, actorId, input.actorRole, input.actorEmail)) {
    throw new PaymentOrchestratorError("Forbidden.", 403);
  }

  const now = input.now ?? new Date();
  const current = await expireIntentIfNeeded(db, loaded, now);
  const latestAttemptError =
    current.attempts?.find((attempt) => typeof attempt.errorMessage === "string" && attempt.errorMessage.trim())
      ?.errorMessage ?? null;

  return {
    paymentIntent: current,
    status: current.status,
    expiresAt: new Date(current.expiresAt).toISOString(),
    lastError: current.failureReason ?? latestAttemptError,
    nextStep: buildNextStep(current),
  };
}

function mapProviderWebhookStatus(
  eventType: string,
  rawStatus: string | undefined,
): PaymentIntentStatus | null {
  const candidates = [rawStatus, eventType]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toUpperCase());

  for (const candidate of candidates) {
    if (
      candidate === "CONFIRMED" ||
      candidate === "SUCCEEDED" ||
      candidate === "COMPLETED" ||
      candidate === "PAID" ||
      candidate === "PAYMENT.CONFIRMED" ||
      candidate === "PAYMENT.SUCCEEDED" ||
      candidate === "PAYMENT_INTENT.SUCCEEDED"
    ) {
      return "CONFIRMED";
    }
    if (
      candidate === "PROCESSING" ||
      candidate === "PAYMENT.PROCESSING" ||
      candidate === "PAYMENT_INTENT.PROCESSING"
    ) {
      return "PROCESSING";
    }
    if (
      candidate === "PENDING" ||
      candidate === "PENDING_PAYMENT" ||
      candidate === "REQUIRES_ACTION" ||
      candidate === "PAYMENT.PENDING"
    ) {
      return "PENDING";
    }
    if (
      candidate === "FAILED" ||
      candidate === "DECLINED" ||
      candidate === "CANCELLED" ||
      candidate === "PAYMENT.FAILED" ||
      candidate === "PAYMENT_INTENT.PAYMENT_FAILED"
    ) {
      return "FAILED";
    }
    if (candidate === "EXPIRED" || candidate === "PAYMENT.EXPIRED") {
      return "EXPIRED";
    }
    if (
      candidate === "REFUNDED" ||
      candidate === "PAYMENT.REFUNDED" ||
      candidate === "CHARGE.REFUNDED"
    ) {
      return "REFUNDED";
    }
  }
  return null;
}

function parseWebhookEnvelope(rawBody: string | Buffer) {
  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new PaymentOrchestratorError("Webhook body must be valid JSON.", 400);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PaymentOrchestratorError("Webhook payload must be a JSON object.", 400);
  }

  const obj = parsed as Record<string, unknown>;
  const dataObj =
    obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : {};

  const eventId =
    typeof obj.eventId === "string"
      ? obj.eventId.trim()
      : typeof obj.id === "string"
        ? obj.id.trim()
        : "";
  const eventType =
    typeof obj.eventType === "string"
      ? obj.eventType.trim()
      : typeof obj.type === "string"
        ? obj.type.trim()
        : "";

  if (!eventId || !eventType) {
    throw new PaymentOrchestratorError("Webhook payload must include eventId and eventType.", 400);
  }

  const paymentIntentId =
    typeof obj.paymentIntentId === "string"
      ? obj.paymentIntentId.trim()
      : typeof dataObj.paymentIntentId === "string"
        ? dataObj.paymentIntentId.trim()
        : undefined;
  const providerIntentId =
    typeof obj.providerIntentId === "string"
      ? obj.providerIntentId.trim()
      : typeof obj.intentId === "string"
        ? obj.intentId.trim()
        : typeof dataObj.providerIntentId === "string"
          ? dataObj.providerIntentId.trim()
          : typeof dataObj.intentId === "string"
            ? dataObj.intentId.trim()
            : undefined;
  const rawProviderStatus =
    typeof obj.providerStatus === "string"
      ? obj.providerStatus.trim()
      : typeof obj.status === "string"
        ? obj.status.trim()
        : typeof dataObj.status === "string"
          ? dataObj.status.trim()
          : undefined;
  const errorMessage =
    typeof obj.errorMessage === "string"
      ? obj.errorMessage.trim()
      : typeof obj.failureReason === "string"
        ? obj.failureReason.trim()
        : typeof dataObj.errorMessage === "string"
          ? dataObj.errorMessage.trim()
          : undefined;

  return {
    payload: obj,
    eventId,
    eventType,
    paymentIntentId,
    providerIntentId,
    rawProviderStatus,
    errorMessage,
  };
}

/**
 * Verifies HMAC signature over raw body, persists `WebhookEvent` (`RECEIVED`) before applying,
 * deduplicates `(provider, eventId)`, records `PaymentAttempt`, and applies monotonic transitions.
 */
export async function processPaymentWebhook(
  input: ProcessPaymentWebhookInput,
  deps?: PaymentOrchestratorDeps,
) {
  const provider = input.provider?.trim().toLowerCase();
  if (!provider) {
    throw new PaymentOrchestratorError("Webhook provider is required.", 400);
  }

  const { db, webhookConfigs, env } = await resolveDeps(deps);
  const now = input.now ?? new Date();

  const sigCheck = verifyWebhookSignature({
    provider,
    rawBody: input.rawBody,
    signatureHeader: input.signatureHeader,
    nowMs: now.getTime(),
    env,
    providerConfigs: webhookConfigs,
  });
  if (!sigCheck.valid) {
    throw new PaymentOrchestratorError(sigCheck.reason, 401);
  }

  const envelope = parseWebhookEnvelope(input.rawBody);

  const existingEvent = await db.webhookEvent.findUnique({
    where: { provider_eventId: { provider, eventId: envelope.eventId } },
  });
  if (existingEvent) {
    return {
      deduplicated: true,
      ignored: existingEvent.status === "IGNORED",
      webhookEvent: existingEvent,
      paymentIntent: null as PaymentIntentRecord | null,
    };
  }

  let persistedEvent: WebhookEventRecord;
  try {
    persistedEvent = await db.webhookEvent.create({
      data: {
        provider,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        payload: envelope.payload,
        signatureVerified: true,
        status: "RECEIVED",
      },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const racedEvent = await db.webhookEvent.findUnique({
        where: { provider_eventId: { provider, eventId: envelope.eventId } },
      });
      if (racedEvent) {
        return {
          deduplicated: true,
          ignored: racedEvent.status === "IGNORED",
          webhookEvent: racedEvent,
          paymentIntent: null as PaymentIntentRecord | null,
        };
      }
    }
    throw error;
  }

  try {
    const intent = envelope.paymentIntentId
      ? await db.paymentIntent.findUnique({ where: { id: envelope.paymentIntentId } })
      : envelope.providerIntentId
        ? await db.paymentIntent.findUnique({
            where: { providerIntentId: envelope.providerIntentId },
          })
        : null;

    if (!intent || intent.provider.toLowerCase() !== provider) {
      const ignoredEvent = await db.webhookEvent.update({
        where: { id: persistedEvent.id },
        data: {
          status: "IGNORED",
          errorMessage: intent
            ? `PaymentIntent belongs to provider "${intent.provider}", not "${provider}".`
            : "Target PaymentIntent not found.",
          processedAt: now,
        },
      });
      return {
        deduplicated: false,
        ignored: true,
        webhookEvent: ignoredEvent,
        paymentIntent: null as PaymentIntentRecord | null,
      };
    }

    const providerStatus = envelope.rawProviderStatus ?? envelope.eventType;
    await db.paymentAttempt.create({
      data: {
        paymentIntentId: intent.id,
        providerEvent: envelope.eventType,
        providerStatus,
        rawPayload: envelope.payload,
        errorMessage: envelope.errorMessage ?? null,
      },
    });

    const targetStatus = mapProviderWebhookStatus(envelope.eventType, envelope.rawProviderStatus);
    if (!targetStatus || !canTransitionPaymentIntentStatus(intent.status, targetStatus)) {
      const reason = targetStatus
        ? `Ignored out-of-order or duplicate transition from ${intent.status} to ${targetStatus}.`
        : `Unmapped webhook event "${envelope.eventType}" (${providerStatus}).`;
      const ignoredEvent = await db.webhookEvent.update({
        where: { id: persistedEvent.id },
        data: {
          status: "IGNORED",
          errorMessage: reason,
          processedAt: now,
        },
      });
      return {
        deduplicated: false,
        ignored: true,
        webhookEvent: ignoredEvent,
        paymentIntent: intent,
      };
    }

    assertPaymentIntentTransition(intent.status, targetStatus);
    const updatedIntent = await db.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: targetStatus,
        ...(targetStatus === "CONFIRMED"
          ? { confirmedAt: intent.confirmedAt ?? now, failureReason: null }
          : {}),
        ...(targetStatus === "FAILED" || targetStatus === "EXPIRED"
          ? { failureReason: envelope.errorMessage ?? intent.failureReason }
          : {}),
      },
    });

    const processedEvent = await db.webhookEvent.update({
      where: { id: persistedEvent.id },
      data: {
        status: "PROCESSED",
        processedAt: now,
      },
    });

    return {
      deduplicated: false,
      ignored: false,
      webhookEvent: processedEvent,
      paymentIntent: updatedIntent,
    };
  } catch (error) {
    await db.webhookEvent
      .update({
        where: { id: persistedEvent.id },
        data: {
          status: "FAILED",
          errorMessage: error instanceof Error ? error.message : "Webhook processing error.",
          processedAt: now,
        },
      })
      .catch(() => {});
    throw error;
  }
}

/**
 * Idempotently confirms a `PaymentIntent` ONLY from persisted verified webhook state
 * or a live provider `pollStatus` call. Never trusts client-supplied status fields.
 */
export async function confirmPaymentIntent(
  input: ConfirmPaymentIntentInput,
  deps?: PaymentOrchestratorDeps,
) {
  if ("status" in input && (input as Record<string, unknown>).status !== undefined) {
    throw new PaymentOrchestratorError(
      "Client-supplied payment status is not accepted.",
      400,
    );
  }

  const paymentIntentId = input.paymentIntentId?.trim();
  const actorId = input.actorId?.trim();
  if (!paymentIntentId || !actorId) {
    throw new PaymentOrchestratorError("paymentIntentId and actorId are required.", 400);
  }

  const { db, pollProviderStatus } = await resolveDeps(deps);
  const loaded = await db.paymentIntent.findUnique({
    where: { id: paymentIntentId },
    include: { depositRequest: true },
  });
  if (!loaded) {
    throw new PaymentOrchestratorError("Payment intent not found.", 404);
  }

  const deposit =
    loaded.depositRequest ??
    (await db.depositRequest.findUnique({ where: { id: loaded.depositRequestId } }));
  if (!deposit) {
    throw new PaymentOrchestratorError("Deposit request not found.", 404);
  }

  if (!isDepositGuest(deposit, actorId, input.actorRole, input.actorEmail)) {
    throw new PaymentOrchestratorError("Only the deposit guest can confirm payment.", 403);
  }

  if (loaded.status === "CONFIRMED") {
    return {
      paymentIntent: loaded,
      confirmed: true,
      source: "persisted" as const,
      idempotentReplay: true,
    };
  }

  const now = input.now ?? new Date();
  const current = await expireIntentIfNeeded(db, loaded, now);
  if (current.status === "EXPIRED" || current.status === "FAILED" || current.status === "REFUNDED") {
    throw new PaymentOrchestratorError(
      `Cannot confirm payment intent in terminal status ${current.status}.`,
      409,
    );
  }

  if (!pollProviderStatus) {
    throw new PaymentOrchestratorError(
      "Payment has not been confirmed by provider webhook yet.",
      409,
    );
  }

  const pollResult = await pollProviderStatus({
    paymentIntentId: current.id,
    providerIntentId: current.providerIntentId,
    depositRequestId: current.depositRequestId,
    amountUsd: Number(current.usdcAmount),
    method: current.method,
  });

  await db.paymentAttempt.create({
    data: {
      paymentIntentId: current.id,
      providerEvent: "poll_status",
      providerStatus: pollResult.providerStatus,
      rawPayload: pollResult.rawPayload,
      errorMessage: pollResult.errorMessage ?? null,
    },
  });

  if (pollResult.status === "CONFIRMED") {
    assertPaymentIntentTransition(current.status, "CONFIRMED");
    const updated = await db.paymentIntent.update({
      where: { id: current.id },
      data: {
        status: "CONFIRMED",
        confirmedAt: current.confirmedAt ?? now,
        failureReason: null,
      },
    });
    return {
      paymentIntent: updated,
      confirmed: true,
      source: "provider_poll" as const,
      idempotentReplay: false,
    };
  }

  if (pollResult.status === "FAILED" || pollResult.status === "EXPIRED") {
    if (canTransitionPaymentIntentStatus(current.status, pollResult.status)) {
      assertPaymentIntentTransition(current.status, pollResult.status);
      await db.paymentIntent.update({
        where: { id: current.id },
        data: {
          status: pollResult.status,
          failureReason:
            pollResult.errorMessage ?? `Provider reported payment ${pollResult.status.toLowerCase()}.`,
        },
      });
    }
    throw new PaymentOrchestratorError(
      pollResult.errorMessage ?? `Payment ${pollResult.status.toLowerCase()} by provider.`,
      409,
    );
  }

  if (
    pollResult.status === "PROCESSING" &&
    canTransitionPaymentIntentStatus(current.status, "PROCESSING")
  ) {
    assertPaymentIntentTransition(current.status, "PROCESSING");
    await db.paymentIntent.update({
      where: { id: current.id },
      data: { status: "PROCESSING" },
    });
  }

  throw new PaymentOrchestratorError(
    "Payment has not been confirmed by provider yet.",
    409,
  );
}
