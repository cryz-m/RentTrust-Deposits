import { NextResponse } from "next/server";
import { isAdminAssignedToCase } from "@/server/auth/case-access";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { FEE_ABSORPTION_POLICIES, getPaymentRailProvider, PAYMENT_METHODS, PaymentRailConfigurationError, type FeeAbsorptionPolicy, type PaymentMethod } from "@/server/payments/rail-provider";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { depositRequestId?: unknown; method?: unknown; feePolicy?: unknown } | null;
  const depositRequestId = typeof body?.depositRequestId === "string" ? body.depositRequestId.trim() : "";
  const method = PAYMENT_METHODS.includes(body?.method as PaymentMethod) ? (body?.method as PaymentMethod) : null;
  const feePolicy = body?.feePolicy === undefined ? "HOST_ABSORBS" : FEE_ABSORPTION_POLICIES.includes(body.feePolicy as FeeAbsorptionPolicy) ? (body.feePolicy as FeeAbsorptionPolicy) : null;
  if (!depositRequestId || !method || !feePolicy) return NextResponse.json({ error: "Valid depositRequestId, method, and feePolicy are required." }, { status: 400 });

  const deposit = await prisma.depositRequest.findUnique({ where: { id: depositRequestId }, include: { guest: { select: { stellarPublicKey: true } } } });
  if (!deposit) return NextResponse.json({ error: "Deposit request not found." }, { status: 404 });
  const isParticipant = session.role === "ADMIN_MEDIATOR"
    ? isAdminAssignedToCase(session.userId, deposit.assignedMediatorId)
    : deposit.hostId === session.userId || deposit.guestId === session.userId || deposit.guestEmail.toLowerCase() === session.email.toLowerCase();
  if (!isParticipant) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  let provider: ReturnType<typeof getPaymentRailProvider>;
  try {
    provider = getPaymentRailProvider();
  } catch (error) {
    if (error instanceof PaymentRailConfigurationError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    throw error;
  }
  const amountUsd = Number(deposit.amount);
  const feeEstimate = provider.estimateFees({ amountUsd, method, policy: feePolicy });
  const intent = await provider.createDepositIntent({ depositRequestId: deposit.id, amountUsd, method, policy: feePolicy, guestPublicKey: deposit.guest?.stellarPublicKey ?? session.stellarPublicKey ?? undefined });

  if (session.role === "ADMIN_MEDIATOR") {
    await prisma.auditEvent.create({
      data: {
        depositRequestId: deposit.id,
        actorId: session.userId,
        actorRole: session.role,
        eventType: "ADMIN_PAYMENT_INTENT_CREATED",
        metadata: { method, feePolicy, route: "payments_intent" },
      },
    });
  }

  return NextResponse.json({ intent, feeEstimate });
}
