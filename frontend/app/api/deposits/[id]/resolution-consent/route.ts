import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { recordPartyResolutionConsent } from "@/server/deposits/mediation";
import type { PaymentMethod } from "@/server/payments/rail-provider";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { paymentMethod?: unknown } | null;
  const paymentMethod: PaymentMethod | undefined =
    body && typeof body === "object" && (body.paymentMethod === "SINPE" || body.paymentMethod === "CARD")
      ? body.paymentMethod
      : undefined;

  try {
    const result = await recordPartyResolutionConsent({
      depositRequestId: id,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      ...(paymentMethod ? { paymentMethod } : {}),
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
