import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  createPaymentIntentForDeposit,
  getPaymentOrchestratorErrorStatus,
} from "@/server/payments/orchestrator";
import {
  FEE_ABSORPTION_POLICIES,
  PAYMENT_METHODS,
  type FeeAbsorptionPolicy,
  type PaymentMethod,
} from "@/server/payments/rail-provider";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    depositRequestId?: unknown;
    method?: unknown;
    feePolicy?: unknown;
    fiatCurrency?: unknown;
    amount?: unknown;
    idempotencyKey?: unknown;
  } | null;

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "JSON object body is required." }, { status: 400 });
  }

  const depositRequestId =
    typeof body.depositRequestId === "string" ? body.depositRequestId.trim() : "";
  const method = PAYMENT_METHODS.includes(body.method as PaymentMethod)
    ? (body.method as PaymentMethod)
    : null;
  const feePolicy =
    body.feePolicy === undefined
      ? "HOST_ABSORBS"
      : FEE_ABSORPTION_POLICIES.includes(body.feePolicy as FeeAbsorptionPolicy)
        ? (body.feePolicy as FeeAbsorptionPolicy)
        : null;

  if (!depositRequestId || !method || !feePolicy) {
    return NextResponse.json(
      { error: "Valid depositRequestId, method, and feePolicy are required." },
      { status: 400 },
    );
  }

  if (body.fiatCurrency !== undefined && typeof body.fiatCurrency !== "string") {
    return NextResponse.json({ error: "Invalid fiatCurrency." }, { status: 400 });
  }
  const fiatCurrency =
    typeof body.fiatCurrency === "string" && body.fiatCurrency.trim()
      ? body.fiatCurrency.trim()
      : undefined;

  if (
    body.amount !== undefined &&
    (typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0)
  ) {
    return NextResponse.json({ error: "Invalid amount." }, { status: 400 });
  }
  const amount = typeof body.amount === "number" ? body.amount : undefined;

  const headerKey = request.headers.get("idempotency-key")?.trim() ?? "";
  if (body.idempotencyKey !== undefined && typeof body.idempotencyKey !== "string") {
    return NextResponse.json({ error: "Invalid idempotencyKey." }, { status: 400 });
  }
  const bodyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  if (headerKey && bodyKey && headerKey !== bodyKey) {
    return NextResponse.json(
      { error: "Conflicting Idempotency-Key header and idempotencyKey body values." },
      { status: 400 },
    );
  }
  const idempotencyKey = headerKey || bodyKey;
  if (!idempotencyKey) {
    return NextResponse.json(
      { error: "Idempotency-Key header or idempotencyKey field is required." },
      { status: 400 },
    );
  }

  try {
    const result = await createPaymentIntentForDeposit({
      depositRequestId,
      actorId: session.userId,
      actorRole: session.role,
      actorEmail: session.email,
      method,
      feePolicy,
      fiatCurrency,
      amount,
      idempotencyKey,
    });
    return NextResponse.json(result, { status: result.idempotentReplay ? 200 : 201 });
  } catch (error) {
    const { status, message } = getPaymentOrchestratorErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
