import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  createDepositPaymentIntent,
  getPaymentIntentErrorStatus,
  type PaymentIntentInput,
} from "@/server/payments/intent";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as PaymentIntentInput | null;
  try {
    const result = await createDepositPaymentIntent(session, body);
    return NextResponse.json(result);
  } catch (error) {
    const { status, message, code } = getPaymentIntentErrorStatus(error);
    return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status });
  }
}
