import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";

export const KYC_ENCRYPTION_KEY_ENV = "KYC_ENCRYPTION_KEY";
export const KYC_ENCRYPTION_ALGORITHM = "aes-256-gcm";
export const KYC_CIPHERTEXT_VERSION = "v1";
export const KYC_DOCUMENT_TYPES = ["NATIONAL_ID", "PASSPORT", "RESIDENCY_CARD", "OTHER"] as const;

export type KycDocumentType = (typeof KYC_DOCUMENT_TYPES)[number];

const CIPHERTEXT_AAD = Buffer.from("renttrust:kyc:document-id:v1", "utf8");
const HASH_CONTEXT = "renttrust:kyc:document-id-hash:v1";
const DEV_FALLBACK_SECRET = "renttrust-dev-kyc-encryption-key-change-me";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class KycCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KycCryptoError";
  }
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return value.startsWith("replace-with-") || value.includes("placeholder");
}

function parseKeyMaterial(raw: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");

  const base64 = Buffer.from(raw, "base64");
  if (base64.length === KEY_BYTES && base64.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")) {
    return base64;
  }

  // Accept passphrases and derive a stable 32-byte key. Operators should prefer 64 hex chars.
  return createHash("sha256").update(raw, "utf8").digest();
}

/**
 * Loads the AES-256-GCM master key from `KYC_ENCRYPTION_KEY`.
 * Like SESSION_SECRET, placeholder values fall back to a deterministic development key and
 * throw in production so KYC PII can never be silently encrypted with a known key in prod.
 */
export function getKycEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env[KYC_ENCRYPTION_KEY_ENV]?.trim();
  if (!raw || isPlaceholder(raw)) {
    if (env.NODE_ENV === "production") {
      throw new KycCryptoError(`${KYC_ENCRYPTION_KEY_ENV} environment variable is required in production.`);
    }
    return createHash("sha256").update(DEV_FALLBACK_SECRET, "utf8").digest();
  }
  const key = parseKeyMaterial(raw);
  if (key.length !== KEY_BYTES) throw new KycCryptoError(`${KYC_ENCRYPTION_KEY_ENV} must resolve to 32 bytes.`);
  return key;
}

function getDocumentHashKey(key: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), HASH_CONTEXT, KEY_BYTES));
}

/** Normalizes a document identifier before validation, hashing, and encryption. */
export function normalizeKycDocumentId(value: string): string {
  return value.normalize("NFKC").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidKycDocumentId(normalized: string): boolean {
  return /^[A-Z0-9]{5,32}$/.test(normalized);
}

export function getKycDocumentLast4(normalized: string): string {
  return normalized.slice(-4);
}

export function maskKycDocumentId(last4: string | null | undefined): string | null {
  return last4 ? `****${last4}` : null;
}

export function encryptKycDocumentId(documentId: string, key: Buffer = getKycEncryptionKey()): string {
  if (key.length !== KEY_BYTES) throw new KycCryptoError("KYC encryption key must be 32 bytes.");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(KYC_ENCRYPTION_ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(CIPHERTEXT_AAD);
  const ciphertext = Buffer.concat([cipher.update(documentId, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [KYC_CIPHERTEXT_VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptKycDocumentId(payload: string, key: Buffer = getKycEncryptionKey()): string {
  if (key.length !== KEY_BYTES) throw new KycCryptoError("KYC encryption key must be 32 bytes.");
  const [version, ivEncoded, tagEncoded, ciphertextEncoded, extra] = payload.split(".");
  if (version !== KYC_CIPHERTEXT_VERSION || !ivEncoded || !tagEncoded || !ciphertextEncoded || extra !== undefined) {
    throw new KycCryptoError("Unsupported or malformed KYC ciphertext.");
  }
  try {
    const iv = Buffer.from(ivEncoded, "base64url");
    const tag = Buffer.from(tagEncoded, "base64url");
    const ciphertext = Buffer.from(ciphertextEncoded, "base64url");
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
      throw new KycCryptoError("Unsupported or malformed KYC ciphertext.");
    }
    const decipher = createDecipheriv(KYC_ENCRYPTION_ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(CIPHERTEXT_AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error instanceof KycCryptoError) throw error;
    throw new KycCryptoError("KYC ciphertext failed authentication.");
  }
}

/** Keyed hash used only for duplicate detection; it is not reversible like the ciphertext. */
export function hashKycDocumentId(normalizedDocumentId: string, key: Buffer = getKycEncryptionKey()): string {
  return createHmac("sha256", getDocumentHashKey(key)).update(normalizedDocumentId, "utf8").digest("hex");
}
