import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  AUDIT_CHAIN_GENESIS_HASH,
  AUDIT_EXPORTED_EVENT,
  AUDIT_EXPORT_FORMAT,
  AUDIT_REDACTED,
  computeAuditChainHash,
  computeAuditContentHash,
  exportAuditTrail,
  getAuditExportSigningKey,
  redactAuditMetadata,
  sealAuditChain,
  verifyAuditChain,
  verifyAuditExportSignature,
  type AuditChainDb,
  type AuditEventRow,
} from "../server/compliance/audit-chain.ts";
import {
  applyKycRetention,
  eraseKycRecord,
  KycError,
  setKycLegalHold,
  submitKycDocument,
} from "../server/kyc/service.ts";
import { createInMemoryKycStore } from "./helpers/kyc-store.ts";

process.env.KYC_ENCRYPTION_KEY = "d".repeat(64);
// Export tests that do not pass an explicit env rely on the dev signing key.
(process.env as Record<string, string | undefined>).NODE_ENV = "test";

type Where = Record<string, unknown>;

function matches(row: AuditEventRow, where: Where): boolean {
  for (const [key, condition] of Object.entries(where)) {
    const value = (row as unknown as Record<string, unknown>)[key];
    if (condition === null) {
      if (value !== null && value !== undefined) return false;
    } else if (condition instanceof Date || typeof condition !== "object") {
      if (value !== condition) return false;
    } else {
      const ops = condition as Record<string, unknown>;
      if ("not" in ops && ops.not === null && (value === null || value === undefined)) return false;
      if (
        "gte" in ops &&
        !(value !== null && (value as number | Date) >= (ops.gte as number | Date))
      )
        return false;
      if (
        "lte" in ops &&
        !(value !== null && (value as number | Date) <= (ops.lte as number | Date))
      )
        return false;
    }
  }
  return true;
}

function compare(
  a: AuditEventRow,
  b: AuditEventRow,
  orderBy: Record<string, "asc" | "desc">[],
): number {
  for (const order of orderBy) {
    const [key, direction] = Object.entries(order)[0];
    const left = (a as unknown as Record<string, number | string | Date>)[key];
    const right = (b as unknown as Record<string, number | string | Date>)[key];
    if (left < right) return direction === "asc" ? -1 : 1;
    if (left > right) return direction === "asc" ? 1 : -1;
  }
  return 0;
}

/** Runs a check with the process-level app signing key set (or unset). */
function withAuditSigningKey<T>(key: string | undefined, fn: () => T): T {
  const previous = process.env.AUDIT_EXPORT_SIGNING_KEY;
  if (key === undefined) delete process.env.AUDIT_EXPORT_SIGNING_KEY;
  else process.env.AUDIT_EXPORT_SIGNING_KEY = key;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.AUDIT_EXPORT_SIGNING_KEY;
    else process.env.AUDIT_EXPORT_SIGNING_KEY = previous;
  }
}

