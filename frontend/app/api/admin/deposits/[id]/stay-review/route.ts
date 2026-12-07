import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { reviewLongStayDeposit, type LongStayReviewDecision } from "@/server/deposits/stay-review";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") {
    return NextResponse.json({ error: "Mediator role required." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { decision?: LongStayReviewDecision; note?: string } | null;
  if (!body || (body.decision !== "APPROVE" && body.decision !== "REJECT")) {
    return NextResponse.json({ error: "decision must be APPROVE or REJECT." }, { status: 400 });
  }

  try {
    const result = await reviewLongStayDeposit({
      depositRequestId: id,
      reviewerId: session.userId,
      reviewerRole: session.role,
      decision: body.decision,
      note: body.note ?? null,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
