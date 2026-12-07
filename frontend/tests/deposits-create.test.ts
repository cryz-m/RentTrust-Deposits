import assert from "node:assert/strict";
import test from "node:test";
import { createDepositLink, DepositCreateError, generatePublicSlug, type DepositCreateDeps } from "../server/deposits/create.ts";

const FIXED_NOW = new Date("2026-06-01T00:00:00.000Z");

function createHarness(hostId = "host_1", isActive = true) {
  const deposits: Record<string, unknown>[] = [];
  const audits: Record<string, unknown>[] = [];
  const deps: DepositCreateDeps = { now: () => FIXED_NOW, db: {
    property: { findUnique: async ({ where }) => (where.id === "prop_1" ? { id: "prop_1", hostId, name: "Casa Pacífico", currency: "USDC", reviewWindowHours: 48, isActive } : null) },
    depositRequest: {
      create: async ({ data }) => { const row = { id: `dep_${deposits.length + 1}`, ...data }; deposits.push(row); return row as never; },
      findMany: async () => deposits as never,
    },
    auditEvent: { create: async ({ data }) => audits.push(data) },
  } };
  return { deposits, audits, deps };
}

test("generatePublicSlug builds URL-safe slugs with at least 128 bits of entropy", () => {
  const slug = generatePublicSlug("Villa Sofía & Spa!");
  assert.match(slug, /^villa-sofia-spa-[0-9a-f]{32}$/);
  const entropyHex = slug.slice(slug.lastIndexOf("-") + 1);
  assert.equal(entropyHex.length * 4, 128);
});

test("generatePublicSlug does not reuse slugs across calls", () => {
  const slugs = new Set(Array.from({ length: 100 }, () => generatePublicSlug("Casa Pacífico")));
  assert.equal(slugs.size, 100);
  for (const slug of slugs) assert.match(slug, /^casa-pacifico-[0-9a-f]{32}$/);
});

test("createDepositLink validates input, computes reviewDeadlineAt, and logs audit", async () => {
  const { audits, deps } = createHarness();
  const base = { propertyId: "prop_1", guestEmail: "Guest@Example.com", amount: 250, checkInAt: "2026-06-01T15:00:00Z", checkoutAt: "2026-06-05T11:00:00Z" };
  const dep = await createDepositLink("host_1", base, deps);
  assert.equal(dep.status, "PENDING_FUND");
  assert.equal(dep.guestEmail, "guest@example.com");
  assert.equal((dep.reviewDeadlineAt as Date).toISOString(), "2026-06-07T11:00:00.000Z");
  assert.equal((dep.publicSlugExpiresAt as Date).toISOString(), "2026-08-30T00:00:00.000Z");
  assert.equal(audits[0]?.eventType, "DEPOSIT_LINK_CREATED");
  await assert.rejects(() => createDepositLink("host_1", { ...base, amount: 0 }, deps), DepositCreateError);
  await assert.rejects(() => createDepositLink("host_1", { ...base, guestEmail: "bad" }, deps), DepositCreateError);
  await assert.rejects(() => createDepositLink("host_1", { ...base, checkoutAt: "2026-06-01T10:00:00Z" }, deps), DepositCreateError);
  await assert.rejects(() => createDepositLink("host_2", base, deps), (e: unknown) => e instanceof DepositCreateError && e.status === 403);
});