/** Prisma-shaped audit store. `rows` is exposed so tests can tamper with it like a DBA could. */
function createAuditStore(start = new Date("2026-12-07T00:00:00.000Z")) {
  const rows: AuditEventRow[] = [];
  let seq = 0;
  const clone = (row: AuditEventRow) => structuredClone(row);
  const db: AuditChainDb = {
    auditEvent: {
      findFirst: async ({ where, orderBy }) => {
        const sorted = rows
          .filter((row) => matches(row, where))
          .sort((a, b) => compare(a, b, [orderBy]));
        return sorted[0] ? clone(sorted[0]) : null;
      },
      findMany: async ({ where, orderBy, take }) => {
        const order = Array.isArray(orderBy) ? orderBy : [orderBy];
        const sorted = rows
          .filter((row) => matches(row, where))
          .sort((a, b) => compare(a, b, order));
        return (take ? sorted.slice(0, take) : sorted).map(clone);
      },
      count: async ({ where }) => rows.filter((row) => matches(row, where)).length,
      update: async ({ where, data }) => {
        const row = rows.find((candidate) => candidate.id === where.id);
        if (!row) throw new Error(`AuditEvent not found: ${where.id}`);
        Object.assign(row, data);
        return clone(row);
      },
      create: async ({ data }) => {
        seq += 1;
        const row: AuditEventRow = {
          id: `aud_${String(seq).padStart(4, "0")}`,
          depositRequestId: (data.depositRequestId as string | null) ?? null,
          actorId: (data.actorId as string | null) ?? null,
          actorRole: (data.actorRole as string | null) ?? null,
          eventType: data.eventType as string,
          fromStatus: (data.fromStatus as string | null) ?? null,
          toStatus: (data.toStatus as string | null) ?? null,
          metadata: structuredClone(data.metadata ?? null),
          createdAt: new Date(start.getTime() + seq * 1000),
          sequence: null,
          prevHash: null,
          contentHash: null,
          chainHash: null,
          sealedAt: null,
        };
        rows.push(row);
        return clone(row);
      },
    },
  };
  return { db, rows };
}

async function seedLifecycle(db: AuditChainDb) {
  await db.auditEvent.create({
    data: {
      depositRequestId: "dep_1",
      actorId: "host_1",
      actorRole: "HOST",
      eventType: "DEPOSIT_CREATED",
      toStatus: "DRAFT",
      metadata: { amount: 150 },
    },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: "dep_1",
      eventType: "LEGAL_CONSENT_ACCEPTED",
      metadata: {
        termsVersion: "2026-12-cr-v1",
        acceptedAt: "2026-12-07T00:00:02.000Z",
        ipAddress: "203.0.113.7",
        userAgent: "Mozilla/5.0 Ana",
      },
    },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: "dep_1",
      eventType: "NOTIFICATION_SENT",
      metadata: {
        recipient: "ana.perez@example.com",
        template: "deposit_funded",
        channel: "EMAIL",
      },
    },
  });
  await db.auditEvent.create({
    data: {
      depositRequestId: "dep_1",
      actorId: "guest_1",
      actorRole: "GUEST",
      eventType: "ESCROW_FUNDED",
      fromStatus: "PENDING_FUND",
      toStatus: "FUNDED",
      metadata: { contractId: "CCONTRACT", fundTxHash: "abc123" },
    },
  });
}

test("sealing builds a contiguous hash chain that verifies and extends incrementally", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);

  const first = await sealAuditChain({}, { db, now: () => new Date("2026-12-07T01:00:00.000Z") });
  assert.equal(first.sealed, 4);
  assert.equal(first.headSequence, 4);
  assert.deepEqual(
    rows.map((row) => row.sequence),
    [1, 2, 3, 4],
  );
  assert.equal(rows[0].prevHash, AUDIT_CHAIN_GENESIS_HASH);
  for (let i = 1; i < rows.length; i += 1) assert.equal(rows[i].prevHash, rows[i - 1].chainHash);
  assert.equal(rows[3].chainHash, first.headHash);

  const idle = await sealAuditChain({}, { db });
  assert.deepEqual(idle, { sealed: 0, headSequence: 4, headHash: first.headHash });

  await db.auditEvent.create({
    data: {
      depositRequestId: "dep_1",
      eventType: "DEPOSIT_RELEASED",
      fromStatus: "FUNDED",
      toStatus: "RELEASED",
      metadata: null,
    },
  });
  const second = await sealAuditChain({}, { db });
  assert.equal(second.sealed, 1);
  assert.equal(rows[4].sequence, 5);
  assert.equal(rows[4].prevHash, first.headHash);

  const verification = await verifyAuditChain({ db });
  assert.equal(verification.ok, true);
  assert.equal(verification.checked, 5);
  assert.equal(verification.headHash, second.headHash);
  assert.equal(verification.unsealed, 0);
  assert.equal(verification.failure, null);
});

