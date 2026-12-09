import assert from "node:assert/strict";
import test from "node:test";
import { formatAutoReturnWindow, formatPublicAmount, validateGuestInfoPayload } from "../lib/deposit-ui.ts";
import {
  buildDepositResponse,
  buildPublicDepositView,
  parseClaimCategory,
  type DepositViewRecord,
} from "../server/deposits/public-view.ts";
import { parsePropertyDescription } from "../server/properties/service.ts";

test("parsePropertyDescription and public summary formatting work for guest checkout", () => {
  const meta = parsePropertyDescription(JSON.stringify({ summary: "Beach house", photoUrl: "https://ex.com/p.jpg", coveredConcepts: ["Llaves", "Limpieza"] }));
  assert.deepEqual(meta, { summary: "Beach house", photoUrl: "https://ex.com/p.jpg", coveredConcepts: ["Llaves", "Limpieza"] });
  assert.equal(formatPublicAmount(250, "USDC"), "$250.00 USD");
  assert.match(formatPublicAmount(50000, "CRC"), /50/);
  assert.equal(formatAutoReturnWindow(48), "Devolución automática en 48h post check-out");
});

test("validateGuestInfoPayload enforces required fields and Ley 7472 acceptance", () => {
  assert.equal(validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "88888888", acceptedTerms: false }).ok, false);
  assert.equal(validateGuestInfoPayload({ guestName: "", guestEmail: "ana@ex.com", guestPhone: "88888888", acceptedTerms: true }).ok, false);
  const valid = validateGuestInfoPayload({ guestName: " Ana ", guestEmail: "ANA@EX.COM", guestPhone: "+506 8888 8888", documentId: "1-1234", acceptedTerms: true });
  assert.deepEqual(valid, {
    ok: true,
    data: { guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "1-1234" },
  });
  assert.deepEqual(
    validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "AB12345", documentType: "passport", acceptedTerms: true }),
    { ok: true, data: { guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "AB12345", documentType: "PASSPORT" } },
  );
  assert.equal(
    validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentType: "drivers-license", acceptedTerms: true }).ok,
    false,
  );
});

const SENSITIVE_VALUES = [
  "Ana Pérez",
  "ana@example.com",
  "RT-9821",
  "Calle 123, San José",
  "Rompieron la mesa junto a la ventana",
  "llegada.jpg",
  "rayón en mesa",
  "recibo-host.pdf",
  "nota privada",
  "tx-fund-secret",
  "https://cdn.example.com/villa.jpg",
  "Villa Azul",
] as const;

const SENSITIVE_KEYS = [
  "guestName",
  "guestEmail",
  "reservationCode",
  "address",
  "description",
  "metadata",
  "escrowRecord",
  "evidenceFiles",
  "arrivalEvidence",
  "evidenceSummary",
  "originalFilename",
  "notes",
  "reason",
  "claimedAmount",
  "fundTxHash",
  "releaseTxHash",
] as const;

function collectKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
  } else if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      keys.push(key);
      collectKeys(nested, keys);
    }
  }
  return keys;
}

function makeDepositRecord(): DepositViewRecord {
  return {
    id: "dep_123",
    publicSlug: "villa-azul-0123456789abcdef0123456789abcdef",
    status: "CLAIM_PROPOSED",
    amount: "250.000000",
    currency: "USDC",
    checkInAt: "2026-06-01T15:00:00.000Z",
    checkoutAt: "2026-06-05T11:00:00.000Z",
    stayLengthDays: 4,
    stayReviewStatus: "NOT_REQUIRED",
    checkedInAt: null,
    arrivalEvidenceEndsAt: "2026-06-01T17:00:00.000Z",
    reviewDeadlineAt: null,
    hostId: "host_1",
    guestId: "guest_1",
    assignedMediatorId: "med_1",
    guestEmail: "ana@example.com",
    guestName: "Ana Pérez",
    reservationCode: "RT-9821",
    property: {
      id: "prop_1",
      name: "Villa Azul",
      type: "AIRBNB",
      address: "Calle 123, San José",
      currency: "USDC",
      reviewWindowHours: 48,
      arrivalEvidenceWindowHours: 2,
      accessibilityFeatures: ["Rampa de acceso"],
      accessibilityNotes: "Baño adaptado",
      description: JSON.stringify({ summary: "Villa Azul", photoUrl: "https://cdn.example.com/villa.jpg", coveredConcepts: ["Llaves"] }),
    },
    escrowRecord: { fundTxHash: "tx-fund-secret", releaseTxHash: null, fundedAt: "2026-06-01T15:05:00.000Z", resolvedAt: null },
    claimsDisputes: [{
      id: "clm_1",
      status: "PROPOSED",
      claimedAmount: "120.000000",
      currency: "USDC",
      reason: "[DAMAGE] Rompieron la mesa junto a la ventana",
      createdAt: "2026-06-05T13:00:00.000Z",
    }],
    evidenceFiles: [
      { id: "ev_1", stage: "ARRIVAL_2H", originalFilename: "llegada.jpg", notes: "rayón en mesa", createdAt: "2026-06-01T16:00:00.000Z" },
      { id: "ev_2", stage: "CHECKOUT_CLAIM", originalFilename: "recibo-host.pdf", notes: "nota privada", createdAt: "2026-06-05T13:05:00.000Z" },
    ],
  };
}

