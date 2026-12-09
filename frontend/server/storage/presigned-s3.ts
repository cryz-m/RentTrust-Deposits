import { createHmac, createHash, randomUUID } from "node:crypto";
import { canActorAccessCase } from "../auth/case-access.ts";
import { getSessionFromRequest } from "../auth/session.ts";

export const ALLOWED_EVIDENCE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const EVIDENCE_STAGES = ["ARRIVAL_2H", "CHECKOUT_CLAIM", "DISPUTE_RESPONSE"] as const;
export const ACTOR_ROLES = ["GUEST", "HOST", "ADMIN_MEDIATOR"] as const;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 10_485_760;

export type AllowedEvidenceMimeType = (typeof ALLOWED_EVIDENCE_MIME_TYPES)[number];
export type EvidenceStage = (typeof EVIDENCE_STAGES)[number];
export type ActorRole = (typeof ACTOR_ROLES)[number];
export type EvidenceActor = { id: string; role: ActorRole; email?: string | null };
export type StorageConfig = { endpoint: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string };

export class EvidenceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvidenceValidationError";
  }
}

const MIME_EXT: Record<AllowedEvidenceMimeType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const rfc3986 = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

export function getMaxEvidenceFileSizeBytes(): number {
  const n = Number(process.env.STORAGE_MAX_FILE_SIZE_BYTES);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_FILE_SIZE_BYTES;
}

export function getStorageConfig(): StorageConfig {
  const endpoint = process.env.STORAGE_ENDPOINT?.trim();
  const bucket = process.env.STORAGE_BUCKET?.trim();
  const region = process.env.STORAGE_REGION?.trim() || "auto";
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("Missing required STORAGE_* environment variables.");
  }
  return { endpoint, bucket, region, accessKeyId, secretAccessKey };
}

export function validateEvidenceUploadInput(input: Record<string, unknown>, maxBytes = getMaxEvidenceFileSizeBytes()) {
  const depositRequestId = typeof input.depositRequestId === "string" ? input.depositRequestId.trim() : "";
  if (!depositRequestId) throw new EvidenceValidationError("depositRequestId is required.");
  const stage = input.stage;
  if (typeof stage !== "string" || !EVIDENCE_STAGES.includes(stage as EvidenceStage)) {
    throw new EvidenceValidationError("Invalid evidence stage.");
  }
  const mimeType = input.mimeType;
  if (typeof mimeType !== "string" || !ALLOWED_EVIDENCE_MIME_TYPES.includes(mimeType as AllowedEvidenceMimeType)) {
    throw new EvidenceValidationError("Unsupported evidence MIME type.");
  }
  const sizeBytes = input.sizeBytes;
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
    throw new EvidenceValidationError(`File size must be between 1 and ${maxBytes} bytes.`);
  }
  const sha256Hash = typeof input.sha256Hash === "string" ? input.sha256Hash.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(sha256Hash)) {
    throw new EvidenceValidationError("sha256Hash must be a 64-character hex string.");
  }
  return { depositRequestId, stage: stage as EvidenceStage, mimeType: mimeType as AllowedEvidenceMimeType, sizeBytes, sha256Hash };
}

export function buildEvidenceStorageKey(p: { depositRequestId: string; stage: EvidenceStage; mimeType: AllowedEvidenceMimeType; sha256Hash: string }): string {
  const safeId = p.depositRequestId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new EvidenceValidationError("Invalid depositRequestId.");
  return `deposits/${safeId}/evidence/${p.stage.toLowerCase()}/${randomUUID()}-${p.sha256Hash.slice(0, 12)}.${MIME_EXT[p.mimeType]}`;
}

export function createPresignedStorageUrl(p: {
  method: "PUT" | "GET";
  key: string;
  expiresInSeconds?: number;
  now?: Date;
  config?: StorageConfig;
  signedHeaders?: Record<string, string>;
}): string {
  const cfg = p.config ?? getStorageConfig();
  const expires = Math.min(Math.max(p.expiresInSeconds ?? 300, 1), 604_800);
  const amzDate = (p.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const url = new URL(cfg.endpoint);
  const basePath = url.pathname.replace(/\/+$/, "");
  const uri = `${basePath}/${rfc3986(cfg.bucket)}/${p.key.split("/").filter(Boolean).map(rfc3986).join("/")}`;
  const headers = Object.entries({ ...p.signedHeaders, host: url.host })
    .map(([k, v]) => [k.toLowerCase(), v.trim()] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const signedHeaderNames = headers.map(([k]) => k).join(";");
  const query = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", signedHeaderNames],
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`)
    .join("&");
  const canonicalHeaders = headers.map(([k, v]) => `${k}:${v}\n`).join("");
  const canonicalReq = `${p.method}\n${uri}\n${query}\n${canonicalHeaders}\n${signedHeaderNames}\nUNSIGNED-PAYLOAD`;
  const reqHash = createHash("sha256").update(canonicalReq).digest("hex");
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${reqHash}`;
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, dateStamp), cfg.region), "s3"), "aws4_request");
  const sig = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return `${url.origin}${uri}?${query}&X-Amz-Signature=${sig}`;
}

