import type { DepositStatus } from "./deposit-state-machine";

export type DashboardTabId = "pending" | "active" | "checkout" | "dispute" | "completed";
export type BadgeTone = "emerald" | "amber" | "rose" | "slate";

export const DASHBOARD_TABS: ReadonlyArray<{
  id: DashboardTabId;
  label: string;
  statuses: readonly DepositStatus[];
}> = [
  { id: "pending", label: "Pendientes", statuses: ["DRAFT", "PENDING_FUND"] },
  { id: "active", label: "Activas", statuses: ["FUNDED", "CHECKED_IN"] },
  { id: "checkout", label: "Por revisar", statuses: ["CHECKOUT_REVIEW"] },
  { id: "dispute", label: "En disputa", statuses: ["CLAIM_PROPOSED", "DISPUTE_OPEN"] },
  { id: "completed", label: "Completadas", statuses: ["RELEASED", "RESOLVED_SPLIT", "CANCELLED"] },
];

const STATUS_META: Record<DepositStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: "Borrador", tone: "slate" },
  PENDING_FUND: { label: "Esperando pago", tone: "amber" },
  FUNDED: { label: "Fondeado", tone: "emerald" },
  CHECKED_IN: { label: "En estadía", tone: "emerald" },
  CHECKOUT_REVIEW: { label: "Por revisar", tone: "amber" },
  CLAIM_PROPOSED: { label: "Reclamo enviado", tone: "amber" },
  DISPUTE_OPEN: { label: "En disputa", tone: "rose" },
  RELEASED: { label: "Devuelto", tone: "emerald" },
  RESOLVED_SPLIT: { label: "Resuelto", tone: "slate" },
  CANCELLED: { label: "Cancelado", tone: "slate" },
};

export function matchesDashboardTab(status: string, tab: DashboardTabId): boolean {
  const entry = DASHBOARD_TABS.find((item) => item.id === tab);
  return entry ? entry.statuses.includes(status as DepositStatus) : false;
}

export function getDepositStatusMeta(status: string): { label: string; tone: BadgeTone } {
  return STATUS_META[status as DepositStatus] ?? { label: status, tone: "slate" };
}

export function formatCountdown(
  deadlineIso: string | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!deadlineIso) return null;
  const targetMs = Date.parse(deadlineIso);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return "Vencido · listo para liberar";

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `Auto-devolución en ${days}d ${hours}h`;
  if (hours > 0) return `Auto-devolución en ${hours}h ${minutes}m`;
  return `Auto-devolución en ${Math.max(1, minutes)}m`;
}
