import { NextResponse } from "next/server";
import { requireAdminMfa } from "@/server/auth/admin-guard";
import { assignDepositMediator } from "@/server/deposits/assignment";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminMfa(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { mediatorId?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  if (typeof body.mediatorId !== "string" || !body.mediatorId.trim()) {
    return NextResponse.json({ error: "Mediator ID is required." }, { status: 400 });
  }

  try {
    const assignment = await assignDepositMediator({
      depositRequestId: id,
      mediatorId: body.mediatorId,
      actorId: guard.session.userId,
      actorRole: guard.session.role,
    });
    return NextResponse.json({ assignment });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
