import assert from "node:assert/strict";
import test from "node:test";
import { getPublicProperty, listPublicProperties, type CatalogDeps, type CatalogPropertyRecord } from "../server/catalog/service.ts";
import {
  StayRequestError, approveStayRequest, createStayRequest, declineStayRequest, listGuestStayRequests, listHostStayRequests,
  type StayRequestDeps, type StayRequestRecord,
} from "../server/stay-requests/service.ts";

const NOW = new Date("2026-12-04T12:00:00Z");

function property(overrides: Partial<CatalogPropertyRecord> = {}): CatalogPropertyRecord {
  return {
    id: "prop_1", hostId: "host_1", name: "Casa Playa", type: "AIRBNB", description: JSON.stringify({ summary: "Frente al mar", masterItemPhotos: ["https://x/k.jpg"] }),
    address: "Tamarindo", currency: "USD", defaultDepositAmount: "150", reviewWindowHours: 48, isActive: true, isPublic: true,
    ...overrides,
  };
}

function catalogHarness(rows: CatalogPropertyRecord[]): CatalogDeps {
  return { db: { property: {
    findMany: async ({ where }) => rows.filter((r) => r.isActive === where.isActive && r.isPublic === where.isPublic && (!where.type || r.type === where.type)),
    findUnique: async ({ where }) => rows.find((r) => r.id === where.id) ?? null,
  } } };
}

function harness(props: CatalogPropertyRecord[] = [property()]) {
  const rows: StayRequestRecord[] = [];
  const deposits: Array<Record<string, unknown>> = [];
  const emails: Array<{ to: string; template: string; data?: Record<string, unknown> }> = [];
  let failDeposit = false;
  const deps: StayRequestDeps = {
    now: () => NOW,
    db: {
      property: { findUnique: async ({ where }) => {
        const p = props.find((x) => x.id === where.id);
        return p ? { ...p, host: { email: "host@example.test" } } : null;
      } },
      stayRequest: {
        create: async ({ data }) => {
          const rec = { id: `req_${rows.length + 1}`, status: "PENDING", depositRequestId: null, decidedAt: null, createdAt: NOW, ...data } as StayRequestRecord;
          rows.push(rec);
          return rec;
        },
        findUnique: async ({ where }) => {
          const r = rows.find((x) => x.id === where.id);
          return r ? { ...r, property: props.find((p) => p.id === r.propertyId)!, depositRequest: null } : null;
        },
        findMany: async ({ where }) => rows
          .filter((r) => (where.hostId === undefined || r.hostId === where.hostId) && (where.guestId === undefined || r.guestId === where.guestId))
          .map((r) => ({ ...r, property: props.find((p) => p.id === r.propertyId)!, depositRequest: deposits.find((d) => d.id === r.depositRequestId) as { publicSlug: string; status: string } | undefined ?? null })),
        updateMany: async ({ where, data }) => {
          const hits = rows.filter((r) => r.id === where.id && r.hostId === where.hostId && r.status === where.status);
          hits.forEach((r) => Object.assign(r, data));
          return { count: hits.length };
        },
        update: async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id)!, data),
      },
    },
    createDeposit: async (hostId, input) => {
      if (failDeposit) throw new Error("escrow down");
      const dep = { id: `dep_${deposits.length + 1}`, publicSlug: `casa-playa-${deposits.length + 1}`, status: "PENDING_FUND", hostId, ...input };
      deposits.push(dep);
      return dep as { id: string; publicSlug: string };
    },
    notify: async (n) => { emails.push(n); },
  };
  return { rows, deposits, emails, deps, setFailDeposit: (v: boolean) => { failDeposit = v; } };
}

const guest = { userId: "guest_1", email: "ana@example.test" };
const validInput = { propertyId: "prop_1", checkInAt: "2026-12-10", checkoutAt: "2026-12-14", guestName: " Ana ", guestPhone: "+506 8888 0000", message: "Llegamos tarde" };

test("catalog lists only public, active properties and hides host-internal fields", async () => {
  const deps = catalogHarness([property(), property({ id: "prop_2", isPublic: false }), property({ id: "prop_3", isActive: false })]);
  const list = await listPublicProperties({}, deps);
  assert.deepEqual(list.map((p) => p.id), ["prop_1"]);
  assert.equal("hostId" in list[0], false);
  assert.deepEqual(list[0].metadata, { summary: "Frente al mar" });
  assert.equal(list[0].defaultDepositAmount, 150);
});

test("catalog filters by type and text query", async () => {
  const deps = catalogHarness([property(), property({ id: "prop_2", name: "Hotel Centro", type: "HOTEL", address: "San José" })]);
  assert.deepEqual((await listPublicProperties({ type: "HOTEL" }, deps)).map((p) => p.id), ["prop_2"]);
  assert.deepEqual((await listPublicProperties({ query: "tamarindo" }, deps)).map((p) => p.id), ["prop_1"]);
  assert.deepEqual((await listPublicProperties({ type: "BOGUS" }, deps)).map((p) => p.id), ["prop_1", "prop_2"]);
});

test("catalog detail returns null for private or inactive properties", async () => {
  const deps = catalogHarness([property({ isPublic: false })]);
  assert.equal(await getPublicProperty("prop_1", deps), null);
  assert.equal(await getPublicProperty("missing", deps), null);
});

