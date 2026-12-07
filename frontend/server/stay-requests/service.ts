import { isPubliclyListed, toPublicProperty, type CatalogPropertyRecord, type PublicPropertyDto } from "../catalog/service.ts";

export type StayRequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED";

export interface StayRequestRecord {
  id: string; propertyId: string; hostId: string; guestId: string; guestEmail: string; guestName: string | null;
  guestPhone: string | null; message: string | null; checkInAt: Date | string; checkoutAt: Date | string;
  status: StayRequestStatus; depositRequestId: string | null; decidedAt: Date | string | null; createdAt?: Date | string;
}
type StayRequestWithRelations = StayRequestRecord & {
  property: CatalogPropertyRecord; depositRequest: { publicSlug: string; status: string } | null;
};

export interface StayRequestDto {
  id: string; status: StayRequestStatus; guestEmail: string; guestName: string | null; guestPhone: string | null;
  message: string | null; checkInAt: string; checkoutAt: string; createdAt: string | null;
  depositSlug: string | null; depositStatus: string | null; property: PublicPropertyDto;
}

export interface CreateStayRequestInput {
  propertyId?: unknown; checkInAt?: unknown; checkoutAt?: unknown; guestName?: unknown; guestPhone?: unknown; message?: unknown;
}

interface Notification { to: string; template: "STAY_REQUEST_RECEIVED" | "STAY_REQUEST_APPROVED" | "STAY_REQUEST_DECLINED"; data?: Record<string, string | number | undefined> }

export interface StayRequestDeps {
  now?: () => Date;
  db?: {
    property: { findUnique(args: { where: { id: string }; include: { host: { select: { email: true } } } }): Promise<(CatalogPropertyRecord & { host: { email: string } }) | null> };
    stayRequest: {
      create(args: { data: Record<string, unknown> }): Promise<StayRequestRecord>;
      findUnique(args: { where: { id: string }; include: { property: true; depositRequest: { select: { publicSlug: true; status: true } } } }): Promise<StayRequestWithRelations | null>;
      findMany(args: { where: { hostId?: string; guestId?: string }; orderBy: { createdAt: "desc" }; include: { property: true; depositRequest: { select: { publicSlug: true; status: true } } } }): Promise<StayRequestWithRelations[]>;
      updateMany(args: { where: { id: string; hostId: string; status: StayRequestStatus }; data: Record<string, unknown> }): Promise<{ count: number }>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<StayRequestRecord>;
    };
  };
  createDeposit?: (hostId: string, input: Record<string, unknown>) => Promise<{ id: string; publicSlug: string }>;
  notify?: (notification: Notification) => Promise<unknown>;
}

export class StayRequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.name = "StayRequestError"; this.status = status; }
}
export function getStayRequestErrorStatus(error: unknown): { status: number; message: string } {
  if (error instanceof StayRequestError) return { status: error.status, message: error.message };
  const status = (error as { status?: unknown })?.status;
  if (typeof status === "number" && status >= 400 && status < 500 && error instanceof Error) return { status, message: error.message };
  return { status: 500, message: error instanceof Error ? error.message : "Internal server error." };
}

const INCLUDE = { property: true, depositRequest: { select: { publicSlug: true, status: true } } } as const;
const DAY_MS = 86_400_000;

async function getDb(deps?: StayRequestDeps) {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<StayRequestDeps["db"]>);
}
async function getCreateDeposit(deps?: StayRequestDeps): Promise<NonNullable<StayRequestDeps["createDeposit"]>> {
  if (deps?.createDeposit) return deps.createDeposit;
  const { createDepositLink } = await import("@/server/deposits/create");
  return (hostId, input) => createDepositLink(hostId, input);
}
/** Emails are best-effort: a provider failure never undoes the request or the decision. */
async function notifySafely(deps: StayRequestDeps | undefined, notification: Notification) {
  try {
    if (deps?.notify) return await deps.notify(notification);
    const { sendTransactionalNotification } = await import("@/server/notifications/service");
    await sendTransactionalNotification(notification);
  } catch { /* logged by the notification service audit trail */ }
}

const iso = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).toISOString());
const cleanOptional = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Date-only inputs get standard Costa Rica (UTC-6, no DST) times so the deposit timeline is realistic:
 * check-in 15:00 local (21:00Z) and check-out 11:00 local (17:00Z).
 */
const DEFAULT_TIME_UTC = { "check-in": "T21:00:00Z", "check-out": "T17:00:00Z" } as const;
function parseDate(value: unknown, label: keyof typeof DEFAULT_TIME_UTC): Date {
  const raw = typeof value === "string" && DATE_ONLY.test(value.trim()) ? `${value.trim()}${DEFAULT_TIME_UTC[label]}` : value;
  const d = new Date(typeof raw === "string" || raw instanceof Date ? raw : "");
  if (Number.isNaN(d.getTime())) throw new StayRequestError(`Invalid ${label} date.`, 400);
  return d;
}

function toDto(r: StayRequestWithRelations): StayRequestDto {
  return {
    id: r.id, status: r.status, guestEmail: r.guestEmail, guestName: r.guestName, guestPhone: r.guestPhone, message: r.message,
    checkInAt: iso(r.checkInAt)!, checkoutAt: iso(r.checkoutAt)!, createdAt: iso(r.createdAt),
    depositSlug: r.depositRequest?.publicSlug ?? null, depositStatus: r.depositRequest?.status ?? null,
    property: toPublicProperty(r.property),
  };
}

