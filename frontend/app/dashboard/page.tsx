import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { HostDashboard } from "@/components/host-dashboard";
import { StayRequestsPanel } from "@/components/stay-requests-panel";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/server/auth/session";

export default async function DashboardPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  let role: string | null = null;
  try {
    role = token ? (verifySessionToken(token)?.role ?? null) : null;
  } catch {
    role = null;
  }
  // Guests have no host dashboard: their home is the list of stay requests.
  if (role === "GUEST") redirect("/mis-solicitudes");

  return (
    <DashboardShell
      title="Estadías y depósitos"
      subtitle="Revisa tus reservas activas, confirma check-outs en un clic y gestiona devoluciones."
    >
      <div className="space-y-6">
        <StayRequestsPanel />
        <HostDashboard />
      </div>
    </DashboardShell>
  );
}