/**
 * Presigned PUT that binds the declared MIME type, size and SHA-256 into the
 * signature. The storage provider rejects any upload whose content type,
 * length or checksum differs, so the object can only ever hold the bytes the
 * client hashed, served with the type the server validated.
 */
export function createPresignedEvidenceUpload(p: {
  key: string;
  mimeType: AllowedEvidenceMimeType;
  sizeBytes: number;
  sha256Hash: string;
  expiresInSeconds?: number;
  now?: Date;
  config?: StorageConfig;
}): { url: string; headers: Record<string, string> } {
  const headers = {
    "content-type": p.mimeType,
    "content-length": String(p.sizeBytes),
    "x-amz-checksum-sha256": Buffer.from(p.sha256Hash, "hex").toString("base64"),
  };
  const url = createPresignedStorageUrl({ method: "PUT", key: p.key, expiresInSeconds: p.expiresInSeconds, now: p.now, config: p.config, signedHeaders: headers });
  return { url, headers };
}

export type EvidenceVerificationFailureReason =
  | "OBJECT_NOT_FOUND"
  | "SIZE_MISMATCH"
  | "HASH_MISMATCH"
  | "STORAGE_ERROR";

export type EvidenceVerification =
  | { ok: true; actualSha256: string; actualSize: number }
  | {
      ok: false;
      reason: EvidenceVerificationFailureReason;
      actualSha256?: string;
      actualSize?: number;
    };

export const DEFAULT_EVIDENCE_FETCH_TIMEOUT_MS = 15_000;

/**
 * Downloads the stored object and recomputes its size and SHA-256 server-side.
 * Only a real 404 is treated as a missing object (still uploading); any other
 * failure to read the object is a storage error, never a hash mismatch.
 */
export async function verifyStoredEvidence(
  record: { storageKey: string; sizeBytes: number; sha256Hash: string },
  deps: { fetchFn?: typeof fetch; config?: StorageConfig; timeoutMs?: number } = {},
): Promise<EvidenceVerification> {
  const readUrl = createPresignedStorageUrl({
    method: "GET",
    key: record.storageKey,
    expiresInSeconds: 60,
    config: deps.config,
  });
  const timeoutMs =
    deps.timeoutMs !== undefined && deps.timeoutMs > 0
      ? deps.timeoutMs
      : DEFAULT_EVIDENCE_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await (deps.fetchFn ?? fetch)(readUrl, { signal: controller.signal });
    if (res.status === 404) return { ok: false, reason: "OBJECT_NOT_FOUND" };
    // 401/403/5xx and misconfiguration leave the object's integrity unknown;
    // return STORAGE_ERROR so the caller returns 503 and leaves the upload retryable.
    if (!res.ok) return { ok: false, reason: "STORAGE_ERROR" };
    const bytes = Buffer.from(await res.arrayBuffer());
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    const actualSize = bytes.length;
    if (actualSize !== record.sizeBytes)
      return { ok: false, reason: "SIZE_MISMATCH", actualSha256, actualSize };
    if (actualSha256 !== record.sha256Hash.toLowerCase())
      return { ok: false, reason: "HASH_MISMATCH", actualSha256, actualSize };
    return { ok: true, actualSha256, actualSize };
  } catch {
    return { ok: false, reason: "STORAGE_ERROR" };
  } finally {
    clearTimeout(timer);
  }
}

export function getEvidenceActor(request: Request): EvidenceActor | null {
  const session = getSessionFromRequest(request);
  // Only a signed session identifies the actor. Unsigned identity headers are never trusted.
  return session ? { id: session.userId, role: session.role, email: session.email } : null;
}

export function canActorAccessDeposit(
  actor: EvidenceActor,
  deposit: { hostId: string; guestId: string | null; guestEmail: string; assignedMediatorId?: string | null },
): boolean {
  return canActorAccessCase(actor, deposit);
}

export interface EvidenceConfirmRow {
  id: string;
  depositRequestId: string;
  uploaderId: string;
  stage: string;
  storageKey: string;
  sizeBytes: number;
  sha256Hash: string;
  verifiedAt: Date | null;
  verificationFailedAt: Date | null;
}

export interface EvidenceConfirmStore {
  evidenceFile: {
    findUnique(args: { where: { id: string } }): Promise<EvidenceConfirmRow | null>;
    updateMany(args: {
      where: { id: string; verifiedAt: null; verificationFailedAt?: null };
      data: { verifiedAt: Date } | { verificationFailedAt: Date; verificationFailureReason: string };
    }): Promise<{ count: number }>;
    update?(args: {
      where: { id: string };
      data: { verifiedAt: Date } | { verificationFailedAt: Date; verificationFailureReason: string };
    }): Promise<unknown>;
  };
  auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
}

