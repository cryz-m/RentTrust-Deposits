import { DashboardShell } from "@/components/dashboard-shell";
import { MediationPanel } from "@/components/mediation-panel";

export default function AdminDisputesPage() {
  return (
    <DashboardShell title="Panel de revisión interna" subtitle="Revisa evidencia comparativa y emite propuestas justificadas sujetas a consentimiento bilateral.">
      <MediationPanel />
    </DashboardShell>
  );
}
