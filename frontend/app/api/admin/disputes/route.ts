import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { listDisputesForMediator } from "@/server/deposits/mediation";

export async function GET(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  try {
    const disputes = await listDisputesForMediator(session.userId);
    await prisma.auditEvent.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        eventType: "ADMIN_CASES_VIEWED",
        metadata: { resultCount: disputes.length, scope: "assigned_cases" },
      },
    });
    return NextResponse.json({ disputes });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
