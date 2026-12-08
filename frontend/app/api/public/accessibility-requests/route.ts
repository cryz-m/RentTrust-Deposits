import { NextResponse } from "next/server";
import {
  createAccessibilityRequest,
  getAccessibilityRequestErrorStatus,
} from "@/server/accessibility/service";

/** Public endpoint: anyone (guest or visitor) can ask for a reasonable accommodation. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  try {
    const created = await createAccessibilityRequest(body);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    const { status, message } = getAccessibilityRequestErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
