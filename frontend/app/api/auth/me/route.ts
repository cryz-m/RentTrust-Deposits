import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";

export async function GET(request: Request) {
  const session = getSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  return NextResponse.json({ user: session });
}
