import { DashboardShell } from "@/components/dashboard-shell";
import { HostDashboard } from "@/components/host-dashboard";

export default function DashboardPage() {
  return (
    <DashboardShell
      title="Estadías y depósitos"
      subtitle="Revisa tus reservas activas, confirma check-outs en un clic y gestiona devoluciones."
    >
      <HostDashboard />
    </DashboardShell>
  );
}
