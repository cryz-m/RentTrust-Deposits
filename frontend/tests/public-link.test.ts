import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PUBLIC_SLUG_TTL_DAYS,
  PublicSlugExpiredError,
  assertPublicSlugActive,
  getPublicSlugExpiresAt,
  getPublicSlugTtlDays,
  isPublicSlugExpired,
} from "../server/deposits/public-link.ts";

test("public slug TTL defaults to 90 days and accepts a bounded env override", () => {
  assert.equal(getPublicSlugTtlDays({}), DEFAULT_PUBLIC_SLUG_TTL_DAYS);
  assert.equal(getPublicSlugTtlDays({ DEPOSIT_LINK_TTL_DAYS: "30" }), 30);
  assert.equal(getPublicSlugTtlDays({ DEPOSIT_LINK_TTL_DAYS: "0" }), DEFAULT_PUBLIC_SLUG_TTL_DAYS);
  assert.equal(getPublicSlugTtlDays({ DEPOSIT_LINK_TTL_DAYS: "-5" }), DEFAULT_PUBLIC_SLUG_TTL_DAYS);
  assert.equal(getPublicSlugTtlDays({ DEPOSIT_LINK_TTL_DAYS: "3651" }), DEFAULT_PUBLIC_SLUG_TTL_DAYS);
});

test("public slug expiry uses the fixed TTL and enforces expiry with a 404-safe error", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  const expiresAt = getPublicSlugExpiresAt(now, 30);
  assert.equal(expiresAt.toISOString(), "2026-07-01T00:00:00.000Z");
  assert.equal(isPublicSlugExpired(expiresAt, now), false);
  assert.equal(isPublicSlugExpired(expiresAt, new Date("2026-07-01T00:00:00.000Z")), true);
  assert.equal(isPublicSlugExpired(expiresAt, new Date("2026-07-01T00:00:00.001Z")), true);
  assert.equal(isPublicSlugExpired(null, now), false);
  assert.equal(isPublicSlugExpired("not-a-date", now), true);

  assert.throws(
    () => assertPublicSlugActive(expiresAt, new Date("2026-07-02T00:00:00.000Z")),
    (error: unknown) => error instanceof PublicSlugExpiredError && error.status === 404,
  );
  assert.doesNotThrow(() => assertPublicSlugActive(expiresAt, now));
  assert.doesNotThrow(() => assertPublicSlugActive(null, now));
});

test("isPublicDepositLinkActive returns false for blank, unknown and expired slugs", async () => {
  const { isPublicDepositLinkActive } = await import("../server/deposits/public-link.ts");
  const rows: Record<string, { publicSlugExpiresAt: Date | null }> = {
    live: { publicSlugExpiresAt: new Date(Date.now() + 60_000) },
    forever: { publicSlugExpiresAt: null },
    old: { publicSlugExpiresAt: new Date(Date.now() - 60_000) },
  };
  const db = {
    depositRequest: { findUnique: async ({ where }: { where: { publicSlug: string } }) => rows[where.publicSlug] ?? null },
  };
  assert.equal(await isPublicDepositLinkActive("live", db), true);
  assert.equal(await isPublicDepositLinkActive(" live ", db), true);
  assert.equal(await isPublicDepositLinkActive("forever", db), true);
  assert.equal(await isPublicDepositLinkActive("no-existe", db), false);
  assert.equal(await isPublicDepositLinkActive("old", db), false);
  assert.equal(await isPublicDepositLinkActive("   ", db), false);
  assert.equal(await isPublicDepositLinkActive(undefined, db), false);
});
