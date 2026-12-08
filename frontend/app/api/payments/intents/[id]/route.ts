import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  getPaymentIntentStatus,
  getPaymentOrchestratorErrorStatus,
} from "@/server/payments/orchestrator";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id.trim()) {
    return NextResponse.json({ error: "PaymentIntent ID is required." }, { status: 400 });
  }

  try {
    const result = await getPaymentIntentStatus({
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
