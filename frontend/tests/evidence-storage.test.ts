import assert from "node:assert/strict";
import test from "node:test";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  EvidenceValidationError,
  buildEvidenceStorageKey,
  canActorAccessDeposit,
  createPresignedStorageUrl,
  getEvidenceActor,
  validateEvidenceUploadInput,
} from "../server/storage/presigned-s3.ts";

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

test("getEvidenceActor and canActorAccessDeposit enforce role and ownership", () => {
  const dep = { hostId: "host_1", guestId: "guest_1", guestEmail: "guest@example.com" };
  assert.equal(canActorAccessDeposit({ id: "host_1", role: "HOST" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "host_2", role: "HOST" }, dep), false);
  assert.equal(canActorAccessDeposit({ id: "guest_1", role: "GUEST" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "guest_x", role: "GUEST", email: "GUEST@example.com" }, dep), true);
  assert.equal(canActorAccessDeposit({ id: "guest_2", role: "GUEST" }, dep), false);
  assert.equal(canActorAccessDeposit({ id: "med_1", role: "ADMIN_MEDIATOR" }, dep), true);
  const req = new Request("http://localhost/api/evidence/upload-url", { headers: { "x-actor-id": "host_1", "x-actor-role": "HOST" } });
  assert.deepEqual(getEvidenceActor(req), { id: "host_1", role: "HOST", email: null });
  assert.equal(getEvidenceActor(new Request("http://localhost/api/evidence/upload-url")), null);
});
