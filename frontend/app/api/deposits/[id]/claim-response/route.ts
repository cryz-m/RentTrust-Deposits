import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { respondToPartialClaim, type ClaimResponseAction } from "@/server/deposits/claim-response";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { action?: string; note?: string; evidenceFileIds?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });

  try {
    const result = await respondToPartialClaim({
      depositRequestId: id, actorId: session.userId, actorEmail: session.email, actorRole: session.role,
      action: body.action as ClaimResponseAction,
      note: typeof body.note === "string" ? body.note : undefined,
      evidenceFileIds: Array.isArray(body.evidenceFileIds) ? body.evidenceFileIds.filter((v): v is string => typeof v === "string") : [],
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
