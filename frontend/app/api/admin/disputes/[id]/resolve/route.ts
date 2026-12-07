import { NextResponse } from "next/server";
import { requireAdminMfa } from "@/server/auth/admin-guard";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { resolveDisputeSplit } from "@/server/deposits/mediation";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminMfa(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { hostAmount?: unknown; guestAmount?: unknown; justification?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });

  try {
    const result = await resolveDisputeSplit({
      depositRequestId: id, mediatorId: guard.session.userId, mediatorRole: guard.session.role,
      hostAmount: Number(body.hostAmount), guestAmount: Number(body.guestAmount),
      justification: typeof body.justification === "string" ? body.justification : "",
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
