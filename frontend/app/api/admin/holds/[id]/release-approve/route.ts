import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { approveHoldRelease } from "@/server/compliance/holds";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Hold ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { reason?: unknown };
  try {
    const hold = await approveHoldRelease({
      holdId: id,
      actorId: session.userId,
      actorRole: session.role,
      reason: typeof body.reason === "string" ? body.reason : null,
    });
    return NextResponse.json({ hold });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
