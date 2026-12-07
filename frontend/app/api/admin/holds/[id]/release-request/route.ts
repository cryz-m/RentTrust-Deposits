import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { requestHoldRelease } from "@/server/compliance/holds";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Hold ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const hold = await requestHoldRelease({
      holdId: id,
      actorId: session.userId,
      actorRole: session.role,
      reason: typeof body.reason === "string" ? body.reason : "",
    });
    return NextResponse.json({ hold }, { status: 201 });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
