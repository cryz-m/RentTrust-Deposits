import { handleReconciliationCsvExport } from "@/server/admin/reconciliation-export";

export async function GET(request: Request) {
  return handleReconciliationCsvExport(request);
}
