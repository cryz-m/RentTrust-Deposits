import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildGuestInfoNotes } from "../lib/deposit-ui.ts";
import { backfillKycFromDepositNotes, extractDocumentIdFromNotes } from "../server/kyc/backfill.ts";
import { createInMemoryKycStore } from "./helpers/kyc-store.ts";

process.env.KYC_ENCRYPTION_KEY = "e".repeat(64);

const NOW = new Date("2026-12-06T00:00:00.000Z");

function setup() {
  const store = createInMemoryKycStore();
  store.seedDeposit({
    id: "dep_json",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    notes: JSON.stringify({ guestPhone: "+506 8888 8888", documentId: "1-2345-6789" }),
  });
  store.seedDeposit({
    id: "dep_text",
    guestId: null,
    guestEmail: "text@example.com",
    notes: "Cédula: 1-2345-6789, huésped VIP",
  });
  store.seedDeposit({
    id: "dep_clean",
    guestId: null,
    guestEmail: "clean@example.com",
    notes: "No document here",
  });
  store.seedDeposit({
    id: "dep_invalid",
    guestId: null,
    guestEmail: "invalid@example.com",
    notes: JSON.stringify({ documentId: "" }),
  });
  return store;
}

test("legacy document extraction handles JSON and text without dropping other notes", () => {
  const json = extractDocumentIdFromNotes(JSON.stringify({ guestPhone: "+506 8888 8888", documentId: "1-2345-6789" }));
  assert.deepEqual(json, {
    documentId: "123456789",
    documentType: "NATIONAL_ID",
    remainingNotes: JSON.stringify({ guestPhone: "+506 8888 8888" }),
  });

  const text = extractDocumentIdFromNotes("Cédula: 1-2345-6789, huésped VIP");
  assert.deepEqual(text, { documentId: "123456789", documentType: "NATIONAL_ID", remainingNotes: "huésped VIP" });

  assert.deepEqual(extractDocumentIdFromNotes("passport: AB1234567"), {
    documentId: "AB1234567",
    documentType: "PASSPORT",
    remainingNotes: null,
  });
  assert.equal(extractDocumentIdFromNotes("passport: AB1"), null);
  assert.equal(extractDocumentIdFromNotes("No document here"), null);
  assert.equal(extractDocumentIdFromNotes('{"documentId":""}'), null);
});

test("backfill moves document IDs into the encrypted Customer store and preserves remaining notes", async () => {
  const store = setup();
  const summary = await backfillKycFromDepositNotes({ now: NOW }, { db: store });

  assert.deepEqual(summary, { scanned: 4, migrated: 2, skipped: 2, failed: 0, errors: [] });

  assert.equal(store.deposits.get("dep_json")?.notes, JSON.stringify({ guestPhone: "+506 8888 8888" }));
  assert.equal(store.deposits.get("dep_text")?.notes, "huésped VIP");
  assert.equal(store.deposits.get("dep_clean")?.notes, "No document here");
  assert.equal(store.deposits.get("dep_invalid")?.notes, JSON.stringify({ documentId: "" }));

  const customer = [...store.customers.values()].find((row) => row.email === "guest@example.com");
  assert.ok(customer);
  assert.equal(customer.documentType, "NATIONAL_ID");
  assert.equal(customer.documentIdLast4, "6789");
  assert.equal(customer.documentIdCiphertext?.startsWith("v1."), true);
  assert.equal(customer.documentIdCiphertext?.includes("123456789"), false);
  assert.equal(customer.retentionUntil?.toISOString(), "2027-12-06T00:00:00.000Z");

  const textCustomer = [...store.customers.values()].find((row) => row.email === "text@example.com");
  assert.ok(textCustomer);
  assert.equal(textCustomer.documentIdLast4, "6789");

  const verification = [...store.verifications.values()].find((row) => row.depositRequestId === "dep_json");
  assert.ok(verification);
  assert.equal(verification.source, "LEGACY_NOTES_BACKFILL");
  assert.equal(verification.status, "PENDING");

  const backfillAudit = store.audits.find((audit) => audit.eventType === "KYC_BACKFILLED_FROM_NOTES");
  assert.ok(backfillAudit);
  assert.equal(JSON.stringify(backfillAudit).includes("123456789"), false);

  const rerun = await backfillKycFromDepositNotes({ now: NOW }, { db: store });
  assert.deepEqual(rerun, { scanned: 4, migrated: 0, skipped: 4, failed: 0, errors: [] });
  assert.equal([...store.customers.values()].length, 2);
});

test("public guest notes only carry non-sensitive checkout data", () => {
  const notes = buildGuestInfoNotes({ guestPhone: "+506 8888 8888", documentId: "1-2345-6789" });
  assert.deepEqual(JSON.parse(notes), { guestPhone: "+506 8888 8888" });
  assert.equal(notes.includes("2345"), false);
  assert.equal(notes.includes("documentId"), false);
});

test("the committed migration creates the encrypted KYC tables outside DepositRequest.notes", () => {
  const migrationsDir = fileURLToPath(new URL("../prisma/migrations/", import.meta.url));
  const migrationDir = readdirSync(migrationsDir).find((entry) => entry.endsWith("_kyc_pii_encrypted_customer"));
  assert.ok(migrationDir, "KYC PII migration must be committed");
  const sql = readFileSync(`${migrationsDir}/${migrationDir}/migration.sql`, "utf8");

  assert.match(sql, /CREATE TABLE "Customer"/);
  assert.match(sql, /"documentIdCiphertext" TEXT/);
  assert.match(sql, /"documentIdHash" TEXT/);
  assert.match(sql, /"retentionUntil" TIMESTAMP\(3\)/);
  assert.match(sql, /"legalHold" BOOLEAN NOT NULL DEFAULT false/);
  assert.match(sql, /CREATE TABLE "KycVerification"/);
  assert.match(sql, /CREATE TYPE "KycSource"/);
  assert.equal(sql.includes("ALTER TABLE \"DepositRequest\" ADD COLUMN \"documentId\""), false);
});
