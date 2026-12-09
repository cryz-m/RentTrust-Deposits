import { NextResponse } from "next/server";
import { requireAdminMfa } from "@/server/auth/admin-guard";
import { parseKycLegalHoldBody } from "@/server/kyc/legal-hold-request";
import { getKycErrorStatus, setKycLegalHold } from "@/server/kyc/service";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminMfa(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  const payload = parseKycLegalHoldBody(body);
  if (!payload) return NextResponse.json({ error: "legalHold must be a boolean." }, { status: 400 });

  try {
    const { id } = await context.params;
    const result = await setKycLegalHold({
      customerId: id,
      actorId: guard.session.userId,
      actorRole: guard.session.role,
      legalHold: payload.legalHold,
      reason: typeof payload.reason === "string" ? payload.reason : null,
    });
    return NextResponse.json({ kyc: result });
  } catch (error) {
    const { status, message } = getKycErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
