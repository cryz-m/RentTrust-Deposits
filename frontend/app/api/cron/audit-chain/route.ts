import { NextResponse } from "next/server";
import { logStructured } from "@/server/observability/logger";
import { getSessionFromRequest } from "@/server/auth/session";
import { safeEqualSecret } from "@/server/auth/secret-compare";
import { sealAuditChain, verifyAuditChain } from "@/server/compliance/audit-chain";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && !secret.startsWith("replace-with-")) {
    const bearer = request.headers
      .get("authorization")
      ?.replace(/^Bearer\s+/i, "")
      .trim();
    if (safeEqualSecret(request.headers.get("x-cron-secret")?.trim(), secret) || safeEqualSecret(bearer, secret)) return true;
  }
  return getSessionFromRequest(request)?.role === "ADMIN_MEDIATOR";
}

async function handleAuditChain(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;
  try {
    const seal = await sealAuditChain({ limit });
    const verification = await verifyAuditChain();
    // A broken chain is an incident: answer 500 so cron monitoring alerts.
    return NextResponse.json({ seal, verification }, { status: verification.ok ? 200 : 500 });
  } catch (error) {
    logStructured("error", "audit_chain.job_failed", { error });
    return NextResponse.json({ error: "Audit chain job failed." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handleAuditChain(request);
}

export async function POST(request: Request) {
  return handleAuditChain(request);
}
