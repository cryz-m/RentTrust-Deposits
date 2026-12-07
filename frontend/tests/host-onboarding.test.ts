import assert from "node:assert/strict";
import test from "node:test";
import {
  PROPERTY_DOCUMENT_TYPES,
  REQUIRED_PROPERTY_DOCUMENT_TYPES,
  type OnboardingPropertySnapshot,
  type PropertyDocumentType,
} from "../lib/property-onboarding.ts";
import {
  PropertyOnboardingError,
  getHostPropertyOnboarding,
  reviewPropertyOnboarding,
  updateHostPropertyOnboarding,
  type OnboardingPropertyRecord,
  type PropertyDocumentRecord,
  type PropertyOnboardingDeps,
} from "../server/properties/onboarding.ts";

function createOnboardingStore(hostId = "host_1") {
  const property: OnboardingPropertyRecord = {
    id: "prop_1",
    hostId,
    name: "Casa Pacífico",
    ictVerificationStatus: "NOT_SUBMITTED",
    ictVerifiedAt: null,
    swornDeclarationAcceptedAt: null,
    swornDeclarationVersion: null,
    accessibilityFeatures: [],
    accessibilityNotes: null,
  };
  const documents = new Map<PropertyDocumentType, PropertyDocumentRecord>();
  let sequence = 0;

  const withDocuments = (): OnboardingPropertyRecord => ({ ...property, documents: [...documents.values()] });
  const db: NonNullable<PropertyOnboardingDeps["db"]> = {
    property: {
      findUnique: async ({ where }) => (where.id === property.id ? withDocuments() : null),
      update: async ({ where, data }) => {
        if (where.id !== property.id) throw new Error("Property not found");
        Object.assign(property, data);
        return withDocuments();
      },
    },
    propertyDocument: {
      upsert: async ({ where, create, update }) => {
        const type = where.propertyId_type.type;
        const existing = documents.get(type);
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        sequence += 1;
        const created: PropertyDocumentRecord = {
          id: `doc_${sequence}`,
          propertyId: where.propertyId_type.propertyId,
          ...(create as unknown as Omit<PropertyDocumentRecord, "id" | "propertyId">),
        };
        documents.set(type, created);
        return { ...created };
      },
    },
  };
  return { property, documents, deps: { db } as PropertyOnboardingDeps };
}

const requiredDocumentInputs = (expiresAt?: string) =>
  REQUIRED_PROPERTY_DOCUMENT_TYPES.map((type) => ({
    type,
    documentNumber: `${type}-2026-001`,
    documentUrl: `https://docs.example.com/${type.toLowerCase()}.pdf`,
    ...(expiresAt ? { expiresAt } : {}),
  }));

test("onboarding starts blocked until minimum documents and sworn declaration are present", async () => {
  const { deps } = createOnboardingStore();
  const initial = await getHostPropertyOnboarding("host_1", "prop_1", deps);
  assert.equal(initial.readiness.ready, false);
  assert.equal(initial.readiness.declarationAccepted, false);
  assert.deepEqual(initial.readiness.missingDocuments, [...REQUIRED_PROPERTY_DOCUMENT_TYPES]);
  assert.ok(initial.readiness.blockers.some((blocker) => /declaración jurada/.test(blocker)));
  assert.equal(initial.documents.length, PROPERTY_DOCUMENT_TYPES.length);

  const submitted = await updateHostPropertyOnboarding("host_1", "prop_1", {
    declarationAccepted: true,
    documents: requiredDocumentInputs(),
  }, deps);
  assert.equal(submitted.readiness.ready, true);
  assert.equal(submitted.readiness.declarationAccepted, true);
  assert.equal(submitted.readiness.ictVerificationStatus, "PENDING");
  assert.deepEqual(submitted.readiness.missingDocuments, []);
  assert.ok(submitted.readiness.documents.every((doc) => !doc.required || doc.satisfied));
});

