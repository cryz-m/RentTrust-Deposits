import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { runAutoReleaseCron } from "@/server/cron/auto-release";
import { sendCheckoutReviewReminders } from "@/server/cron/checkout-reminders";
import { escalateExpiredClaims } from "@/server/deposits/claim-response";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) {
    const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (request.headers.get("x-cron-secret")?.trim() === secret || bearer === secret) return true;
  }
  return getSessionFromRequest(request)?.role === "ADMIN_MEDIATOR";
}

async function handleCron(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : undefined;
  const summary = await runAutoReleaseCron({ limit });
  // Same 15-minute schedule: escalate unanswered claims (48h) and send checkout review reminders.
  const claims = await escalateExpiredClaims({ limit });
  const reminders = await sendCheckoutReviewReminders({ limit });
  return NextResponse.json({ ...summary, escalatedClaimIds: claims.escalatedIds, escalationErrors: claims.errors, remindedIds: reminders.remindedIds });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
