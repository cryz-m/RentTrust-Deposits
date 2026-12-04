import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { approveStayRequest, getStayRequestErrorStatus } from "@/server/stay-requests/service";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await context.params;
  const body = ((await request.json().catch(() => null)) ?? {}) as { amount?: unknown };
  try {
    return NextResponse.json({ request: await approveStayRequest(session.userId, id, { amount: body.amount }) });
  } catch (error) {
    const { status, message } = getStayRequestErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
