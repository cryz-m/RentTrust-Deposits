import { DashboardShell } from "@/components/dashboard-shell";
import { DepositLinkGenerator } from "@/components/deposit-link-generator";

export default function NewDepositPage() {
  return (
    <DashboardShell
      title="Nuevo depósito"
      subtitle="Genera un link de referencia y código QR para solicitar el depósito en garantía."
    >
      <DepositLinkGenerator />
    </DashboardShell>
  );
}
