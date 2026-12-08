import { NextResponse } from "next/server";
import { safeEqualSecret } from "@/server/auth/secret-compare";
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
    if (
      safeEqualSecret(request.headers.get("x-cron-secret")?.trim(), secret) ||
      safeEqualSecret(bearer, secret)
    ) {
      return true;
    }
  }
  return getSessionFromRequest(request)?.role === "ADMIN_MEDIATOR";
}

async function handleReconciliation(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit"));
  const cursor = url.searchParams.get("cursor")?.trim() || undefined;
  try {
    const report = await reconcileEscrows({
      limit: Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined,
      cursor,
    });
    logStructured(
      report.ok ? "info" : "error",
      report.ok ? "escrow_reconciliation.clean" : "escrow_reconciliation.findings",
      {
        checked: report.checked,
        simulated: report.simulated,
        examined: report.examined,
        complete: report.complete,
        truncated: report.truncated,
        nextCursor: report.nextCursor,
        timeBudgetExceeded: report.timeBudgetExceeded,
        rowBudgetExceeded: report.rowBudgetExceeded,
        findings: report.findings,
      },
    );
    // Findings or an incomplete scan mean DB and chain may disagree: answer 500 so cron monitoring alerts.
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
