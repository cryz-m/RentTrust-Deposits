import assert from "node:assert/strict";
import test from "node:test";
import { SESSION_COOKIE_NAME, signSessionToken } from "../server/auth/session.ts";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  EvidenceValidationError,
  buildEvidenceStorageKey,
  canActorAccessDeposit,
  confirmEvidenceUpload,
  createPresignedStorageUrl,
  createPresignedEvidenceUpload,
  getEvidenceActor,
  validateEvidenceUploadInput,
  verifyStoredEvidence,
  type EvidenceConfirmDeps,
  type EvidenceConfirmRow,
} from "../server/storage/presigned-s3.ts";
import { createHash } from "node:crypto";

const HASH = "a".repeat(64);
const CFG = { endpoint: "https://account.r2.cloudflarestorage.com", bucket: "renttrust-evidences-dev", region: "auto", accessKeyId: "test-access-key", secretAccessKey: "test-secret-key" };

test("validateEvidenceUploadInput accepts allowed MIME types, sizes, stages, and hashes", () => {
  for (const mimeType of ALLOWED_EVIDENCE_MIME_TYPES) {
    const res = validateEvidenceUploadInput({ depositRequestId: "dep_123", stage: "ARRIVAL_2H", mimeType, sizeBytes: 1024, sha256Hash: HASH.toUpperCase() });
    assert.equal(res.mimeType, mimeType);
    assert.equal(res.sha256Hash, HASH);
  }
});

test("validateEvidenceUploadInput rejects invalid MIME, size, stage, and sha256Hash", () => {
  const base = { depositRequestId: "dep_1", stage: "CHECKOUT_CLAIM", mimeType: "image/png", sizeBytes: 500, sha256Hash: HASH };
  assert.throws(() => validateEvidenceUploadInput({ ...base, mimeType: "text/plain" }), EvidenceValidationError);
  assert.throws(() => validateEvidenceUploadInput({ ...base, sizeBytes: 0 }), EvidenceValidationError);
  assert.throws(() => validateEvidenceUploadInput({ ...base, sizeBytes: 10_485_761 }), EvidenceValidationError);
  assert.throws(() => validateEvidenceUploadInput({ ...base, stage: "INVALID" }), EvidenceValidationError);
  assert.throws(() => validateEvidenceUploadInput({ ...base, sha256Hash: "not-a-hash" }), EvidenceValidationError);
});

test("buildEvidenceStorageKey produces deterministic prefix and extension", () => {
  const key = buildEvidenceStorageKey({ depositRequestId: "dep_abc", stage: "DISPUTE_RESPONSE", mimeType: "application/pdf", sha256Hash: HASH });
  assert.match(key, /^deposits\/dep_abc\/evidence\/dispute_response\/[0-9a-f-]+-aaaaaaaaaaaa\.pdf$/);
});

