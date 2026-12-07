import assert from "node:assert/strict";
import test from "node:test";
import {
  PropertyServiceError, createHostProperty, deactivateHostProperty, getDefaultReviewWindowHours,
  listHostProperties, parsePropertyDescription, serializePropertyDescription, updateHostProperty,
  type PropertyDeps, type PropertyRecord,
} from "../server/properties/service.ts";

function createHarness() {
  const rows: PropertyRecord[] = [];
  const deps: PropertyDeps = { db: { property: {
    findMany: async ({ where }) => rows.filter((r) => r.hostId === where.hostId && r.isActive === where.isActive),
    findUnique: async ({ where }) => rows.find((r) => r.id === where.id) ?? null,
    create: async ({ data }) => {
      const rec: PropertyRecord = {
        id: `prop_${rows.length + 1}`, hostId: String(data.hostId), name: String(data.name), type: data.type as PropertyRecord["type"],
        description: (data.description as string | null) ?? null, address: (data.address as string | null) ?? null,
        countryCode: String(data.countryCode ?? "CR"), currency: String(data.currency ?? "USDC"),
        defaultDepositAmount: data.defaultDepositAmount ?? null, reviewWindowHours: Number(data.reviewWindowHours),
        arrivalEvidenceWindowHours: Number(data.arrivalEvidenceWindowHours ?? 2), isActive: true,
        accessibilityFeatures: Array.isArray(data.accessibilityFeatures) ? (data.accessibilityFeatures as string[]) : [],
        accessibilityNotes: (data.accessibilityNotes as string | null) ?? null,
        ictVerificationStatus: "NOT_SUBMITTED",
        swornDeclarationAcceptedAt: null,
      };
      rows.push(rec);
      return rec;
    },
    update: async ({ where, data }) => {
      const target = rows.find((r) => r.id === where.id);
      if (!target) throw new Error("Missing property");
      return Object.assign(target, data);
    },
  } } };
  return { rows, deps };
}

test("metadata serialization and parsing handle JSON and plain text", () => {
  const raw = serializePropertyDescription({ summary: " Oceanfront ", photoUrl: "https://ex.com/a.jpg", coveredConcepts: ["Keys", " "], masterItemPhotos: ["https://ex.com/k.jpg"] });
  assert.ok(raw);
  assert.deepEqual(parsePropertyDescription(raw), { summary: "Oceanfront", photoUrl: "https://ex.com/a.jpg", coveredConcepts: ["Keys"], masterItemPhotos: ["https://ex.com/k.jpg"] });
  assert.deepEqual(parsePropertyDescription("Plain text"), { summary: "Plain text" });
  assert.deepEqual(parsePropertyDescription("{bad-json"), { summary: "{bad-json" });
  assert.deepEqual(parsePropertyDescription(null), {});
  assert.equal(serializePropertyDescription({ summary: "  " }), null);
});

test("getDefaultReviewWindowHours maps HOTEL to 12h, AIRBNB to 48h, others to 24h", () => {
  assert.equal(getDefaultReviewWindowHours("HOTEL"), 12);
  assert.equal(getDefaultReviewWindowHours("AIRBNB"), 48);
  assert.equal(getDefaultReviewWindowHours("VACATION_RENTAL"), 24);
  assert.equal(getDefaultReviewWindowHours("OTHER"), 24);
});

test("createHostProperty validates fields and applies defaults", async () => {
  const { deps } = createHarness();
  const created = await createHostProperty("host_1", { name: "Casa Verde", type: "HOTEL", currency: "USD", defaultDepositAmount: 250, metadata: { summary: "Boutique" } }, deps);
  assert.equal(created.reviewWindowHours, 12);
  assert.equal(created.defaultDepositAmount, 250);
  assert.equal(created.metadata.summary, "Boutique");
  await assert.rejects(() => createHostProperty("host_1", { name: " ", type: "AIRBNB" }, deps), PropertyServiceError);
  await assert.rejects(() => createHostProperty("host_1", { name: "Suite", type: "HOTEL", currency: "EUR" }, deps), PropertyServiceError);
  await assert.rejects(() => createHostProperty("host_1", { name: "Suite", type: "HOTEL", defaultDepositAmount: -1 }, deps), PropertyServiceError);
  await assert.rejects(() => createHostProperty("host_1", { name: "Suite", type: "HOTEL", reviewWindowHours: 169 }, deps), PropertyServiceError);
});

