import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import { createHostProperty, getPropertyErrorStatus, listHostProperties, type CreatePropertyInput } from "@/server/properties/service";

function authorize(request: Request) {
  const s = getSessionFromRequest(request);
  if (!s) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  if (s.role !== "HOST" && s.role !== "ADMIN_MEDIATOR") return { error: NextResponse.json({ error: "Host or mediator role required." }, { status: 403 }) };
  return { session: s };
}

export async function GET(request: Request) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ properties: await listHostProperties(auth.session.userId) });
  } catch (error) {
    const { status, message } = getPropertyErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request: Request) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as CreatePropertyInput | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  try {
    return NextResponse.json({ property: await createHostProperty(auth.session.userId, body) }, { status: 201 });
  } catch (error) {
    const { status, message } = getPropertyErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
