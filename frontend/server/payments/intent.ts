import {
  assertSupportedEscrowCurrency,
  UnsupportedEscrowCurrencyError,
} from "../../lib/escrow-currency.ts";
import { isAdminAssignedToCase } from "../auth/case-access.ts";
import type { SessionPayload } from "../auth/session.ts";
import {
  FEE_ABSORPTION_POLICIES,
  getPaymentRailProvider,
  PAYMENT_METHODS,
  PaymentRailConfigurationError,
  type FeeAbsorptionPolicy,
  type PaymentMethod,
  type PaymentRailProvider,
} from "./rail-provider.ts";

export interface PaymentIntentInput {
  depositRequestId?: unknown;
  method?: unknown;
  feePolicy?: unknown;
}

export interface PaymentIntentDepositRow {
  id: string;
  hostId: string;
  guestId: string | null;
  assignedMediatorId?: string | null;
  guestEmail: string;
  amount: unknown;
  currency: string;
  guest?: { stellarPublicKey: string | null } | null;
}

export interface PaymentIntentDeps {
  db?: {
    depositRequest: {
      findUnique(args: {
        where: { id: string };
        include: { guest: { select: { stellarPublicKey: true } } };
      }): Promise<PaymentIntentDepositRow | null>;
    };
    auditEvent: {
      create(args: { data: Record<string, unknown> }): Promise<unknown>;
    };
  };
  provider?: Pick<PaymentRailProvider, "estimateFees" | "createDepositIntent">;
}

export class PaymentIntentError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PaymentIntentError";
    this.status = status;
  }
}

export function getPaymentIntentErrorStatus(error: unknown): {
  status: number;
  message: string;
  code?: string;
} {
  if (error instanceof PaymentRailConfigurationError)
    return { status: error.status, message: error.message, code: error.code };
  if (error instanceof PaymentIntentError) return { status: error.status, message: error.message };
  if (error instanceof UnsupportedEscrowCurrencyError)
    return { status: error.status, message: error.message };
  return {
    status: 500,
    message: error instanceof Error ? error.message : "Internal server error.",
  };
}

export async function createDepositPaymentIntent(
  session: Pick<SessionPayload, "userId" | "email" | "role" | "stellarPublicKey">,
  body: PaymentIntentInput | null,
  deps?: PaymentIntentDeps,
) {
  const depositRequestId =
    typeof body?.depositRequestId === "string" ? body.depositRequestId.trim() : "";
  const method = PAYMENT_METHODS.includes(body?.method as PaymentMethod)
    ? (body?.method as PaymentMethod)
    : null;
  const feePolicy =
    body?.feePolicy === undefined
      ? "HOST_ABSORBS"
      : FEE_ABSORPTION_POLICIES.includes(body.feePolicy as FeeAbsorptionPolicy)
        ? (body.feePolicy as FeeAbsorptionPolicy)
        : null;
  if (!depositRequestId || !method || !feePolicy) {
    throw new PaymentIntentError(
      "Valid depositRequestId, method, and feePolicy are required.",
      400,
    );
  }

  const db =
    deps?.db ??
    ((await import("@/server/db")).prisma as unknown as NonNullable<PaymentIntentDeps["db"]>);
  const deposit = await db.depositRequest.findUnique({
    where: { id: depositRequestId },
    include: { guest: { select: { stellarPublicKey: true } } },
  });
  if (!deposit) throw new PaymentIntentError("Deposit request not found.", 404);

  const isParticipant =
    session.role === "ADMIN_MEDIATOR"
      ? isAdminAssignedToCase(session.userId, deposit.assignedMediatorId)
      : deposit.hostId === session.userId ||
        deposit.guestId === session.userId ||
        deposit.guestEmail.toLowerCase() === session.email.toLowerCase();
  if (!isParticipant) throw new PaymentIntentError("Forbidden.", 403);

  try {
    assertSupportedEscrowCurrency(deposit.currency);
  } catch (error) {
    throw new PaymentIntentError(
      error instanceof Error ? error.message : "Unsupported deposit currency.",
      422,
    );
  }

  const provider = deps?.provider ?? getPaymentRailProvider();
  const amountUsd = Number(deposit.amount);
  const feeEstimate = provider.estimateFees({ amountUsd, method, policy: feePolicy });
  const intent = await provider.createDepositIntent({
    depositRequestId: deposit.id,
    amountUsd,
    method,
    policy: feePolicy,
    guestPublicKey: deposit.guest?.stellarPublicKey ?? session.stellarPublicKey ?? undefined,
  });

  if (session.role === "ADMIN_MEDIATOR") {
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id,
        actorId: session.userId,
        actorRole: session.role,
        eventType: "ADMIN_PAYMENT_INTENT_CREATED",
        metadata: { method, feePolicy, route: "payments_intent" },
      },
    });
  }

  return { intent, feeEstimate };
}
