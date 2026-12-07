import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { listActiveHolds, placeHold, type DepositHoldType } from "@/server/compliance/holds";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";

function requireAdmin(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  }
  if (session.role !== "ADMIN_MEDIATOR") {
    return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  }
  return { session };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(request);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  try {
    const holds = await listActiveHolds(id);
    return NextResponse.json({ holds });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(request);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Deposit ID is required." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as {
    type?: unknown;
    reason?: unknown;
    metadata?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const metadata =
    body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
      ? (body.metadata as Record<string, unknown>)
      : null;

  try {
    const hold = await placeHold({
      depositRequestId: id,
      type: body.type as DepositHoldType,
      reason: typeof body.reason === "string" ? body.reason : "",
      actorId: auth.session.userId,
      actorRole: auth.session.role,
      metadata,
    });
    return NextResponse.json({ hold }, { status: 201 });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