export interface EvidenceConfirmDeps {
  db?: EvidenceConfirmStore & {
    $transaction?<T>(fn: (tx: EvidenceConfirmStore) => Promise<T>): Promise<T>;
  };
  verify?: (record: EvidenceConfirmRow) => Promise<EvidenceVerification>;
  now?: () => Date;
}

export type EvidenceConfirmResult =
  | { status: 200; evidenceId: string; verifiedAt: Date }
  | {
      status: 403 | 404 | 422 | 503;
      error: string;
      reason?: EvidenceVerificationFailureReason;
    };

/**
 * Called by the uploader after the presigned PUT. The server downloads the
 * stored object and recomputes size + SHA-256; only then is the evidence
 * usable. A mismatch is recorded on the row and in the audit trail. The row is
 * never deleted: it documents the failed attempt and can no longer be
 * verified, so a tampered object cannot back a claim.
 */
export async function confirmEvidenceUpload(
  input: { evidenceId: string; actorId: string; actorRole: ActorRole },
  deps: EvidenceConfirmDeps = {},
): Promise<EvidenceConfirmResult> {
  const db = deps.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<EvidenceConfirmDeps["db"]>);
  const evidence = await db.evidenceFile.findUnique({ where: { id: input.evidenceId } });
  if (!evidence) return { status: 404, error: "Evidence file not found." };
  if (evidence.uploaderId !== input.actorId) return { status: 403, error: "Forbidden." };
  if (evidence.verifiedAt) return { status: 200, evidenceId: evidence.id, verifiedAt: evidence.verifiedAt };
  if (evidence.verificationFailedAt) {
    return { status: 422, error: "Stored evidence does not match the declared file." };
  }

  const result = await (deps.verify ?? verifyStoredEvidence)(evidence);
  const now = deps.now?.() ?? new Date();
  if (!result.ok) {
    // A missing object may still be uploading and a storage error is transient:
    // both leave the row untouched so the uploader can retry. Only a hash or
    // size mismatch is final.
    if (result.reason === "OBJECT_NOT_FOUND") {
      return { status: 422, error: "Stored evidence does not match the declared file.", reason: result.reason };
    }
    if (result.reason === "STORAGE_ERROR") {
      return { status: 503, error: "Stored evidence could not be verified. Try again.", reason: result.reason };
    }
    const reason = result.reason;
    const markFailed = async (tx: EvidenceConfirmStore) => {
      // Conditional update: concurrent failure confirms must not violate the
      // DB immutability trigger or emit duplicate audit events.
      const updated = await tx.evidenceFile.updateMany({
        where: { id: evidence.id, verifiedAt: null, verificationFailedAt: null },
        data: { verificationFailedAt: now, verificationFailureReason: reason },
      });
      if (updated.count === 1) {
        await tx.auditEvent.create({
          data: {
            depositRequestId: evidence.depositRequestId,
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: "EVIDENCE_VERIFICATION_FAILED",
            metadata: { evidenceId: evidence.id, stage: evidence.stage, reason, declaredSha256: evidence.sha256Hash, actualSha256: result.actualSha256 ?? null },
          },
        });
      }
    };
    await (db.$transaction ? db.$transaction(markFailed) : markFailed(db));
    return { status: 422, error: "Stored evidence does not match the declared file.", reason };
  }

  const confirmVerified = async (tx: EvidenceConfirmStore): Promise<EvidenceConfirmResult> => {
    // Conditional update: concurrent confirms (and the DB immutability trigger)
    // must not write verifiedAt twice or emit a duplicate audit event.
    const updated = await tx.evidenceFile.updateMany({
      where: { id: evidence.id, verifiedAt: null, verificationFailedAt: null },
      data: { verifiedAt: now },
    });
    if (updated.count === 0) {
      const current = await tx.evidenceFile.findUnique({ where: { id: evidence.id } });
      if (current?.verifiedAt) {
        return { status: 200, evidenceId: current.id, verifiedAt: current.verifiedAt };
      }
      return { status: 422, error: "Stored evidence does not match the declared file." };
    }
    await tx.auditEvent.create({
      data: {
        depositRequestId: evidence.depositRequestId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        eventType: "EVIDENCE_VERIFIED",
        metadata: { evidenceId: evidence.id, stage: evidence.stage, sha256: result.actualSha256, sizeBytes: result.actualSize },
      },
    });
    return { status: 200, evidenceId: evidence.id, verifiedAt: now };
  };
  return db.$transaction ? db.$transaction(confirmVerified) : confirmVerified(db);
}
