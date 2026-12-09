export const DEFAULT_PUBLIC_SLUG_TTL_DAYS = 90;

/**
 * Public deposit links expire so a leaked URL cannot expose deposit data forever.
 * The value is intentionally conservative and can be shortened per deployment.
 */
export function getPublicSlugTtlDays(env: Record<string, string | undefined> = process.env): number {
  const parsed = Number(env.DEPOSIT_LINK_TTL_DAYS);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 3650 ? parsed : DEFAULT_PUBLIC_SLUG_TTL_DAYS;
}

export function getPublicSlugExpiresAt(now: Date = new Date(), ttlDays = getPublicSlugTtlDays()): Date {
  return new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
}

export function isPublicSlugExpired(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (expiresAt === null || expiresAt === undefined) return false;
  const timestamp = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return Number.isNaN(timestamp) || timestamp <= now.getTime();
}

export class PublicSlugExpiredError extends Error {
  readonly status = 404;
  constructor() {
    super("Deposit link not found.");
    this.name = "PublicSlugExpiredError";
  }
}

export function assertPublicSlugActive(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): void {
  if (isPublicSlugExpired(expiresAt, now)) throw new PublicSlugExpiredError();
}

export interface PublicSlugLookupDb {
  depositRequest: {
    findUnique(args: {
      where: { publicSlug: string };
      select: { publicSlugExpiresAt: true };
    }): Promise<{ publicSlugExpiresAt: Date | string | null } | null>;
  };
}

/**
 * Returns true only when the slug maps to a deposit whose public link has not expired.
 * Mirrors the not-found rules of /api/public/deposits/[slug] and selects no PII.
 */
export async function isPublicDepositLinkActive(
  slug: string | null | undefined,
  db: PublicSlugLookupDb,
  now: Date = new Date(),
): Promise<boolean> {
  const trimmed = slug?.trim();
  if (!trimmed) return false;
  const record = await db.depositRequest.findUnique({
    where: { publicSlug: trimmed },
    select: { publicSlugExpiresAt: true },
  });
  if (!record) return false;
  return !isPublicSlugExpired(record.publicSlugExpiresAt, now);
}