test("updateHostProperty and deactivateHostProperty enforce ownership", async () => {
  const { deps } = createHarness();
  const created = await createHostProperty("host_1", { name: "Loft 5", type: "AIRBNB", currency: "USDC" }, deps);
  await assert.rejects(() => updateHostProperty("host_2", created.id, { name: "Hijack" }, deps), (e: unknown) => e instanceof PropertyServiceError && e.status === 403);
  await assert.rejects(() => deactivateHostProperty("host_2", created.id, deps), (e: unknown) => e instanceof PropertyServiceError && e.status === 403);
  await assert.rejects(() => updateHostProperty("host_1", "missing", { name: "X" }, deps), (e: unknown) => e instanceof PropertyServiceError && e.status === 404);
  const updated = await updateHostProperty("host_1", created.id, { name: "Loft 5 Updated", reviewWindowHours: 36 }, deps);
  assert.equal(updated.name, "Loft 5 Updated");
  assert.equal(updated.reviewWindowHours, 36);
  const deactivated = await deactivateHostProperty("host_1", created.id, deps);
  assert.equal(deactivated.isActive, false);
  assert.equal((await listHostProperties("host_1", deps)).length, 0);
});

test("hosts opt properties into the public catalog; other updates leave visibility untouched", async () => {
  const { rows, deps } = createHarness();
  const created = await createHostProperty("host_1", { name: "Casa", type: "AIRBNB" }, deps);
  await updateHostProperty("host_1", created.id, { name: "Casa 2" }, deps);
  assert.equal(rows[0].isPublic, undefined);
  await updateHostProperty("host_1", created.id, { isPublic: true }, deps);
  assert.equal(rows[0].isPublic, true);
  await assert.rejects(() => updateHostProperty("host_1", created.id, { isPublic: "yes" }, deps), (e: unknown) => e instanceof PropertyServiceError && e.status === 400);
  await assert.rejects(() => updateHostProperty("host_2", created.id, { isPublic: false }, deps), (e: unknown) => e instanceof PropertyServiceError && e.status === 403);
  assert.equal(rows[0].isPublic, true);
});

test("accessibility fields are created, exposed, and editable by the host", async () => {
  const { deps } = createHarness();
  const created = await createHostProperty("host_1", {
    name: "Casa Accesible",
    type: "AIRBNB",
    accessibilityFeatures: ["Rampa de acceso", "Baño adaptado", "Rampa de acceso"],
    accessibilityNotes: "Ingreso sin escaleras.",
  }, deps);
  assert.deepEqual(created.accessibilityFeatures, ["Rampa de acceso", "Baño adaptado"]);
  assert.equal(created.accessibilityNotes, "Ingreso sin escaleras.");
  assert.equal(created.onboarding.ready, false);

  const updated = await updateHostProperty("host_1", created.id, {
    accessibilityFeatures: ["Ascensor"],
    accessibilityNotes: "Ascensor hasta el segundo piso.",
  }, deps);
  assert.deepEqual(updated.accessibilityFeatures, ["Ascensor"]);
  assert.equal(updated.accessibilityNotes, "Ascensor hasta el segundo piso.");

  await assert.rejects(
    () => createHostProperty("host_1", { name: "Inválida", type: "HOTEL", accessibilityFeatures: "rampa" }, deps),
    (e: unknown) => e instanceof PropertyServiceError && e.status === 400,
  );
});

test("metadata keeps a cleaned galleryPhotos list", () => {
  const raw = serializePropertyDescription({ photoUrl: "https://ex.com/a.jpg", galleryPhotos: ["https://ex.com/a.jpg", " ", "https://ex.com/b.jpg"] });
  assert.deepEqual(parsePropertyDescription(raw), { photoUrl: "https://ex.com/a.jpg", galleryPhotos: ["https://ex.com/a.jpg", "https://ex.com/b.jpg"] });
});
