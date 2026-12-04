import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { getEscrowErrorStatus } from "@/server/deposits/escrow";
import { listDisputesForMediator } from "@/server/deposits/mediation";

export async function GET(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  try {
    const disputes = await listDisputesForMediator();
    return NextResponse.json({ disputes });
  } catch (error) {
    const { status, message } = getEscrowErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
