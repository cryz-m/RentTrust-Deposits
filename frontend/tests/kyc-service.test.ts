import assert from "node:assert/strict";
import test from "node:test";
import {
  KycError,
  applyKycRetention,
  eraseKycRecord,
  getKycRecord,
  reviewKycVerification,
  saveCustomerIdentity,
  setKycLegalHold,
  submitKycDocument,
} from "../server/kyc/service.ts";
import { createInMemoryKycStore } from "./helpers/kyc-store.ts";

process.env.KYC_ENCRYPTION_KEY = "d".repeat(64);

const NOW = new Date("2026-12-06T00:00:00.000Z");
const DOCUMENT = "1-2345-6789";

function setup() {
  const store = createInMemoryKycStore();
  store.seedDeposit({ id: "dep_1", guestId: "guest_1", guestEmail: "guest@example.com", notes: null });
  return store;
}

async function submit(store: ReturnType<typeof setup>, overrides: Partial<Parameters<typeof submitKycDocument>[0]> = {}) {
  return submitKycDocument(
    {
      actorId: "guest_1",
      actorRole: "GUEST",
      actorEmail: "guest@example.com",
      documentType: "NATIONAL_ID",
      documentId: DOCUMENT,
      depositRequestId: "dep_1",
      now: NOW,
      ...overrides,
    },
    { db: store },
  );
}

test("submission stores encrypted identity outside notes, minimizes metadata, and audits without plaintext", async () => {
  const store = setup();
  const result = await submit(store);

  assert.equal(result.customer.email, "guest@example.com");
  assert.equal(result.customer.documentIdLast4, "6789");
  assert.equal(result.customer.maskedDocumentId, "****6789");
  assert.equal(result.verification.status, "PENDING");
  assert.equal(result.verification.source, "SELF_SERVICE");
  assert.equal(result.verification.depositRequestId, "dep_1");
  assert.equal(result.customer.retentionUntil?.toISOString(), "2027-12-06T00:00:00.000Z");

  const stored = store.customers.get(result.customer.id);
  assert.ok(stored);
  assert.ok(stored.documentIdCiphertext?.startsWith("v1."));
  assert.equal(stored.documentIdCiphertext?.includes("123456789"), false);
  assert.equal(stored.documentIdHash?.length, 64);
  assert.equal(stored.documentIdHash?.includes("123456789"), false);
  assert.equal(stored.erasedAt, null);

  const submittedAudit = store.audits.find((audit) => audit.eventType === "KYC_SUBMITTED");
  assert.ok(submittedAudit);
  assert.equal(JSON.stringify(submittedAudit).includes("123456789"), false);
  assert.equal(JSON.stringify(submittedAudit).includes("6789"), false);
});

test("submission is role-gated for deposit-linked identity data", async () => {
  const store = setup();
  await assert.rejects(
    () => submit(store, { actorId: "host_1", actorRole: "HOST", actorEmail: "host@example.com" }),
    (error: unknown) => error instanceof KycError && error.status === 403,
  );

  const publicSubmission = await submit(store, {
    actorId: null,
    actorRole: "GUEST",
    actorEmail: "guest@example.com",
    source: "PUBLIC_DEPOSIT_LINK",
  });
  assert.equal(publicSubmission.verification.source, "PUBLIC_DEPOSIT_LINK");
  assert.equal(publicSubmission.customer.userId, "guest_1");

  await assert.rejects(
    () =>
      submitKycDocument(
        {
          actorId: null,
          actorRole: "GUEST",
          actorEmail: "someone-else@example.com",
          documentType: "OTHER",
          documentId: "PASSPORT123",
          depositRequestId: "dep_1",
          source: "PUBLIC_DEPOSIT_LINK",
          now: NOW,
        },
        { db: store },
      ),
    (error: unknown) => error instanceof KycError && error.status === 403,
  );
});

