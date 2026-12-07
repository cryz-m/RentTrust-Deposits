import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { backfillKycFromDepositNotes } from "@/server/kyc/backfill";
import { getKycErrorStatus } from "@/server/kyc/service";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Mediator role required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { limit?: unknown } | null;
  try {
    const limit = typeof body?.limit === "number" ? body.limit : undefined;
    const summary = await backfillKycFromDepositNotes({ limit });
    return NextResponse.json({ summary });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
