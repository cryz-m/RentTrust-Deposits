import { DashboardShell } from "@/components/dashboard-shell";
import { MediationPanel } from "@/components/mediation-panel";

export default function AdminDisputesPage() {
  return (
    <DashboardShell title="Panel interno de mediación" subtitle="Revisa evidencia comparativa y ejecuta la división on-chain para disputas abiertas.">
      <MediationPanel />
    </DashboardShell>
  );
}
