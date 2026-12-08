import { NextResponse } from "next/server";
import type { ClaimCategory } from "@/lib/legal-cr";
import { getSessionFromRequest } from "@/server/auth/session";
import { proposePartialClaim } from "@/server/deposits/claim";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { category?: unknown; claimedAmount?: unknown; reason?: string; evidenceFileIds?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });

  try {
    const result = await proposePartialClaim({
      depositRequestId: id, actorId: session.userId, actorRole: session.role,
      category: body.category === undefined ? undefined : (body.category as ClaimCategory),
      claimedAmount: Number(body.claimedAmount),
      reason: typeof body.reason === "string" ? body.reason : "",
      evidenceFileIds: Array.isArray(body.evidenceFileIds) ? body.evidenceFileIds.filter((v): v is string => typeof v === "string") : [],
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
