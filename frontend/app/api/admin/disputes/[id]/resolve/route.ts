import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { resolveDisputeSplit } from "@/server/deposits/mediation";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { hostAmount?: unknown; guestAmount?: unknown; justification?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });

  try {
    const result = await resolveDisputeSplit({
      depositRequestId: id, mediatorId: session.userId, mediatorRole: session.role,
      hostAmount: Number(body.hostAmount), guestAmount: Number(body.guestAmount),
      justification: typeof body.justification === "string" ? body.justification : "",
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
