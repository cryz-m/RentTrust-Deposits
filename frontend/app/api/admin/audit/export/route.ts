import { NextResponse } from "next/server";
import { logStructured } from "@/server/observability/logger";
import { requireAdminMfa } from "@/server/auth/admin-guard";
import { exportAuditTrail } from "@/server/compliance/audit-chain";

function parseDate(value: string | null): Date | null | "invalid" {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "invalid" : date;
}

export async function GET(request: Request) {
  const guard = await requireAdminMfa(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const url = new URL(request.url);
  const from = parseDate(url.searchParams.get("from"));
  const to = parseDate(url.searchParams.get("to"));
  if (from === "invalid" || to === "invalid") {
    return NextResponse.json({ error: "from/to must be ISO-8601 dates." }, { status: 400 });
  }
  if (from && to && from.getTime() > to.getTime()) {
    return NextResponse.json({ error: "from must be before to." }, { status: 400 });
  }

  try {
    const exported = await exportAuditTrail({
      actorId: guard.session.userId,
      actorRole: guard.session.role,
      depositRequestId: url.searchParams.get("depositRequestId"),
      from,
      to,
    });
    const filename = `audit-export-${exported.generatedAt.replace(/[:.]/g, "-")}.json`;
    return new NextResponse(JSON.stringify(exported, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    logStructured("error", "audit_chain.export_failed", { error });
    return NextResponse.json({ error: "Audit export failed." }, { status: 500 });
  }
}