test("guest creates a pending stay request and the host is notified", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  assert.equal(req.status, "PENDING");
  assert.equal(h.rows[0].hostId, "host_1");
  assert.equal(h.rows[0].guestEmail, "ana@example.test");
  assert.equal(h.rows[0].guestName, "Ana");
  assert.equal(new Date(h.rows[0].checkInAt).toISOString(), "2026-12-10T21:00:00.000Z");
  assert.equal(new Date(h.rows[0].checkoutAt).toISOString(), "2026-12-14T17:00:00.000Z");
  assert.equal(h.emails.length, 1);
  assert.equal(h.emails[0].template, "STAY_REQUEST_RECEIVED");
  assert.equal(h.emails[0].to, "host@example.test");
});

test("stay request rejects invalid dates, private properties and own properties", async () => {
  const h = harness([property(), property({ id: "prop_private", isPublic: false })]);
  await assert.rejects(createStayRequest(guest, { ...validInput, checkoutAt: "2026-12-09" }, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 400);
  await assert.rejects(createStayRequest(guest, { ...validInput, checkInAt: "2026-11-01" }, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 400);
  await assert.rejects(createStayRequest(guest, { ...validInput, checkInAt: "nope" }, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 400);
  await assert.rejects(createStayRequest(guest, { ...validInput, propertyId: "prop_private" }, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 404);
  await assert.rejects(createStayRequest({ userId: "host_1", email: "h@example.test" }, validInput, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 403);
  assert.equal(h.rows.length, 0);
});

test("host approves a request: deposit link created with property default amount and guest notified", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  const approved = await approveStayRequest("host_1", req.id, {}, h.deps);
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.depositSlug, "casa-playa-1");
  assert.equal(h.deposits[0].amount, 150);
  assert.equal(h.deposits[0].guestEmail, "ana@example.test");
  assert.equal(h.deposits[0].propertyId, "prop_1");
  assert.equal(h.rows[0].depositRequestId, "dep_1");
  assert.equal(h.emails.at(-1)?.template, "STAY_REQUEST_APPROVED");
  assert.equal(h.emails.at(-1)?.to, "ana@example.test");
});

test("approval can only happen once and only by the owning host", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  await assert.rejects(approveStayRequest("host_2", req.id, {}, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 404);
  await approveStayRequest("host_1", req.id, { amount: 200 }, h.deps);
  assert.equal(h.deposits[0].amount, 200);
  await assert.rejects(approveStayRequest("host_1", req.id, {}, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 409);
  assert.equal(h.deposits.length, 1);
});

test("approval requires an amount when the property has no default", async () => {
  const h = harness([property({ defaultDepositAmount: null })]);
  const req = await createStayRequest(guest, validInput, h.deps);
  await assert.rejects(approveStayRequest("host_1", req.id, {}, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 400);
  assert.equal(h.rows[0].status, "PENDING");
});

test("a failed deposit creation returns the request to pending", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  h.setFailDeposit(true);
  await assert.rejects(approveStayRequest("host_1", req.id, {}, h.deps), /escrow down/);
  assert.equal(h.rows[0].status, "PENDING");
  assert.equal(h.rows[0].decidedAt, null);
});

test("host declines a request and the guest is notified", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  const declined = await declineStayRequest("host_1", req.id, h.deps);
  assert.equal(declined.status, "DECLINED");
  assert.equal(h.emails.at(-1)?.template, "STAY_REQUEST_DECLINED");
  await assert.rejects(approveStayRequest("host_1", req.id, {}, h.deps), (e: unknown) => e instanceof StayRequestError && e.status === 409);
});

test("host and guest listings are scoped and expose the deposit link once approved", async () => {
  const h = harness();
  const req = await createStayRequest(guest, validInput, h.deps);
  await createStayRequest({ userId: "guest_2", email: "b@example.test" }, validInput, h.deps);
  await approveStayRequest("host_1", req.id, {}, h.deps);
  assert.equal((await listHostStayRequests("host_1", h.deps)).length, 2);
  assert.equal((await listHostStayRequests("host_2", h.deps)).length, 0);
  const mine = await listGuestStayRequests("guest_1", h.deps);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].depositSlug, "casa-playa-1");
  assert.equal(mine[0].property.name, "Casa Playa");
});

test("approval email links the guest to the shareable /d/ deposit page", async () => {
  const { renderNotificationEmail } = await import("../server/notifications/templates.ts");
  const mail = renderNotificationEmail({ template: "STAY_REQUEST_APPROVED", data: { propertyName: "Casa Playa", depositSlug: "casa-playa-1", amount: 150, currency: "USD" } });
  assert.match(mail.html, /\/d\/casa-playa-1/);
  assert.match(mail.subject, /Casa Playa/);
});

test("catalog exposes the gallery photos of a public property", async () => {
  const description = JSON.stringify({ summary: "Frente al mar", photoUrl: "https://x/a.jpg", galleryPhotos: ["https://x/a.jpg", "https://x/b.jpg"] });
  const found = await getPublicProperty("prop_1", catalogHarness([property({ description })]));
  assert.deepEqual(found?.metadata, { summary: "Frente al mar", photoUrl: "https://x/a.jpg", galleryPhotos: ["https://x/a.jpg", "https://x/b.jpg"] });
});