test("content hash is independent of metadata key order", () => {
  const base = {
    id: "aud_1",
    depositRequestId: null,
    actorId: null,
    actorRole: null,
    eventType: "X",
    fromStatus: null,
    toStatus: null,
    createdAt: new Date(0),
  };
  assert.equal(
    computeAuditContentHash({ ...base, metadata: { a: 1, b: { c: 2, d: [1, 2] } } }),
    computeAuditContentHash({ ...base, metadata: { b: { d: [1, 2], c: 2 }, a: 1 } }),
  );
  assert.notEqual(
    computeAuditContentHash({ ...base, metadata: { a: 1 } }),
    computeAuditContentHash({ ...base, metadata: { a: 2 } }),
  );
});

test("verification detects edited content", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });

  (rows[3].metadata as Record<string, unknown>).fundTxHash = "forged";
  const verification = await verifyAuditChain({ db });
  assert.equal(verification.ok, false);
  assert.deepEqual(verification.failure, {
    sequence: 4,
    eventId: rows[3].id,
    reason: "CONTENT_HASH_MISMATCH",
  });
  assert.equal(verification.checked, 3);
});

test("verification detects a deleted row", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });

  rows.splice(1, 1);
  const verification = await verifyAuditChain({ db });
  assert.equal(verification.ok, false);
  assert.equal(verification.failure?.reason, "SEQUENCE_GAP");
  assert.equal(verification.failure?.sequence, 3);
});

test("verification detects a row re-hashed in place by someone without the rest of the chain", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });

  const target = rows[1];
  target.eventType = "LEGAL_CONSENT_REVOKED";
  target.contentHash = computeAuditContentHash(target);
  target.chainHash = computeAuditChainHash(target.sequence!, target.prevHash!, target.contentHash);

  const verification = await verifyAuditChain({ db });
  assert.equal(verification.ok, false);
  assert.deepEqual(verification.failure, {
    sequence: 3,
    eventId: rows[2].id,
    reason: "PREV_HASH_MISMATCH",
  });
});

test("export is stable, carries hashes, redacts personal data and records itself", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await db.auditEvent.create({
    data: { depositRequestId: "dep_2", eventType: "DEPOSIT_CREATED", metadata: { amount: 90 } },
  });
  await sealAuditChain({}, { db });

  const exported = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR", depositRequestId: "dep_1" },
    { db, now: () => new Date("2026-12-07T02:00:00.000Z") },
  );

  assert.equal(exported.format, AUDIT_EXPORT_FORMAT);
  assert.equal(exported.verification.ok, true);
  assert.equal(exported.eventCount, 4);
  assert.equal(exported.truncated, false);
  assert.ok(exported.events.every((event) => event.depositRequestId === "dep_1"));
  assert.deepEqual(
    exported.events.map((event) => event.sequence),
    [1, 2, 3, 4],
  );

  for (const event of exported.events) {
    const stored = rows.find((row) => row.id === event.id)!;
    assert.equal(event.contentHash, computeAuditContentHash(stored));
    assert.equal(
      event.chainHash,
      computeAuditChainHash(event.sequence!, event.prevHash!, event.contentHash!),
    );
  }

  const consent = exported.events[1].metadata as Record<string, unknown>;
  assert.equal(consent.termsVersion, "2026-12-cr-v1");
  assert.equal(consent.ipAddress, AUDIT_REDACTED);
  assert.equal(consent.userAgent, AUDIT_REDACTED);
  assert.equal((exported.events[2].metadata as Record<string, unknown>).recipient, AUDIT_REDACTED);
  assert.equal((exported.events[3].metadata as Record<string, unknown>).contractId, "CCONTRACT");

  const serialized = JSON.stringify(exported);
  for (const leaked of ["ana.perez@example.com", "203.0.113.7", "Mozilla/5.0 Ana"]) {
    assert.equal(serialized.includes(leaked), false, `export leaked ${leaked}`);
  }

  const exportEvent = rows.at(-1)!;
  assert.equal(exportEvent.eventType, AUDIT_EXPORTED_EVENT);
  assert.equal(exportEvent.actorId, "med_1");
  assert.equal(exportEvent.depositRequestId, "dep_1");
  assert.equal((exportEvent.metadata as Record<string, unknown>).eventCount, 4);
  assert.equal(
    (exportEvent.metadata as Record<string, unknown>).headHash,
    exported.verification.headHash,
  );
});

