import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { checkSponsorXlmBalance } from "@/server/stellar/sponsor";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.startsWith("replace-with-")) return false;
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return request.headers.get("x-cron-secret")?.trim() === secret || bearer === secret;
}

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    const session = getSessionFromRequest(request);
    if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    if (session.role !== "ADMIN_MEDIATOR") return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  try {
    return NextResponse.json(await checkSponsorXlmBalance());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to inspect sponsor balance." }, { status: 502 });
  }
}
