import { NextResponse } from "next/server";
import { getHealthStatus } from "@/server/health";

export const dynamic = "force-dynamic";

export function GET() {
  const health = getHealthStatus();
  return NextResponse.json(health, { status: health.status === "ok" ? 200 : 503 });
}