test("export orders events by chain sequence, not createdAt", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });

  // Make sequence order disagree with createdAt order and rebuild the hashes so
  // the chain still verifies; an export ordered by createdAt would reorder it.
  rows[1].createdAt = new Date("2026-12-07T00:00:03.500Z");
  rows[2].createdAt = new Date("2026-12-07T00:00:02.500Z");
  let prevHash = AUDIT_CHAIN_GENESIS_HASH;
  for (const [index, row] of rows.entries()) {
    row.sequence = index + 1;
    row.prevHash = prevHash;
    row.contentHash = computeAuditContentHash(row);
    row.chainHash = computeAuditChainHash(row.sequence, prevHash, row.contentHash);
    prevHash = row.chainHash;
  }

  const exported = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR", depositRequestId: "dep_1" },
    { db, now: () => new Date("2026-12-07T02:00:00.000Z") },
  );
  assert.equal(exported.verification.ok, true);
  assert.deepEqual(
    exported.events.map((event) => event.sequence),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    exported.events.map((event) => event.id),
    rows.slice(0, 4).map((row) => row.id),
  );
});

test("export never includes links beyond the verified head", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });

  // Unsealed rows are not chain links and must not appear in a signed export.
  await db.auditEvent.create({
    data: { depositRequestId: "dep_1", eventType: "STILL_UNSEALED" },
  });
  // Break the last sealed link: verification stops at sequence 3.
  (rows[3].metadata as Record<string, unknown>).fundTxHash = "forged";

  const exported = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR", depositRequestId: "dep_1" },
    { db, now: () => new Date("2026-12-07T02:00:00.000Z") },
  );

  assert.equal(exported.verification.ok, false);
  assert.equal(exported.verification.headSequence, 3);
  assert.equal(exported.eventCount, 3);
  assert.deepEqual(
    exported.events.map((event) => event.sequence),
    [1, 2, 3],
  );
  assert.ok(
    exported.events.every(
      (event) => event.sequence !== null && event.sequence <= exported.verification.headSequence,
    ),
  );
});

test("export does not leak KYC identity data and legal hold blocks the retention purge", async () => {
  const kyc = createInMemoryKycStore();
  kyc.seedDeposit({
    id: "dep_1",
    guestId: "guest_1",
    guestEmail: "guest@example.com",
    notes: null,
  });
  const document = "1-2345-6789";

  const submitted = await submitKycDocument(
    {
      actorId: "guest_1",
      actorRole: "GUEST",
      actorEmail: "guest@example.com",
      depositRequestId: "dep_1",
      documentType: "NATIONAL_ID",
      documentId: document,
    },
    { db: kyc },
  );
  const customerId = submitted.customer.id;
  await setKycLegalHold(
    {
      customerId,
      actorId: "med_1",
      actorRole: "ADMIN_MEDIATOR",
      legalHold: true,
      reason: "Demanda de Ana Pérez, expediente 26-000123",
    },
    { db: kyc },
  );

  const purge = await applyKycRetention({ now: new Date("2035-01-01T00:00:00.000Z") }, { db: kyc });
  assert.equal(purge.erased, 0);
  assert.equal(purge.held, 1);
  await assert.rejects(
    () =>
      eraseKycRecord({ customerId, actorId: "med_1", actorRole: "ADMIN_MEDIATOR" }, { db: kyc }),
    (error: unknown) => error instanceof KycError && error.status === 409,
  );
  const stored = kyc.customers.get(customerId)!;
  assert.equal(stored.erasedAt, null);
  assert.notEqual(stored.documentIdCiphertext, null);

  // Replay the KYC flow's audit events into the chain store and export them.
  const { db } = createAuditStore();
  for (const event of kyc.audits) {
    await db.auditEvent.create({ data: { ...event } });
  }
  await sealAuditChain({}, { db });
  const exported = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
    { db },
  );
  assert.equal(exported.verification.ok, true);
  assert.ok(exported.events.some((event) => event.eventType === "KYC_LEGAL_HOLD_SET"));

  const serialized = JSON.stringify(exported);
  for (const leaked of [
    document,
    "123456789",
    "guest@example.com",
    "Ana Pérez",
    stored.documentIdHash!,
    stored.documentIdCiphertext!,
  ]) {
    assert.equal(serialized.includes(leaked), false, `export leaked ${leaked}`);
  }
});

