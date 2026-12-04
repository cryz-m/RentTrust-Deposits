import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { deactivateHostProperty, getPropertyErrorStatus, updateHostProperty, type UpdatePropertyInput } from "@/server/properties/service";

function authorize(request: Request) {
  const s = getSessionFromRequest(request);
  if (!s) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  if (s.role !== "HOST" && s.role !== "ADMIN_MEDIATOR") return { error: NextResponse.json({ error: "Host or mediator role required." }, { status: 403 }) };
  return { session: s };
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Property ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as UpdatePropertyInput | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  try {
    return NextResponse.json({ property: await updateHostProperty(auth.session.userId, id, body) });
  } catch (error) {
    const { status, message } = getPropertyErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Property ID is required." }, { status: 400 });
  try {
    return NextResponse.json({ property: await deactivateHostProperty(auth.session.userId, id) });
  } catch (error) {
    const { status, message } = getPropertyErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
