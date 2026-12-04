import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { extendDepositDates } from "@/server/deposits/lifecycle";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { newCheckoutAt?: string; reason?: string };
  if (!body.newCheckoutAt) return NextResponse.json({ error: "newCheckoutAt is required." }, { status: 400 });

  try {
    const result = await extendDepositDates({
      depositRequestId: id, actorId: session.userId, actorRole: session.role,
      newCheckoutAt: new Date(body.newCheckoutAt), reason: body.reason,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
