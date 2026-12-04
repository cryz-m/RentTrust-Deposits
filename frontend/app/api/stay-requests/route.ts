import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  createStayRequest, getStayRequestErrorStatus, listGuestStayRequests, listHostStayRequests, type CreateStayRequestInput,
} from "@/server/stay-requests/service";

/** GET ?scope=host lists requests received by the host; otherwise the caller's own requests as a guest. */
export async function GET(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const scope = new URL(request.url).searchParams.get("scope");
  try {
    const requests = scope === "host" ? await listHostStayRequests(session.userId) : await listGuestStayRequests(session.userId);
    return NextResponse.json({ requests });
  } catch (error) {
    const { status, message } = getStayRequestErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as CreateStayRequestInput | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  try {
    const stayRequest = await createStayRequest({ userId: session.userId, email: session.email }, body);
    return NextResponse.json({ request: stayRequest }, { status: 201 });
  } catch (error) {
    const { status, message } = getStayRequestErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
