import { DashboardShell } from "@/components/dashboard-shell";
import { HostOnboardingManager } from "@/components/host-onboarding-manager";

export default function HostOnboardingPage() {
  return (
    <DashboardShell
      title="Requisitos de operación"
      subtitle="Completa los documentos obligatorios, la declaración jurada y la accesibilidad del alojamiento antes de generar depósitos."
    >
      <HostOnboardingManager />
    </DashboardShell>
  );
}