test("only mediators receive plaintext; owners receive a masked view; denied access is audited", async () => {
  const store = setup();
  const submitted = await submit(store);

  const adminView = await getKycRecord(
    { customerId: submitted.customer.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", actorEmail: "med@example.com" },
    { db: store },
  );
  assert.equal(adminView.documentId, "123456789");
  assert.equal(adminView.revealed, true);
  assert.equal(adminView.customer.maskedDocumentId, "****6789");

  const ownerView = await getKycRecord(
    { customerId: submitted.customer.id, actorId: "guest_1", actorRole: "GUEST", actorEmail: "guest@example.com" },
    { db: store },
  );
  assert.equal(ownerView.documentId, null);
  assert.equal(ownerView.revealed, false);
  assert.equal(ownerView.customer.maskedDocumentId, "****6789");

  await assert.rejects(
    () =>
      getKycRecord(
        { customerId: submitted.customer.id, actorId: "host_1", actorRole: "HOST", actorEmail: "host@example.com" },
        { db: store },
      ),
    (error: unknown) => error instanceof KycError && error.status === 403,
  );

  const accessAudits = store.audits.filter((audit) => audit.eventType === "KYC_ACCESSED");
  assert.equal(accessAudits.length, 2);
  assert.equal((accessAudits[0].metadata as { revealed: boolean }).revealed, true);
  assert.equal((accessAudits[1].metadata as { revealed: boolean }).revealed, false);
  assert.equal(JSON.stringify(accessAudits).includes("123456789"), false);
  const deniedAudit = store.audits.find((audit) => audit.eventType === "KYC_ACCESS_DENIED");
  assert.ok(deniedAudit);
  assert.equal((deniedAudit.metadata as { reason: string }).reason, "ROLE");
});

test("legal hold blocks erasure and retention, then release allows immediate erasure", async () => {
  const store = setup();
  const submitted = await submit(store);

  await assert.rejects(
    () =>
      setKycLegalHold(
        { customerId: submitted.customer.id, actorId: "guest_1", actorRole: "GUEST", legalHold: true, reason: "Litigation" },
        { db: store },
      ),
    (error: unknown) => error instanceof KycError && error.status === 403,
  );

  const held = await setKycLegalHold(
    { customerId: submitted.customer.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", legalHold: true, reason: "Litigation hold", now: NOW },
    { db: store },
  );
  assert.equal(held.customer.legalHold, true);

  await assert.rejects(
    () => eraseKycRecord({ customerId: submitted.customer.id, actorId: "guest_1", actorRole: "GUEST", actorEmail: "guest@example.com" }, { db: store }),
    (error: unknown) => error instanceof KycError && error.status === 409,
  );

  const retentionWhileHeld = await applyKycRetention({ now: new Date("2030-01-01T00:00:00.000Z") }, { db: store });
  assert.deepEqual(retentionWhileHeld, { due: 1, erased: 0, held: 1, errors: [] });
  assert.equal(store.customers.get(submitted.customer.id)?.erasedAt, null);

  await setKycLegalHold(
    { customerId: submitted.customer.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", legalHold: false, now: NOW },
    { db: store },
  );
  const erased = await eraseKycRecord(
    { customerId: submitted.customer.id, actorId: "guest_1", actorRole: "GUEST", actorEmail: "guest@example.com", reason: "User request" },
    { db: store },
  );
  assert.equal(erased.erased, true);
  assert.equal(erased.customer.erasedAt instanceof Date, true);
  assert.equal(erased.customer.email, null);
  assert.equal(erased.customer.maskedDocumentId, null);

  const stored = store.customers.get(submitted.customer.id);
  assert.ok(stored);
  assert.equal(stored.documentIdCiphertext, null);
  assert.equal(stored.documentIdHash, null);
  assert.equal(stored.documentIdLast4, null);
  assert.equal(stored.documentType, null);
  assert.equal(stored.legalHold, false);
  assert.equal(stored.legalHoldReason, null);
  assert.ok(store.audits.some((audit) => audit.eventType === "KYC_ERASED"));

  const secondErase = await eraseKycRecord(
    { customerId: submitted.customer.id, actorId: "guest_1", actorRole: "GUEST" },
    { db: store },
  );
  assert.equal(secondErase.erased, false);
});

test("legal hold rejects replacing a customer's identity through saveCustomerIdentity", async () => {
  const store = setup();
  const submitted = await submit(store);
  const customerId = submitted.customer.id;
  await setKycLegalHold(
    { customerId, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", legalHold: true, reason: "Litigation hold", now: NOW },
    { db: store },
  );
  const original = store.customers.get(customerId);
  assert.ok(original);

  // The in-memory store does not execute SQL. This wrapper simulates the
  // Postgres trigger from migration 20261207120000 for the identity columns and
  // proves saveCustomerIdentity propagates the integrity violation instead of
  // swallowing it. The trigger itself is covered by the SQL assertion test and
  // manual Postgres verification, not by this test.
  const triggeredStore = {
    ...store,
    customer: {
      ...store.customer,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = store.customers.get(where.id)!;
        const identityColumns = [
          "userId",
          "email",
          "documentType",
          "documentIdCiphertext",
          "documentIdHash",
          "documentIdLast4",
        ];
        const replaced = identityColumns.some(
          (column) =>
            column in data &&
            data[column] !== (existing as unknown as Record<string, unknown>)[column],
        );
        if (existing.legalHold && replaced) {
          throw new Error("Customer is under legal hold and identity data cannot be changed");
        }
        return store.customer.update({ where, data });
      },
    },
  };

  await assert.rejects(
    () =>
      saveCustomerIdentity({
        db: triggeredStore,
        email: "guest@example.com",
        documentType: "PASSPORT",
        documentId: "9-9999-9999",
        now: NOW,
      }),
    /under legal hold and identity data cannot be changed/,
  );

  // Re-submitting the exact same identity under legal hold must NOT re-encrypt
  // or mutate identity columns, so the Postgres legal-hold trigger passes.
  const later = new Date(NOW.getTime() + 5 * 86_400_000);
  const resubmitted = await saveCustomerIdentity({
    db: triggeredStore,
    userId: "guest_1",
    email: "guest@example.com",
    documentType: "NATIONAL_ID",
    documentId: DOCUMENT,
    now: later,
  });
  assert.equal(resubmitted.customer.id, customerId);

  const stored = store.customers.get(customerId);
  assert.equal(stored?.documentType, original.documentType);
  assert.equal(stored?.documentIdCiphertext, original.documentIdCiphertext);
  assert.equal(stored?.documentIdHash, original.documentIdHash);
  assert.equal(stored?.documentIdLast4, original.documentIdLast4);
  assert.ok(stored?.retentionUntil && original.retentionUntil && stored.retentionUntil > original.retentionUntil);
});

test("retention erases only due, non-held records and leaves future records untouched", async () => {
  const store = setup();
  const old = await submitKycDocument(
    { actorId: "old_guest", actorRole: "GUEST", actorEmail: "old@example.com", documentType: "NATIONAL_ID", documentId: "OLD12345", now: new Date("2024-01-01T00:00:00.000Z") },
    { db: store },
  );
  const held = await submitKycDocument(
    { actorId: "held_guest", actorRole: "GUEST", actorEmail: "held@example.com", documentType: "PASSPORT", documentId: "HELD12345", now: new Date("2024-01-01T00:00:00.000Z") },
    { db: store },
  );
  const future = await submitKycDocument(
    { actorId: "future_guest", actorRole: "GUEST", actorEmail: "future@example.com", documentType: "OTHER", documentId: "FUTURE12345", now: new Date("2026-06-01T00:00:00.000Z") },
    { db: store },
  );
  await setKycLegalHold(
    { customerId: held.customer.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", legalHold: true, reason: "Open dispute" },
    { db: store },
  );

  const summary = await applyKycRetention({ now: new Date("2026-12-06T00:00:00.000Z") }, { db: store });
  assert.deepEqual(summary, { due: 2, erased: 1, held: 1, errors: [] });
  assert.ok(store.customers.get(old.customer.id)?.erasedAt);
  assert.equal(store.customers.get(held.customer.id)?.erasedAt, null);
  assert.equal(store.customers.get(future.customer.id)?.erasedAt, null);
  assert.ok(store.audits.some((audit) => audit.eventType === "KYC_RETENTION_ERASED"));
});

test("mediator review verifies a pending record and extends retention", async () => {
  const store = setup();
  const submitted = await submit(store);
  const reviewed = await reviewKycVerification(
    { verificationId: submitted.verification.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", status: "VERIFIED", now: new Date("2027-01-01T00:00:00.000Z") },
    { db: store },
  );
  assert.equal(reviewed.verification.status, "VERIFIED");
  assert.equal(reviewed.verification.reviewedById, "med_1");
  assert.equal(store.customers.get(submitted.customer.id)?.retentionUntil?.toISOString(), "2028-01-01T00:00:00.000Z");
  assert.ok(store.audits.some((audit) => audit.eventType === "KYC_VERIFICATION_APPROVED"));

  await assert.rejects(
    () =>
      reviewKycVerification(
        { verificationId: submitted.verification.id, actorId: "med_1", actorRole: "ADMIN_MEDIATOR", status: "REJECTED", rejectionReason: "Document mismatch" },
        { db: store },
      ),
    (error: unknown) => error instanceof KycError && error.status === 409,
  );
});
