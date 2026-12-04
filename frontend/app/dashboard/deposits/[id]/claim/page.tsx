import { ClaimForm } from "@/components/claim-form";
import { DashboardShell } from "@/components/dashboard-shell";

export default async function DepositClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <DashboardShell
      title="Reportar daño o consumo extra"
      subtitle="Indica el monto parcial a retener y adjunta evidencia obligatoria."
    >
      <ClaimForm depositId={id} />
    </DashboardShell>
  );
}
