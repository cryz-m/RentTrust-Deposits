import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { fundDepositEscrow, getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { paymentIntentId?: unknown } | null;
  if (body?.paymentIntentId !== undefined && typeof body.paymentIntentId !== "string") {
    return NextResponse.json({ error: "Invalid paymentIntentId." }, { status: 400 });
  }
  const paymentIntentId =
    typeof body?.paymentIntentId === "string" && body.paymentIntentId.trim()
      ? body.paymentIntentId.trim()
      : undefined;

  try {
    const result = await fundDepositEscrow({
      depositRequestId: id,
      actorId: session.userId,
      actorRole: session.role,
      paymentIntentId,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