test("host cannot self-verify documents; mediator review moves document and ICT states", async () => {
  const { deps } = createOnboardingStore();
  await updateHostPropertyOnboarding("host_1", "prop_1", {
    declarationAccepted: true,
    documents: requiredDocumentInputs(),
  }, deps);

  await assert.rejects(
    () => updateHostPropertyOnboarding("host_1", "prop_1", {
      documents: [{ type: "HEALTH", status: "VERIFIED", documentNumber: "H-1" }],
    }, deps),
    (error: unknown) => error instanceof PropertyOnboardingError && error.status === 403,
  );
  await assert.rejects(
    () => reviewPropertyOnboarding("HOST", "prop_1", { ictVerificationStatus: "VERIFIED" }, deps),
    (error: unknown) => error instanceof PropertyOnboardingError && error.status === 403,
  );

  const reviewed = await reviewPropertyOnboarding("ADMIN_MEDIATOR", "prop_1", {
    ictVerificationStatus: "VERIFIED",
    documents: [{ type: "HEALTH", status: "VERIFIED" }],
  }, deps);
  assert.equal(reviewed.ictVerificationStatus, "VERIFIED");
  assert.equal(reviewed.readiness.ictVerificationVerified, true);
  assert.equal(reviewed.documents.find((doc) => doc.type === "HEALTH")?.status, "VERIFIED");

  const rejected = await reviewPropertyOnboarding("ADMIN_MEDIATOR", "prop_1", {
    documents: [{ type: "MUNICIPAL_PATENT", status: "REJECTED", rejectionReason: "Patente vencida" }],
  }, deps);
  assert.equal(rejected.readiness.ready, false);
  assert.ok(rejected.readiness.missingDocuments.includes("MUNICIPAL_PATENT"));
  assert.ok(rejected.readiness.blockers.some((blocker) => /rechazado/.test(blocker)));
});

test("document states cover not-applicable, expired, and resubmission after rejection", async () => {
  const { deps } = createOnboardingStore();
  await assert.rejects(
    () => updateHostPropertyOnboarding("host_1", "prop_1", {
      documents: [{ type: "HEALTH", status: "NOT_APPLICABLE" }],
    }, deps),
    (error: unknown) => error instanceof PropertyOnboardingError && error.status === 400,
  );

  const condo = await updateHostPropertyOnboarding("host_1", "prop_1", {
    documents: [{ type: "CONDO", status: "NOT_APPLICABLE" }],
  }, deps);
  assert.equal(condo.documents.find((doc) => doc.type === "CONDO")?.status, "NOT_APPLICABLE");

  const expired = await updateHostPropertyOnboarding("host_1", "prop_1", {
    declarationAccepted: true,
    documents: requiredDocumentInputs("2020-01-01T00:00:00.000Z"),
  }, deps);
  assert.equal(expired.readiness.ready, false);
  assert.ok(expired.readiness.documents.some((doc) => doc.expired));
  assert.ok(expired.readiness.blockers.some((blocker) => /vencido/.test(blocker)));

  await reviewPropertyOnboarding("ADMIN_MEDIATOR", "prop_1", {
    documents: [{ type: "HEALTH", status: "REJECTED", rejectionReason: "Ilegible" }],
  }, deps);
  const resubmitted = await updateHostPropertyOnboarding("host_1", "prop_1", {
    documents: [{ type: "HEALTH", documentNumber: "H-2" }],
  }, deps);
  const health = resubmitted.documents.find((doc) => doc.type === "HEALTH");
  assert.equal(health?.status, "SUBMITTED");
  assert.equal(health?.rejectionReason, null);
});

test("accessibility fields are editable by the owning host and exposed in onboarding DTO", async () => {
  const { deps } = createOnboardingStore();
  const updated = await updateHostPropertyOnboarding("host_1", "prop_1", {
    accessibilityFeatures: ["Rampa de acceso", "Baño adaptado", "Rampa de acceso"],
    accessibilityNotes: "Habitación principal con puerta amplia.",
  }, deps);
  assert.deepEqual(updated.accessibilityFeatures, ["Rampa de acceso", "Baño adaptado"]);
  assert.equal(updated.accessibilityNotes, "Habitación principal con puerta amplia.");

  await assert.rejects(
    () => updateHostPropertyOnboarding("host_2", "prop_1", { accessibilityNotes: "No autorizado" }, deps),
    (error: unknown) => error instanceof PropertyOnboardingError && error.status === 403,
  );
  await assert.rejects(
    () => updateHostPropertyOnboarding("host_1", "prop_1", { accessibilityFeatures: "rampa" }, deps),
    (error: unknown) => error instanceof PropertyOnboardingError && error.status === 400,
  );
});

test("onboarding readiness can be evaluated directly from a property snapshot", async () => {
  const snapshot: OnboardingPropertySnapshot = {
    ictVerificationStatus: "REJECTED",
    swornDeclarationAcceptedAt: new Date(),
    documents: requiredDocumentInputs().map((doc) => ({ ...doc, status: "SUBMITTED" })),
  };
  const { evaluatePropertyOnboarding } = await import("../lib/property-onboarding.ts");
  const readiness = evaluatePropertyOnboarding(snapshot);
  assert.equal(readiness.ready, false);
  assert.ok(readiness.blockers.some((blocker) => /rechazada/.test(blocker)));
});
