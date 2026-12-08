import assert from "node:assert/strict";
import test from "node:test";
import { classifyStayLength } from "../server/deposits/stay-policy.ts";
import { createDepositLink, DepositCreateError, generatePublicSlug, type DepositCreateDeps } from "../server/deposits/create.ts";
import { completeOnboarding } from "./helpers/onboarding-fixtures.ts";

const FIXED_NOW = new Date("2026-06-01T00:00:00.000Z");

function createHarness(hostId = "host_1", isActive = true, onboarding = completeOnboarding(), currency = "USDC") {
  const deposits: Record<string, unknown>[] = [];
  const audits: Record<string, unknown>[] = [];
  const deps: DepositCreateDeps = { now: () => FIXED_NOW, db: {
    property: {
      findUnique: async ({ where }) =>
        where.id === "prop_1"
          ? {
              id: "prop_1", hostId, name: "Casa Pacífico", currency, reviewWindowHours: 48, isActive,
              ...onboarding,
            }
          : null,
    },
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

test("createDepositLink blocks a host without the minimum onboarding documents", async () => {
  const { deps } = createHarness("host_1", true, completeOnboarding({ documents: [] }));
  const base = { propertyId: "prop_1", guestEmail: "guest@example.com", amount: 250, checkInAt: "2026-06-01T15:00:00Z", checkoutAt: "2026-06-05T11:00:00Z" };
  await assert.rejects(
    () => createDepositLink("host_1", base, deps),
    (error: unknown) =>
      error instanceof DepositCreateError &&
      error.status === 422 &&
      /onboarding is incomplete/i.test(error.message) &&
      /Falta registrar el documento/.test(error.message),
  );
});

test("createDepositLink blocks a host that has not accepted the sworn declaration", async () => {
  const { deps } = createHarness("host_1", true, completeOnboarding({ swornDeclarationAcceptedAt: null }));
  const base = { propertyId: "prop_1", guestEmail: "guest@example.com", amount: 250, checkInAt: "2026-06-01T15:00:00Z", checkoutAt: "2026-06-05T11:00:00Z" };
  await assert.rejects(
    () => createDepositLink("host_1", base, deps),
    (error: unknown) => error instanceof DepositCreateError && error.status === 422 && /declaración jurada/.test(error.message),
  );
});

test("createDepositLink flags 30-365 day stays for review and blocks stays over 365 days", async () => {
  const { deposits, deps } = createHarness();
  const base = { propertyId: "prop_1", guestEmail: "guest@example.com", amount: 250 };
  const reviewed = await createDepositLink(
    "host_1",
    { ...base, checkInAt: "2026-06-01T15:00:00Z", checkoutAt: "2026-07-01T15:00:00Z" },
    deps,
  );
  assert.equal(reviewed.stayLengthDays, 30);
  assert.equal(reviewed.stayReviewStatus, "PENDING_REVIEW");
  assert.equal(deposits.length, 1);

  await assert.rejects(
    () => createDepositLink(
      "host_1",
      { ...base, checkInAt: "2026-06-01T15:00:00Z", checkoutAt: "2027-06-02T15:00:00Z" },
      deps,
    ),
    (error: unknown) => error instanceof DepositCreateError && error.status === 422 && /Ley 7527/.test(error.message),
  );
});

test("classifyStayLength handles short, review, boundary and blocked stays", () => {
  const start = new Date("2026-06-01T15:00:00Z");
  const addDays = (days: number) => new Date(start.getTime() + days * 86_400_000);
  assert.equal(classifyStayLength(start, addDays(29)).classification, "SHORT_TERM");
  assert.equal(classifyStayLength(start, addDays(30)).classification, "LONG_STAY_REVIEW");
  assert.equal(classifyStayLength(start, addDays(365)).classification, "LONG_STAY_REVIEW");
  assert.equal(classifyStayLength(start, addDays(366)).classification, "BLOCKED");
});

test("createDepositLink rejects properties in CRC (and any non-USDC currency) with 422 while FX quoting is inactive", async () => {
  for (const unsupportedCurrency of ["CRC", "USD"]) {
    const { deposits, audits, deps } = createHarness("host_1", true, completeOnboarding(), unsupportedCurrency);
    const base = {
      propertyId: "prop_1",
      guestEmail: "guest@example.com",
      amount: 1000,
      checkInAt: "2026-06-01T15:00:00Z",
      checkoutAt: "2026-06-05T11:00:00Z",
    };
    await assert.rejects(
      () => createDepositLink("host_1", base, deps),
      (error: unknown) =>
        error instanceof DepositCreateError &&
        error.status === 422 &&
        /USDC/i.test(error.message),
    );
    assert.equal(deposits.length, 0);
    assert.equal(audits.length, 0);
  }
});
