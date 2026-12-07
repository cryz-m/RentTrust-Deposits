import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { reconcileEscrows } from "@/server/deposits/escrow-reconciliation";
import { logStructured } from "@/server/observability/logger";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) {
    const bearer = request.headers
      .get("authorization")
      ?.replace(/^Bearer\s+/i, "")
      .trim();
    if (request.headers.get("x-cron-secret")?.trim() === secret || bearer === secret) return true;
  }
  return getSessionFromRequest(request)?.role === "ADMIN_MEDIATOR";
}

async function handleReconciliation(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const rawLimit = Number(new URL(request.url).searchParams.get("limit"));
  try {
    const report = await reconcileEscrows({
      limit: Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined,
    });
    logStructured(
      report.ok ? "info" : "error",
      report.ok ? "escrow_reconciliation.clean" : "escrow_reconciliation.findings",
      {
        checked: report.checked,
        simulated: report.simulated,
        findings: report.findings,
      },
    );
    // Findings mean DB and chain disagree: answer 500 so cron monitoring alerts.
    return NextResponse.json(report, { status: report.ok ? 200 : 500 });
  } catch (error) {
    logStructured("error", "escrow_reconciliation.failed", { error });
    return NextResponse.json({ error: "Escrow reconciliation failed." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handleReconciliation(request);
}

export async function POST(request: Request) {
  return handleReconciliation(request);
}
