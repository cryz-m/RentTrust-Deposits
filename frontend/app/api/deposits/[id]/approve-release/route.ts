import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { approveAndReleaseDeposit } from "@/server/deposits/release";
import type { PaymentMethod } from "@/server/payments/rail-provider";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.startsWith("replace-with-")) return false;
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return request.headers.get("x-cron-secret")?.trim() === secret || bearer === secret;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const isCron = isAuthorizedCron(request);
  const session = isCron ? null : getSessionFromRequest(request);
  if (!isCron && !session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { reason?: string; paymentMethod?: PaymentMethod };
  try {
    const result = await approveAndReleaseDeposit({
      depositRequestId: id,
      actorId: session?.userId,
      actorRole: session?.role,
      reason: body.reason,
      isAutoRelease: isCron,
      paymentMethod: body.paymentMethod,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
