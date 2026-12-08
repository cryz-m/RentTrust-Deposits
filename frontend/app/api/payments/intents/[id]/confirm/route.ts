import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  confirmPaymentIntent,
  getPaymentOrchestratorErrorStatus,
} from "@/server/payments/orchestrator";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id.trim()) {
    return NextResponse.json({ error: "PaymentIntent ID is required." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body && typeof body === "object" && "status" in body && body.status !== undefined) {
    return NextResponse.json(
      { error: "Client-supplied payment status is not accepted." },
      { status: 400 },
    );
  }

  try {
    const result = await confirmPaymentIntent({
      paymentIntentId: id.trim(),
      actorId: session.userId,
      actorRole: session.role,
      actorEmail: session.email,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getPaymentOrchestratorErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
