import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { createDepositLink, getDepositCreateErrorStatus, listHostDeposits, type CreateDepositInput } from "@/server/deposits/create";

function authorize(request: Request) {
  const s = getSessionFromRequest(request);
  if (!s) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  if (s.role !== "HOST" && s.role !== "ADMIN_MEDIATOR") return { error: NextResponse.json({ error: "Host or mediator role required." }, { status: 403 }) };
  return { session: s };
}

export async function GET(request: Request) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  try {
    const status = new URL(request.url).searchParams.get("status");
    return NextResponse.json({ deposits: await listHostDeposits(auth.session.userId, status) });
  } catch (error) {
    const { status: code, message } = getDepositCreateErrorStatus(error);
    return NextResponse.json({ error: message }, { status: code });
  }
}

export async function POST(request: Request) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as CreateDepositInput | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  try {
    const deposit = await createDepositLink(auth.session.userId, body);
    const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || new URL(request.url).origin;
    return NextResponse.json({ deposit, publicUrl: `${origin}/d/${deposit.publicSlug}` }, { status: 201 });
  } catch (error) {
    const { status, message } = getDepositCreateErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
