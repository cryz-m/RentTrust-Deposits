import { DashboardShell } from "@/components/dashboard-shell";
import { PropertiesManager } from "@/components/properties-manager";

export default function PropertiesPage() {
  return (
    <DashboardShell
      title="Propiedades"
      subtitle="Configura tus alojamientos, montos sugeridos de depósito y reglas de revisión."
    >
      <PropertiesManager />
    </DashboardShell>
  );
}
