import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { recordArrivalCheckIn } from "@/server/deposits/arrival";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  try {
    const result = await recordArrivalCheckIn({
      depositRequestId: id,
      actorId: session.userId,
      actorRole: session.role,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
