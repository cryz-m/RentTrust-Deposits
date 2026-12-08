import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { submitResolutionAppeal } from "@/server/deposits/mediation";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await submitResolutionAppeal({
      depositRequestId: id,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      reason: typeof body.reason === "string" ? body.reason : "",
    });
    return NextResponse.json(result);
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