test("createPresignedStorageUrl generates deterministic AWS SigV4 URLs for PUT and GET", () => {
  const now = new Date("2026-12-04T08:00:00.000Z");
  const put1 = createPresignedStorageUrl({ method: "PUT", key: "deposits/dep_1/test.png", expiresInSeconds: 300, now, config: CFG });
  const put2 = createPresignedStorageUrl({ method: "PUT", key: "deposits/dep_1/test.png", expiresInSeconds: 300, now, config: CFG });
  const get1 = createPresignedStorageUrl({ method: "GET", key: "deposits/dep_1/test.png", expiresInSeconds: 300, now, config: CFG });
  assert.equal(put1, put2);
  assert.notEqual(put1, get1);
  const parsed = new URL(put1);
  assert.equal(parsed.pathname, "/renttrust-evidences-dev/deposits/dep_1/test.png");
  assert.equal(parsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
  assert.equal(parsed.searchParams.get("X-Amz-Credential"), "test-access-key/20261204/auto/s3/aws4_request");
  assert.equal(parsed.searchParams.get("X-Amz-Date"), "20261204T080000Z");
  assert.equal(parsed.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(parsed.searchParams.get("X-Amz-SignedHeaders"), "host");
  assert.match(parsed.searchParams.get("X-Amz-Signature") ?? "", /^[a-f0-9]{64}$/);
});

test("getEvidenceActor trusts only signed session cookies and ignores x-actor-* headers", () => {
  const spoofed = new Request("http://localhost/api/evidence/upload-url", {
    headers: { "x-actor-id": "host_1", "x-actor-role": "HOST", "x-actor-email": "host@example.com" },
  });
  assert.equal(getEvidenceActor(spoofed), null);

  const token = signSessionToken({ userId: "guest_2", email: "guest@example.com", role: "GUEST" });
  const authenticated = new Request("http://localhost/api/evidence/upload-url", {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`, "x-actor-id": "host_1", "x-actor-role": "HOST" },
  });
  assert.deepEqual(getEvidenceActor(authenticated), { id: "guest_2", role: "GUEST", email: "guest@example.com" });
  assert.equal(getEvidenceActor(new Request("http://localhost/api/evidence/upload-url")), null);
});

test("canActorAccessDeposit enforces role, ownership, and admin assignment", () => {
  const dep = { hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com", assignedMediatorId: "med_1" };
  assert.equal(canActorAccessDeposit({ id: "host_1", role: "HOST" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "host_2", role: "HOST" }, dep), false);
  assert.equal(canActorAccessDeposit({ id: "guest_1", role: "GUEST" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "guest_x", role: "GUEST", email: "GUEST@example.com" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "guest_2", role: "GUEST" }, dep), false);
  assert.equal(canActorAccessDeposit({ id: "med_1", role: "ADMIN_MEDIATOR" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "med_2", role: "ADMIN_MEDIATOR" }, dep), false);
  assert.equal(canActorAccessDeposit({ id: "med_1", role: "ADMIN_MEDIATOR" }, { ...dep, assignedMediatorId: null }), false);
});

test("getEvidenceActor ignores spoofed x-actor-* headers without a signed session", () => {
  for (const role of ["HOST", "GUEST", "ADMIN_MEDIATOR"]) {
    const req = new Request("http://localhost/api/evidence/upload-url", { headers: { "x-actor-id": "attacker", "x-actor-role": role, "x-actor-email": "guest@example.com" } });
    assert.equal(getEvidenceActor(req), null);
  }
});

test("createPresignedEvidenceUpload signs content-type, content-length and sha256 checksum into the PUT", () => {
  const now = new Date("2026-12-04T08:00:00.000Z");
  const upload = createPresignedEvidenceUpload({ key: "deposits/dep_1/test.png", mimeType: "image/png", sizeBytes: 1024, sha256Hash: HASH, now, config: CFG });
  const parsed = new URL(upload.url);
  assert.equal(parsed.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host;x-amz-checksum-sha256");
  assert.equal(upload.headers["content-type"], "image/png");
  assert.equal(upload.headers["content-length"], "1024");
  assert.equal(upload.headers["x-amz-checksum-sha256"], Buffer.from(HASH, "hex").toString("base64"));
  const other = createPresignedEvidenceUpload({ key: "deposits/dep_1/test.png", mimeType: "image/png", sizeBytes: 1024, sha256Hash: "b".repeat(64), now, config: CFG });
  assert.notEqual(parsed.searchParams.get("X-Amz-Signature"), new URL(other.url).searchParams.get("X-Amz-Signature"));
  const otherType = createPresignedEvidenceUpload({ key: "deposits/dep_1/test.png", mimeType: "application/pdf", sizeBytes: 1024, sha256Hash: HASH, now, config: CFG });
  assert.notEqual(parsed.searchParams.get("X-Amz-Signature"), new URL(otherType.url).searchParams.get("X-Amz-Signature"));
});

test("verifyStoredEvidence accepts the exact object and rejects altered or missing objects", async () => {
  const body = Buffer.from("real evidence bytes");
  const sha = createHash("sha256").update(body).digest("hex");
  const serve = (bytes: Buffer | null) => (async () => (bytes ? new Response(new Uint8Array(bytes), { status: 200 }) : new Response("", { status: 404 }))) as typeof fetch;
  const record = { storageKey: "deposits/dep_1/test.png", sizeBytes: body.length, sha256Hash: sha };
  assert.deepEqual(await verifyStoredEvidence(record, { fetchFn: serve(body), config: CFG }), { ok: true, actualSha256: sha, actualSize: body.length });
  const altered = await verifyStoredEvidence(record, { fetchFn: serve(Buffer.from("tampered evidence!!")), config: CFG });
  assert.equal(altered.ok ? null : altered.reason, "HASH_MISMATCH");
  const truncated = await verifyStoredEvidence(record, { fetchFn: serve(Buffer.from("short")), config: CFG });
  assert.equal(truncated.ok ? null : truncated.reason, "SIZE_MISMATCH");
  const missing = await verifyStoredEvidence(record, { fetchFn: serve(null), config: CFG });
  assert.equal(missing.ok ? null : missing.reason, "OBJECT_NOT_FOUND");
});

test("verifyStoredEvidence reports auth, server and timeout failures as storage errors", async () => {
  const record = { storageKey: "deposits/dep_1/test.png", sizeBytes: 5, sha256Hash: "a".repeat(64) };
  const status = (code: number) => (async () => new Response("", { status: code })) as typeof fetch;
  for (const code of [401, 403, 429, 500, 503]) {
    const result = await verifyStoredEvidence(record, { fetchFn: status(code), config: CFG });
    assert.equal(result.ok ? null : result.reason, "STORAGE_ERROR", `status ${code}`);
  }

  const abortable = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as typeof fetch;
  const timedOut = await verifyStoredEvidence(record, { fetchFn: abortable, config: CFG, timeoutMs: 10 });
  assert.equal(timedOut.ok ? null : timedOut.reason, "STORAGE_ERROR");

  const networkError = (async () => {
    throw new Error("connection refused");
  }) as typeof fetch;
  const failed = await verifyStoredEvidence(record, { fetchFn: networkError, config: CFG });
  assert.equal(failed.ok ? null : failed.reason, "STORAGE_ERROR");
});

function createConfirmStore(seed: Partial<EvidenceConfirmRow> = {}) {
  const row: EvidenceConfirmRow = {
    id: "ev_1",
    depositRequestId: "dep_1",
    uploaderId: "guest_1",
    stage: "CHECKOUT_CLAIM",
    storageKey: "deposits/dep_1/evidence/checkout_claim/x.png",
    sizeBytes: 5,
    sha256Hash: "a".repeat(64),
    verifiedAt: null,
    verificationFailedAt: null,
    ...seed,
  };
  const rows = new Map([[row.id, row]]);
  const audits: Array<Record<string, unknown>> = [];
  // No `delete`: a failed confirmation must never remove the row.
  const store = {
    evidenceFile: {
      findUnique: async ({ where }: { where: { id: string } }) => (rows.get(where.id) ? { ...rows.get(where.id)! } : null),
      update: async ({ where, data }: { where: { id: string }; data: Partial<EvidenceConfirmRow> & { verificationFailureReason?: string } }) => {
        const updated = { ...rows.get(where.id)!, ...data };
        rows.set(where.id, updated);
        return updated;
      },
      // Mirrors Prisma's conditional updateMany: 0 rows when already verified or failed.
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; verifiedAt: null; verificationFailedAt?: null };
        data: { verifiedAt: Date } | { verificationFailedAt: Date; verificationFailureReason: string };
      }) => {
        const existing = rows.get(where.id);
        if (!existing || existing.verifiedAt !== null) return { count: 0 };
        if ("verificationFailedAt" in where && existing.verificationFailedAt !== null) return { count: 0 };
        rows.set(where.id, { ...existing, ...data });
        return { count: 1 };
      },
    },
    auditEvent: { create: async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return data; } },
  };
  const db: NonNullable<EvidenceConfirmDeps["db"]> = {
    ...store,
    $transaction: async (fn) => fn(store),
  };
  return { db, rows, audits };
}

const NOW = new Date("2026-12-07T12:00:00.000Z");

test("confirmEvidenceUpload marks a mismatched object as failed, audits it and keeps the row", async () => {
  const store = createConfirmStore();
  let verifyCalls = 0;
  const verify = async () => {
    verifyCalls += 1;
    return { ok: false as const, reason: "HASH_MISMATCH" as const, actualSha256: "b".repeat(64), actualSize: 5 };
  };
  const result = await confirmEvidenceUpload({ evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" }, { db: store.db, verify, now: () => NOW });
  assert.deepEqual(result, { status: 422, error: "Stored evidence does not match the declared file.", reason: "HASH_MISMATCH" });
  const row = store.rows.get("ev_1") as EvidenceConfirmRow & { verificationFailureReason?: string };
  assert.ok(row, "row must not be deleted");
  assert.equal(row.verifiedAt, null);
  assert.equal(row.verificationFailedAt?.toISOString(), NOW.toISOString());
  assert.equal(row.verificationFailureReason, "HASH_MISMATCH");
  assert.equal(store.audits.length, 1);
  assert.equal(store.audits[0].eventType, "EVIDENCE_VERIFICATION_FAILED");
  assert.equal((store.audits[0].metadata as Record<string, unknown>).actualSha256, "b".repeat(64));

  // A failed upload is final: retrying does not re-verify or flip it to verified.
  const retry = await confirmEvidenceUpload({ evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" }, { db: store.db, verify, now: () => NOW });
  assert.equal(retry.status, 422);
  assert.equal(verifyCalls, 1);
});

test("confirmEvidenceUpload leaves a missing object retryable and verifies a matching one", async () => {
  const store = createConfirmStore();
  const missing = await confirmEvidenceUpload(
    { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
    { db: store.db, verify: async () => ({ ok: false, reason: "OBJECT_NOT_FOUND" }), now: () => NOW },
  );
  assert.equal(missing.status, 422);
  assert.equal(store.rows.get("ev_1")?.verificationFailedAt, null);
  assert.equal(store.audits.length, 0);

  const ok = await confirmEvidenceUpload(
    { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
    { db: store.db, verify: async () => ({ ok: true, actualSha256: "a".repeat(64), actualSize: 5 }), now: () => NOW },
  );
  assert.deepEqual(ok, { status: 200, evidenceId: "ev_1", verifiedAt: NOW });
  assert.equal(store.audits[0].eventType, "EVIDENCE_VERIFIED");
  assert.equal((store.audits[0].metadata as Record<string, unknown>).sha256, "a".repeat(64));
});

test("confirmEvidenceUpload only lets the uploader confirm", async () => {
  const store = createConfirmStore();
  const result = await confirmEvidenceUpload({ evidenceId: "ev_1", actorId: "host_1", actorRole: "HOST" }, { db: store.db, verify: async () => { throw new Error("must not verify"); } });
  assert.equal(result.status, 403);
  assert.equal((await confirmEvidenceUpload({ evidenceId: "nope", actorId: "guest_1", actorRole: "GUEST" }, { db: store.db })).status, 404);
});

test("confirmEvidenceUpload treats a storage failure as retryable and leaves the row untouched", async () => {
  const store = createConfirmStore();
  const result = await confirmEvidenceUpload(
    { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
    { db: store.db, verify: async () => ({ ok: false, reason: "STORAGE_ERROR" }), now: () => NOW },
  );

  assert.deepEqual(result, {
    status: 503,
    error: "Stored evidence could not be verified. Try again.",
    reason: "STORAGE_ERROR",
  });
  const row = store.rows.get("ev_1") as EvidenceConfirmRow & { verificationFailureReason?: string };
  assert.equal(row.verificationFailedAt, null);
  assert.equal(row.verificationFailureReason, undefined);
  assert.equal(store.audits.length, 0);

  const retry = await confirmEvidenceUpload(
    { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
    { db: store.db, verify: async () => ({ ok: true, actualSha256: "a".repeat(64), actualSize: 5 }), now: () => NOW },
  );
  assert.equal(retry.status, 200);
});

test("confirmEvidenceUpload records a failed verification and its audit event atomically", async () => {
  const store = createConfirmStore();
  const snapshot = new Map(store.rows);
  const failingAudit = {
    ...store.db,
    auditEvent: { create: async () => { throw new Error("audit write failed"); } },
    // Minimal rollback: restore rows when the callback throws.
    $transaction: async <T,>(fn: (tx: typeof store.db) => Promise<T>) => {
      try {
        return await fn({ ...store.db, auditEvent: { create: async () => { throw new Error("audit write failed"); } } });
      } catch (error) {
        store.rows.clear();
        for (const [k, v] of snapshot) store.rows.set(k, v);
        throw error;
      }
    },
  };
  await assert.rejects(
    confirmEvidenceUpload(
      { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
      { db: failingAudit, verify: async () => ({ ok: false, reason: "HASH_MISMATCH", actualSha256: "b".repeat(64), actualSize: 5 }), now: () => NOW },
    ),
    /audit write failed/,
  );
  assert.equal(store.rows.get("ev_1")?.verificationFailedAt, null);
});

test("confirmEvidenceUpload is idempotent for concurrent confirmations", async () => {
  const store = createConfirmStore();
  const verify = async () => ({ ok: true as const, actualSha256: "a".repeat(64), actualSize: 5 });
  const [first, second] = await Promise.all([
    confirmEvidenceUpload(
      { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
      { db: store.db, verify, now: () => NOW },
    ),
    confirmEvidenceUpload(
      { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
      { db: store.db, verify, now: () => NOW },
    ),
  ]);

  assert.deepEqual(first, { status: 200, evidenceId: "ev_1", verifiedAt: NOW });
  assert.deepEqual(second, { status: 200, evidenceId: "ev_1", verifiedAt: NOW });
  assert.equal(store.rows.get("ev_1")?.verifiedAt?.toISOString(), NOW.toISOString());
  assert.equal(store.audits.length, 1);
  assert.equal(store.audits[0].eventType, "EVIDENCE_VERIFIED");
});

test("confirmEvidenceUpload handles concurrent verification failures without duplicate audits", async () => {
  const store = createConfirmStore();
  const verify = async () => ({ ok: false as const, reason: "HASH_MISMATCH" as const, actualSha256: "b".repeat(64), actualSize: 5 });
  const [first, second] = await Promise.all([
    confirmEvidenceUpload(
      { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
      { db: store.db, verify, now: () => NOW },
    ),
    confirmEvidenceUpload(
      { evidenceId: "ev_1", actorId: "guest_1", actorRole: "GUEST" },
      { db: store.db, verify, now: () => NOW },
    ),
  ]);

  assert.equal(first.status, 422);
  assert.equal(second.status, 422);
  assert.equal(store.rows.get("ev_1")?.verificationFailedAt?.toISOString(), NOW.toISOString());
  assert.equal(store.audits.length, 1);
  assert.equal(store.audits[0].eventType, "EVIDENCE_VERIFICATION_FAILED");
});
