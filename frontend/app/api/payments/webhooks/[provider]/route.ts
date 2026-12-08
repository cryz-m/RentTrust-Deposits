import { NextResponse } from "next/server";
import {
  getPaymentOrchestratorErrorStatus,
  processPaymentWebhook,
} from "@/server/payments/orchestrator";

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  if (!provider.trim()) {
    return NextResponse.json({ error: "Webhook provider is required." }, { status: 400 });
  }

  const rawBody = await request.text();
  const signatureHeader =
    request.headers.get("x-webhook-signature") ??
    request.headers.get("stripe-signature") ??
    request.headers.get("x-signature");

  try {
    const result = await processPaymentWebhook({
      provider,
      rawBody,
      signatureHeader,
    });
    return NextResponse.json({
      ok: true,
      deduplicated: result.deduplicated,
      ignored: result.ignored,
      webhookEventId: result.webhookEvent.id,
      status: result.webhookEvent.status,
      paymentIntentStatus: result.paymentIntent?.status ?? null,
    });
  } catch (error) {
    const { status, message } = getPaymentOrchestratorErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
