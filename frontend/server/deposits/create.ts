import { randomBytes } from "node:crypto";
import {
  assertSupportedEscrowCurrency,
  UnsupportedEscrowCurrencyError,
} from "../../lib/escrow-currency.ts";
import {
  evaluatePropertyOnboarding,
  formatOnboardingBlockers,
  type OnboardingPropertySnapshot,
} from "../../lib/property-onboarding.ts";
import { getPublicSlugExpiresAt } from "./public-link.ts";
import { classifyStayLength } from "./stay-policy.ts";

export interface CreateDepositInput {
  propertyId?: unknown; guestEmail?: unknown; guestName?: unknown; reservationCode?: unknown;
  amount?: unknown; checkInAt?: unknown; checkoutAt?: unknown; notes?: unknown;
}
export interface DepositPropertyRow extends OnboardingPropertySnapshot {
  id: string; hostId: string; name: string; currency: string; reviewWindowHours: number; isActive: boolean;
}
export interface DepositRequestRow {
  id: string; publicSlug: string; publicSlugExpiresAt?: Date | string | null; propertyId: string; hostId: string; guestEmail: string;
  guestName: string | null; reservationCode: string | null; amount: unknown; currency: string; status: string;
  checkInAt: Date | string; checkoutAt: Date | string; reviewDeadlineAt: Date | string | null;
  stayLengthDays?: number; stayReviewStatus?: string; createdAt?: Date | string; [key: string]: unknown;
}
export interface DepositCreateDeps {
  now?: () => Date;
  db?: {
    property: {
      findUnique(args: { where: { id: string }; include?: { documents: true } }): Promise<DepositPropertyRow | null>;
    };
    depositRequest: {
      create(args: { data: Record<string, unknown> }): Promise<DepositRequestRow>;
      findMany(args: {
        where: Record<string, unknown>; orderBy: { createdAt: "desc" };
        include: { property: true; escrowRecord: true; evidenceFiles: true | { where: { verificationFailedAt: null } }; claimsDisputes: true };
      }): Promise<DepositRequestRow[]>;
    };
    auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
}

export class DepositCreateError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.name = "DepositCreateError"; this.status = status; }
}
export function getDepositCreateErrorStatus(error: unknown): { status: number; message: string } {
  if (error instanceof DepositCreateError) return { status: error.status, message: error.message };
  if (error instanceof UnsupportedEscrowCurrencyError) return { status: error.status, message: error.message };
  return { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}
export function generatePublicSlug(propertyName: string): string {
  const prefix = propertyName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return `${prefix || "dep"}-${randomBytes(16).toString("hex")}`;
}
async function getDb(deps?: DepositCreateDeps) {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<DepositCreateDeps["db"]>);
}
function parseDate(value: unknown, label: string): Date {
  const d = value instanceof Date ? value : new Date(String(value ?? ""));
  if (Number.isNaN(d.getTime())) throw new DepositCreateError(`Invalid ${label} date.`, 400);
  return d;
}
const cleanOptional = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function createDepositLink(hostId: string, input: CreateDepositInput, deps?: DepositCreateDeps) {
  const propertyId = typeof input.propertyId === "string" ? input.propertyId.trim() : "";
  if (!propertyId) throw new DepositCreateError("Property is required.", 400);
  const guestEmail = typeof input.guestEmail === "string" ? input.guestEmail.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) throw new DepositCreateError("Valid guest email is required.", 400);
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new DepositCreateError("Deposit amount must be greater than 0.", 400);
  const checkInAt = parseDate(input.checkInAt, "check-in");
  const checkoutAt = parseDate(input.checkoutAt, "check-out");
  if (checkInAt.getTime() >= checkoutAt.getTime()) throw new DepositCreateError("Check-out must be after check-in.", 400);
  const stay = classifyStayLength(checkInAt, checkoutAt);
  if (stay.blocked) throw new DepositCreateError(stay.message ?? "Stay length is not allowed.", 422);

  const db = await getDb(deps);
  const property = await db.property.findUnique({ where: { id: propertyId }, include: { documents: true } });
  if (!property) throw new DepositCreateError("Property not found.", 404);
  if (property.hostId !== hostId) throw new DepositCreateError("Forbidden.", 403);
  if (!property.isActive) throw new DepositCreateError("Property is inactive.", 400);

  const onboarding = evaluatePropertyOnboarding(property);
  if (!onboarding.ready) {
    throw new DepositCreateError(
      `Host onboarding is incomplete. ${formatOnboardingBlockers(onboarding)}`,
      422,
    );
  }

  let currency: string;
  try {
    currency = assertSupportedEscrowCurrency(property.currency);
  } catch (error) {
    throw new DepositCreateError(
      error instanceof Error ? error.message : "Unsupported deposit currency.",
      422,
    );
  }

  const reviewDeadlineAt = new Date(checkoutAt.getTime() + property.reviewWindowHours * 3600_000);
  const publicSlug = generatePublicSlug(property.name);
  const publicSlugExpiresAt = getPublicSlugExpiresAt(deps?.now ? deps.now() : new Date());
  const deposit = await db.depositRequest.create({
    data: {
      publicSlug, publicSlugExpiresAt, propertyId: property.id, hostId, guestEmail, guestName: cleanOptional(input.guestName),
      reservationCode: cleanOptional(input.reservationCode), amount, currency,
      status: "PENDING_FUND", checkInAt, checkoutAt, reviewDeadlineAt, notes: cleanOptional(input.notes),
      stayLengthDays: stay.days,
      stayReviewStatus: stay.reviewRequired ? "PENDING_REVIEW" : "NOT_REQUIRED",
    },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: deposit.id, actorId: hostId, actorRole: "HOST", eventType: "DEPOSIT_LINK_CREATED",
      toStatus: "PENDING_FUND",
      metadata: {
        publicSlug, publicSlugExpiresAt, propertyId: property.id, amount,
        stayLengthDays: stay.days,
        stayClassification: stay.classification,
        stayReviewStatus: stay.reviewRequired ? "PENDING_REVIEW" : "NOT_REQUIRED",
      },
    },
  });
  return deposit;
}

export async function listHostDeposits(hostId: string, statusFilter?: string | null, deps?: DepositCreateDeps) {
  const db = await getDb(deps);
  const where: Record<string, unknown> = { hostId };
  if (statusFilter?.trim()) where.status = statusFilter.trim();
  return db.depositRequest.findMany({
    where, orderBy: { createdAt: "desc" },
    include: { property: true, escrowRecord: true, evidenceFiles: { where: { verificationFailedAt: null } }, claimsDisputes: true },
  });
}