export async function createStayRequest(guest: { userId: string; email: string }, input: CreateStayRequestInput, deps?: StayRequestDeps) {
  const propertyId = typeof input.propertyId === "string" ? input.propertyId.trim() : "";
  if (!propertyId) throw new StayRequestError("Property is required.", 400);
  const checkInAt = parseDate(input.checkInAt, "check-in");
  const checkoutAt = parseDate(input.checkoutAt, "check-out");
  if (checkoutAt.getTime() <= checkInAt.getTime()) throw new StayRequestError("Check-out must be after check-in.", 400);
  const now = deps?.now?.() ?? new Date();
  // Date inputs arrive as midnight UTC; allow "today" in any timezone.
  if (checkInAt.getTime() < now.getTime() - DAY_MS) throw new StayRequestError("Check-in cannot be in the past.", 400);

  const db = await getDb(deps);
  const property = await db.property.findUnique({ where: { id: propertyId }, include: { host: { select: { email: true } } } });
  if (!isPubliclyListed(property)) throw new StayRequestError("Property not found.", 404);
  if (property.hostId === guest.userId) throw new StayRequestError("You cannot request a stay at your own property.", 403);

  const created = await db.stayRequest.create({
    data: {
      propertyId, hostId: property.hostId, guestId: guest.userId, guestEmail: guest.email.toLowerCase(),
      guestName: cleanOptional(input.guestName, 120), guestPhone: cleanOptional(input.guestPhone, 40),
      message: cleanOptional(input.message), checkInAt, checkoutAt,
    },
  });
  await notifySafely(deps, { to: property.host.email, template: "STAY_REQUEST_RECEIVED", data: { propertyName: property.name, guestName: created.guestName ?? created.guestEmail } });
  return toDto({ ...created, property, depositRequest: null });
}

async function loadOwned(hostId: string, id: string, deps?: StayRequestDeps) {
  const db = await getDb(deps);
  const req = await db.stayRequest.findUnique({ where: { id }, include: INCLUDE });
  if (!req || req.hostId !== hostId) throw new StayRequestError("Stay request not found.", 404);
  return { db, req };
}

async function claimPending(db: NonNullable<StayRequestDeps["db"]>, hostId: string, id: string, status: StayRequestStatus, decidedAt: Date) {
  const { count } = await db.stayRequest.updateMany({ where: { id, hostId, status: "PENDING" }, data: { status, decidedAt } });
  if (count === 0) throw new StayRequestError("This request was already decided.", 409);
}

export async function approveStayRequest(hostId: string, id: string, input: { amount?: unknown }, deps?: StayRequestDeps) {
  const { db, req } = await loadOwned(hostId, id, deps);
  if (req.status !== "PENDING") throw new StayRequestError("This request was already decided.", 409);
  const rawAmount = input.amount ?? req.property.defaultDepositAmount;
  const amount = Number(rawAmount);
  if (rawAmount == null || rawAmount === "" || !Number.isFinite(amount) || amount <= 0) {
    throw new StayRequestError("Deposit amount is required.", 400);
  }

  const decidedAt = deps?.now?.() ?? new Date();
  await claimPending(db, hostId, id, "APPROVED", decidedAt);
  let deposit: { id: string; publicSlug: string };
  try {
    const createDeposit = await getCreateDeposit(deps);
    deposit = await createDeposit(hostId, {
      propertyId: req.propertyId, guestEmail: req.guestEmail, guestName: req.guestName ?? undefined,
      amount, checkInAt: req.checkInAt, checkoutAt: req.checkoutAt,
    });
  } catch (error) {
    await db.stayRequest.update({ where: { id }, data: { status: "PENDING", decidedAt: null } });
    throw error;
  }
  const updated = await db.stayRequest.update({ where: { id }, data: { depositRequestId: deposit.id } });
  await notifySafely(deps, { to: req.guestEmail, template: "STAY_REQUEST_APPROVED", data: { propertyName: req.property.name, depositSlug: deposit.publicSlug, amount, currency: req.property.currency } });
  return toDto({ ...req, ...updated, depositRequest: { publicSlug: deposit.publicSlug, status: "PENDING_FUND" } });
}

export async function declineStayRequest(hostId: string, id: string, deps?: StayRequestDeps) {
  const { db, req } = await loadOwned(hostId, id, deps);
  const decidedAt = deps?.now?.() ?? new Date();
  await claimPending(db, hostId, id, "DECLINED", decidedAt);
  await notifySafely(deps, { to: req.guestEmail, template: "STAY_REQUEST_DECLINED", data: { propertyName: req.property.name } });
  return toDto({ ...req, status: "DECLINED", decidedAt });
}

export async function listHostStayRequests(hostId: string, deps?: StayRequestDeps): Promise<StayRequestDto[]> {
  const db = await getDb(deps);
  return (await db.stayRequest.findMany({ where: { hostId }, orderBy: { createdAt: "desc" }, include: INCLUDE })).map(toDto);
}

export async function listGuestStayRequests(guestId: string, deps?: StayRequestDeps): Promise<StayRequestDto[]> {
  const db = await getDb(deps);
  return (await db.stayRequest.findMany({ where: { guestId }, orderBy: { createdAt: "desc" }, include: INCLUDE })).map(toDto);
}