test("metadata redaction keeps operational fields and nested structure", () => {
  assert.deepEqual(
    redactAuditMetadata({
      claimDisputeId: "cd_1",
      claimedAmount: 40,
      reason: "Dañó el sofá de Juan",
      payer: { guestEmail: "x@y.cr", phone: "8888-8888", walletAddress: "GABC" },
      evidenceFileIds: ["ev_1"],
      note: null,
    }),
    {
      claimDisputeId: "cd_1",
      claimedAmount: 40,
      reason: AUDIT_REDACTED,
      payer: { guestEmail: AUDIT_REDACTED, phone: AUDIT_REDACTED, walletAddress: AUDIT_REDACTED },
      evidenceFileIds: ["ev_1"],
      note: null,
    },
  );
  assert.equal(redactAuditMetadata(null), null);
});

test("migration makes audit rows append-only and enforces legal hold in Postgres", () => {
  const sql = readFileSync(
    new URL(
      "../prisma/migrations/20261207120000_audit_chain_legal_hold/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(sql, /BEFORE UPDATE OR DELETE ON "AuditEvent"/);
  assert.match(sql, /BEFORE TRUNCATE ON "AuditEvent"/);
  assert.match(sql, /OLD\."sealedAt" IS NOT NULL/);
  assert.match(sql, /BEFORE UPDATE OR DELETE ON "Customer"/);
  assert.match(sql, /"AuditEvent_depositRequestId_fkey".*ON DELETE RESTRICT/);
  assert.doesNotMatch(sql, /"AuditEvent_actorId_fkey"[^;]*ON DELETE SET NULL/);

  // A row inserted with a pre-filled seal would be skipped by the sealer and
  // accepted by verifyAuditChain as a genuine link, so INSERT is guarded too.
  assert.match(
    sql,
    /CREATE TRIGGER "AuditEvent_reject_forged_seal"\s+BEFORE INSERT ON "AuditEvent"\s+FOR EACH ROW EXECUTE FUNCTION "audit_event_append_only"\(\);/,
  );
  for (const column of ["sequence", "prevHash", "contentHash", "chainHash", "sealedAt"]) {
    assert.match(sql, new RegExp(`NEW\\."${column}" IS NOT NULL`));
  }

  // The one-time seal must fill every seal column; a bare sealedAt update would
  // otherwise remove the event from sealing forever.
  for (const column of ["sequence", "prevHash", "contentHash", "chainHash", "sealedAt"]) {
    assert.match(sql, new RegExp(`NEW\\."${column}" IS NULL`));
  }

  // A legal hold freezes identity: replacing any identity column, not only
  // clearing it, must be rejected.
  for (const column of [
    "userId",
    "email",
    "documentType",
    "documentIdCiphertext",
    "documentIdHash",
    "documentIdLast4",
  ]) {
    assert.match(sql, new RegExp(`NEW\\."${column}" IS DISTINCT FROM OLD\\."${column}"`));
  }
  assert.match(sql, /under legal hold and identity data cannot be changed/);
  assert.match(sql, /under legal hold and cannot be erased/);

  // TRUNCATE Customer must fail while any row is under legal hold.
  assert.match(
    sql,
    /CREATE TRIGGER "Customer_legal_hold_no_truncate"\s+BEFORE TRUNCATE ON "Customer"\s+FOR EACH STATEMENT EXECUTE FUNCTION "customer_legal_hold_guard"\(\);/,
  );
  assert.match(sql, /EXISTS \(SELECT 1 FROM "Customer" WHERE "legalHold"\)/);
  assert.match(sql, /Customer rows under legal hold cannot be truncated/);
});

test("export is Ed25519-signed; default verification trusts only the app key", async () => {
  const { db } = createAuditStore();
  await seedLifecycle(db);
  await sealAuditChain({}, { db });
  const appKey = "1f".repeat(32);
  const otherKey = "2e".repeat(32);
  const env = {
    NODE_ENV: "production",
    AUDIT_EXPORT_SIGNING_KEY: appKey,
  } as NodeJS.ProcessEnv;
  const exported = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
    { db, env },
  );

  assert.equal(exported.signature.algorithm, "Ed25519");
  assert.equal(exported.signature.mode, "configured");
  // Counsel receives a JSON file: verification must survive serialization.
  const received = JSON.parse(JSON.stringify(exported, null, 2));
  // No pin: the app's configured key is the trust anchor.
  assert.equal(
    withAuditSigningKey(appKey, () => verifyAuditExportSignature(received)),
    true,
  );
  assert.equal(verifyAuditExportSignature(received, exported.signature.publicKey), true);

  const tampered = structuredClone(received);
  tampered.events[3].eventType = "ESCROW_REFUNDED";
  assert.equal(
    withAuditSigningKey(appKey, () => verifyAuditExportSignature(tampered)),
    false,
  );

  const dropped = structuredClone(received);
  dropped.events.splice(1, 1);
  dropped.eventCount = 3;
  assert.equal(
    withAuditSigningKey(appKey, () => verifyAuditExportSignature(dropped)),
    false,
  );

  // A file signed by any other key is rejected by default, even if the file
  // carries its own valid public key. An explicit pin accepts it.
  const otherSigned = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
    {
      db,
      env: { NODE_ENV: "production", AUDIT_EXPORT_SIGNING_KEY: otherKey } as NodeJS.ProcessEnv,
    },
  );
  assert.notEqual(otherSigned.signature.publicKey, exported.signature.publicKey);
  assert.equal(
    withAuditSigningKey(appKey, () => verifyAuditExportSignature(otherSigned)),
    false,
  );
  assert.equal(verifyAuditExportSignature(otherSigned, otherSigned.signature.publicKey), true);

  // Claiming the app's public key while carrying another key's signature fails.
  const forged = structuredClone(otherSigned);
  forged.signature.publicKey = exported.signature.publicKey;
  forged.signature.keyId = exported.signature.keyId;
  assert.equal(
    withAuditSigningKey(appKey, () => verifyAuditExportSignature(forged)),
    false,
  );

  const devSigned = await exportAuditTrail(
    { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
    { db, env: { NODE_ENV: "test" } as NodeJS.ProcessEnv },
  );
  assert.equal(devSigned.signature.mode, "development");
  assert.equal(
    withAuditSigningKey(undefined, () => verifyAuditExportSignature(devSigned)),
    true,
  );
  assert.equal(verifyAuditExportSignature(devSigned, exported.signature.publicKey), false);

  // Malformed signatures are false, never an exception.
  const malformedKey = structuredClone(received);
  malformedKey.signature.publicKey = "not-a-der-public-key";
  assert.equal(verifyAuditExportSignature(malformedKey, "not-a-der-public-key"), false);

  const malformedValue = structuredClone(received);
  malformedValue.signature.value = "@@@not-base64@@@";
  assert.equal(verifyAuditExportSignature(malformedValue, exported.signature.publicKey), false);

  const emptyValue = structuredClone(received);
  emptyValue.signature.value = "";
  assert.equal(verifyAuditExportSignature(emptyValue, exported.signature.publicKey), false);

  const wrongAlgorithm = structuredClone(received);
  wrongAlgorithm.signature.algorithm = "RSA" as "Ed25519";
  assert.equal(verifyAuditExportSignature(wrongAlgorithm, exported.signature.publicKey), false);

  const missingSignature = { ...received } as Record<string, unknown>;
  delete missingSignature.signature;
  assert.equal(verifyAuditExportSignature(missingSignature as unknown as typeof received), false);
});

test("signing key fails closed outside explicit development/test environments", () => {
  for (const env of [
    {},
    { APP_ENV: "" },
    { APP_ENV: "production" },
    { APP_ENV: " Production " },
    { APP_ENV: "prod" },
    { NODE_ENV: "production" },
    { APP_ENV: "", NODE_ENV: "production" },
    { APP_ENV: "productionn", NODE_ENV: "production" },
    { APP_ENV: "staging" },
  ] as NodeJS.ProcessEnv[]) {
    assert.throws(
      () => getAuditExportSigningKey(env),
      /AUDIT_EXPORT_SIGNING_KEY environment variable is required in production/,
      `expected ${JSON.stringify(env)} to require a configured key`,
    );
  }

  for (const env of [
    { NODE_ENV: "test" },
    { NODE_ENV: "development" },
    { APP_ENV: "development" },
    { APP_ENV: " LOCAL " },
  ] as NodeJS.ProcessEnv[]) {
    assert.equal(getAuditExportSigningKey(env).mode, "development", JSON.stringify(env));
  }

  const configured = getAuditExportSigningKey({
    NODE_ENV: "production",
    APP_ENV: "production",
    AUDIT_EXPORT_SIGNING_KEY: "1f".repeat(32),
  } as NodeJS.ProcessEnv);
  assert.equal(configured.mode, "configured");
});

test("export fails closed in production without a signing key and records nothing", async () => {
  const { db, rows } = createAuditStore();
  await seedLifecycle(db);
  const before = rows.length;
  for (const key of [undefined, "replace-with-64-hex-character-ed25519-seed"]) {
    await assert.rejects(
      () =>
        exportAuditTrail(
          { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
          {
            db,
            env: { NODE_ENV: "production", AUDIT_EXPORT_SIGNING_KEY: key } as NodeJS.ProcessEnv,
          },
        ),
      /AUDIT_EXPORT_SIGNING_KEY environment variable is required in production/,
    );
  }
  await assert.rejects(
    () =>
      exportAuditTrail(
        { actorId: "med_1", actorRole: "ADMIN_MEDIATOR" },
        { db, env: { NODE_ENV: "test", AUDIT_EXPORT_SIGNING_KEY: "not-hex" } as NodeJS.ProcessEnv },
      ),
    /must be 64 hex characters/,
  );
  assert.equal(rows.length, before);
});

test("migration forbids physical deletes and cascades for retained records", () => {
  const sql = readFileSync(
    new URL(
      "../prisma/migrations/20261207130000_evidence_retention_no_physical_delete/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const table of [
    "DepositRequest",
    "EscrowRecord",
    "ClaimDispute",
    "DepositHold",
    "EvidenceFile",
  ]) {
    assert.match(sql, new RegExp(`BEFORE DELETE ON "${table}"`));
    assert.match(sql, new RegExp(`BEFORE TRUNCATE ON "${table}"`));
  }
  assert.doesNotMatch(sql, /ON DELETE CASCADE/);
  assert.match(sql, /BEFORE UPDATE ON "EvidenceFile"/);
  const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  assert.doesNotMatch(
    schema,
    /depositRequest\s+DepositRequest\??\s+@relation\([^)]*onDelete: Cascade/,
  );
});
