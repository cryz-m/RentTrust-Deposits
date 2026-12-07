import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { applyKycRetention, getKycErrorStatus } from "@/server/kyc/service";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) {
    const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (request.headers.get("x-cron-secret")?.trim() === secret || bearer === secret) return true;
  }
  return getSessionFromRequest(request)?.role === "ADMIN_MEDIATOR";
}

async function handleRetention(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 1000) : undefined;
  try {
    const summary = await applyKycRetention({ limit });
    return NextResponse.json(summary);
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(request: Request) {
  return handleRetention(request);
}

export async function POST(request: Request) {
  return handleRetention(request);
}
