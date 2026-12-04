import { createHmac, createHash, randomUUID } from "node:crypto";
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

export function createPresignedStorageUrl(p: { method: "PUT" | "GET"; key: string; expiresInSeconds?: number; now?: Date; config?: StorageConfig }): string {
  const cfg = p.config ?? getStorageConfig();
  const expires = Math.min(Math.max(p.expiresInSeconds ?? 300, 1), 604_800);
  const amzDate = (p.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const url = new URL(cfg.endpoint);
  const basePath = url.pathname.replace(/\/+$/, "");
  const uri = `${basePath}/${rfc3986(cfg.bucket)}/${p.key.split("/").filter(Boolean).map(rfc3986).join("/")}`;
  const query = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`)
    .join("&");
  const canonicalReq = `${p.method}\n${uri}\n${query}\nhost:${url.host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const reqHash = createHash("sha256").update(canonicalReq).digest("hex");
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${reqHash}`;
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, dateStamp), cfg.region), "s3"), "aws4_request");
  const sig = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return `${url.origin}${uri}?${query}&X-Amz-Signature=${sig}`;
}

export function getEvidenceActor(request: Request): EvidenceActor | null {
  const session = getSessionFromRequest(request);
  if (session) return { id: session.userId, role: session.role, email: session.email };
  const id = request.headers.get("x-actor-id")?.trim();
  const role = request.headers.get("x-actor-role")?.trim();
  if (!id || !role || !ACTOR_ROLES.includes(role as ActorRole)) return null;
  return { id, role: role as ActorRole, email: request.headers.get("x-actor-email")?.trim() || null };
}

export function canActorAccessDeposit(actor: EvidenceActor, deposit: { hostId: string; guestId: string | null; guestEmail: string }): boolean {
  if (actor.role === "ADMIN_MEDIATOR") return true;
  if (actor.role === "HOST") return deposit.hostId === actor.id;
  return deposit.guestId === actor.id || Boolean(actor.email && deposit.guestEmail.toLowerCase() === actor.email.toLowerCase());
}
