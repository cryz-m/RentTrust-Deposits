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

export interface GuestInfoInput { guestName: string; guestEmail: string; guestPhone: string; documentId?: string; documentType?: GuestDocumentType }

export type GuestDocumentType = "NATIONAL_ID" | "PASSPORT" | "RESIDENCY_CARD" | "OTHER";
const GUEST_DOCUMENT_TYPES: readonly GuestDocumentType[] = ["NATIONAL_ID", "PASSPORT", "RESIDENCY_CARD", "OTHER"];

export function formatPublicAmount(amount: number, currency: string): string {
  const code = currency === "USDC" ? "USD" : currency;
  const formatted = new Intl.NumberFormat(code === "CRC" ? "es-CR" : "en-US", {
    style: "currency", currency: code === "CRC" ? "CRC" : "USD", maximumFractionDigits: code === "CRC" ? 0 : 2,
  }).format(amount);
  return code === "CRC" ? formatted : `${formatted} USD`;
}

/** Window event fired when a deposit is created outside the host dashboard list (e.g. approving a stay request). */
export const DEPOSITS_CHANGED_EVENT = "renttrust:deposits-changed";

export const formatAutoReturnWindow = (hours: number): string => `Devolución automática en ${hours}h post check-out`;

/**
 * Builds non-sensitive checkout notes. KYC documents are stored in the encrypted
 * Customer/KycVerification tables and must never be serialized into this field.
 */
export function buildGuestInfoNotes(input: { guestPhone: string; documentId?: string }): string {
  return JSON.stringify({ guestPhone: input.guestPhone.trim() });
}

export function validateGuestInfoPayload(raw: unknown): { ok: true; data: GuestInfoInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid request payload." };
  const b = raw as Record<string, unknown>;
  const guestName = typeof b.guestName === "string" ? b.guestName.trim() : "";
  const guestEmail = typeof b.guestEmail === "string" ? b.guestEmail.trim().toLowerCase() : "";
  const guestPhone = typeof b.guestPhone === "string" ? b.guestPhone.trim() : "";
  const documentId = typeof b.documentId === "string" ? b.documentId.trim() : "";
  const rawDocumentType = typeof b.documentType === "string" ? b.documentType.trim().toUpperCase() : "";
  const documentType = GUEST_DOCUMENT_TYPES.includes(rawDocumentType as GuestDocumentType)
    ? (rawDocumentType as GuestDocumentType)
    : undefined;
  if (!guestName) return { ok: false, error: "Full name is required." };
  if (!guestEmail || !guestEmail.includes("@") || !guestEmail.includes(".")) return { ok: false, error: "Valid email is required." };
  if (guestPhone.length < 6) return { ok: false, error: "Valid WhatsApp phone number is required." };
  if (rawDocumentType && !documentType) return { ok: false, error: "Invalid document type." };
  if (b.acceptedTerms !== true) return { ok: false, error: "You must accept the refundable deposit rules." };
  return { ok: true, data: { guestName, guestEmail, guestPhone, ...(documentId ? { documentId } : {}), ...(documentType ? { documentType } : {}) } };
}
