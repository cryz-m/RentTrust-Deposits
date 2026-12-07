import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/server/auth/session";
import {
  getHostPropertyOnboarding,
  getPropertyOnboardingErrorStatus,
  updateHostPropertyOnboarding,
  type UpdateHostPropertyOnboardingInput,
} from "@/server/properties/onboarding";

function authorize(request: Request) {
  const s = getSessionFromRequest(request);
  if (!s) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  if (s.role !== "HOST" && s.role !== "ADMIN_MEDIATOR") {
    return { error: NextResponse.json({ error: "Host or mediator role required." }, { status: 403 }) };
  }
  return { session: s };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Property ID is required." }, { status: 400 });
  try {
    return NextResponse.json({ onboarding: await getHostPropertyOnboarding(auth.session.userId, id) });
  } catch (error) {
    const { status, message } = getPropertyOnboardingErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = authorize(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!id.trim()) return NextResponse.json({ error: "Property ID is required." }, { status: 400 });
  const body = (await request.json().catch(() => null)) as UpdateHostPropertyOnboardingInput | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  try {
    return NextResponse.json({ onboarding: await updateHostPropertyOnboarding(auth.session.userId, id, body) });
  } catch (error) {
    const { status, message } = getPropertyOnboardingErrorStatus(error);
    return NextResponse.json({ error: message }, { status });
  }
}