test("public deposit view exposes only status, amount, dates, stay review, property type/accessibility, and claim category", () => {
  const view = buildPublicDepositView(makeDepositRecord());
  assert.deepEqual(view, {
    status: "CLAIM_PROPOSED",
    amount: 250,
    currency: "USDC",
    checkInAt: "2026-06-01T15:00:00.000Z",
    checkoutAt: "2026-06-05T11:00:00.000Z",
    stayLengthDays: 4,
    stayReviewStatus: "NOT_REQUIRED",
    checkedInAt: null,
    arrivalEvidenceEndsAt: "2026-06-01T17:00:00.000Z",
    reviewDeadlineAt: null,
    property: { type: "AIRBNB", accessibilityFeatures: ["Rampa de acceso"], accessibilityNotes: "Baño adaptado" },
    latestClaim: { category: "DAMAGE" },
  });

  const serialized = JSON.stringify(view);
  for (const value of SENSITIVE_VALUES) assert.equal(serialized.includes(value), false, `leaked value: ${value}`);
  const keys = collectKeys(view);
  for (const key of SENSITIVE_KEYS) assert.equal(keys.includes(key), false, `leaked key: ${key}`);
});

test("public deposit response stays redacted for anonymous and unrelated sessions", () => {
  const record = makeDepositRecord();
  assert.equal(buildDepositResponse(record, null).authenticatedDetail, undefined);
  const unrelated = buildDepositResponse(record, { userId: "guest_2", role: "GUEST", email: "other@example.com" });
  assert.equal(unrelated.authenticatedDetail, undefined);
  const unassignedMediator = buildDepositResponse(record, { userId: "med_2", role: "ADMIN_MEDIATOR", email: "med2@example.com" });
  assert.equal(unassignedMediator.authenticatedDetail, undefined);
  assert.equal(JSON.stringify(unrelated).includes("ana@example.com"), false);
});

test("mediate detail requires the admin assignment, including when the case is unassigned", () => {
  const record = makeDepositRecord();
  assert.equal(buildDepositResponse({ ...record, assignedMediatorId: null }, { userId: "med_1", role: "ADMIN_MEDIATOR", email: "med@example.com" }).authenticatedDetail, undefined);
  assert.equal(buildDepositResponse(record, { userId: "med_1", role: "ADMIN_MEDIATOR", email: "med@example.com" }).authenticatedDetail?.guestEmail, "ana@example.com");
});

test("authorized host, guest, and mediator sessions receive the private detail", () => {
  const record = makeDepositRecord();
  for (const viewer of [
    { userId: "host_1", role: "HOST" as const, email: "host@example.com" },
    { userId: "guest_1", role: "GUEST" as const, email: "ana@example.com" },
    { userId: "med_1", role: "ADMIN_MEDIATOR" as const, email: "med@example.com" },
  ]) {
    const detail = buildDepositResponse(record, viewer).authenticatedDetail;
    assert.equal(detail?.guestEmail, "ana@example.com");
    assert.equal(detail?.property.address, "Calle 123, San José");
    assert.equal(detail?.latestClaim?.reason, "[DAMAGE] Rompieron la mesa junto a la ventana");
    assert.deepEqual(detail?.evidenceSummary, { total: 2, byStage: { ARRIVAL_2H: 1, CHECKOUT_CLAIM: 1 } });
    assert.deepEqual(detail?.arrivalEvidence.map((item) => item.originalFilename), ["llegada.jpg"]);
  }
});

test("parseClaimCategory derives a safe category from the stored reason prefix", () => {
  assert.equal(parseClaimCategory("[KEYS] No devolvió las llaves"), "KEYS");
  assert.equal(parseClaimCategory("[EXTRA_CONSUMPTION] Minibar"), "EXTRA_CONSUMPTION");
  assert.equal(parseClaimCategory("[UNPAID_RENT] Noche adicional"), "UNPAID_RENT");
  assert.equal(parseClaimCategory("[UNKNOWN] Algo"), "DAMAGE");
  assert.equal(parseClaimCategory("sin categoría"), "DAMAGE");
});

test("authenticated detail excludes failed evidence uploads", () => {
  const record = makeDepositRecord();
  record.evidenceFiles!.push({
    id: "ev_failed",
    stage: "ARRIVAL_2H",
    originalFilename: "tampered.jpg",
    notes: "bad hash",
    createdAt: "2026-06-01T16:10:00.000Z",
    verificationFailedAt: "2026-06-01T16:10:05.000Z",
  });
  const detail = buildDepositResponse(record, { userId: "host_1", role: "HOST", email: "host@example.com" }).authenticatedDetail;
  assert.deepEqual(detail?.evidenceSummary, { total: 2, byStage: { ARRIVAL_2H: 1, CHECKOUT_CLAIM: 1 } });
  assert.deepEqual(detail?.arrivalEvidence.map((item) => item.id), ["ev_1"]);
});
