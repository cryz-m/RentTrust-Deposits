import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { signUserTransactionXdr } from "@/server/wallet/embedded-wallet";

export async function POST(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const xdr = typeof body.xdr === "string" ? body.xdr.trim() : "";
  if (!xdr) return NextResponse.json({ error: "Transaction XDR is required." }, { status: 400 });

  try {
    const result = await signUserTransactionXdr(session.userId, xdr);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sign transaction XDR.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
