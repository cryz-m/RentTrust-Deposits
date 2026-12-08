/**
 * Tamper-evident audit trail.
 *
 * `AuditEvent` rows are written by many services through plain
 * `auditEvent.create`. Instead of changing every writer, a sealing job appends
 * unsealed rows to a SHA-256 hash chain:
 *
 *   contentHash = sha256(canonicalJson(event content))
 *   chainHash   = sha256(`${sequence}:${prevHash}:${contentHash}`)
 *
 * A database trigger (migration 20261207120000_audit_chain_legal_hold) rejects
 * DELETE/TRUNCATE and any UPDATE other than the one-time seal, so rows are
 * append-only at the storage layer. `verifyAuditChain` recomputes every hash and
 * reports the first broken link (edited content, removed or reordered rows).
 *
 * `exportAuditTrail` produces the counsel-facing export: stable format, hashes
 * included so the chain can be checked offline, metadata values that can carry
 * personal data redacted, and an Ed25519 signature over the canonical JSON so
 * a third party can prove the file was not altered after it left the platform.
 * Customer/KYC tables are never read.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { logStructured, REDACTED_VALUE, scrubSensitive } from "../observability/logger.ts";
import { recordComplianceAudit, type ComplianceAuditActorRole } from "./audit.ts";
import { isProductionEnvironment } from "./screening.ts";

export const AUDIT_CHAIN_GENESIS_HASH = "0".repeat(64);
export const AUDIT_CHAIN_CONTENT_VERSION = 1;
export const AUDIT_EXPORT_FORMAT = "renttrust.audit-export.v1";
export const AUDIT_EXPORTED_EVENT = "AUDIT_TRAIL_EXPORTED";
export const AUDIT_REDACTED = REDACTED_VALUE;

// Fixed key so concurrent sealing runs serialize on the same advisory lock.
const AUDIT_CHAIN_LOCK_KEY = 78_078_078;
const DEFAULT_SEAL_LIMIT = 500;
const MAX_SEAL_LIMIT = 5_000;
const VERIFY_BATCH_SIZE = 1_000;
const MAX_EXPORT_EVENTS = 10_000;

export interface AuditEventRow {
  id: string;
  depositRequestId: string | null;
  actorId: string | null;
  actorRole: string | null;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  metadata: unknown;
  createdAt: Date;
  sequence: number | null;
  prevHash: string | null;
  contentHash: string | null;
  chainHash: string | null;
  sealedAt: Date | null;
}

export interface AuditChainSeal {
  sequence: number;
  prevHash: string;
  contentHash: string;
  chainHash: string;
  sealedAt: Date;
}

export interface AuditChainStore {
  auditEvent: {
    findFirst(args: {
      where: { sequence: { not: null } };
      orderBy: { sequence: "desc" };
    }): Promise<AuditEventRow | null>;
    findMany(args: {
      where: Record<string, unknown>;
      orderBy: Record<string, "asc" | "desc"> | Array<Record<string, "asc" | "desc">>;
      take?: number;
    }): Promise<AuditEventRow[]>;
    count(args: { where: Record<string, unknown> }): Promise<number>;
    update(args: { where: { id: string }; data: AuditChainSeal }): Promise<unknown>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export interface AuditChainDb extends AuditChainStore {
  $transaction?<T>(
    fn: (
      tx: AuditChainStore & {
        $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
      },
    ) => Promise<T>,
    options?: { timeout?: number; maxWait?: number },
  ): Promise<T>;
}

export interface AuditChainDeps {
  db?: AuditChainDb;
  now?: () => Date;
}

async function getDb(deps?: AuditChainDeps): Promise<AuditChainDb> {
  if (deps?.db) return deps.db;
  return (await import("@/server/db")).prisma as unknown as AuditChainDb;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function toCanonicalValue(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toCanonicalValue);
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) sorted[key] = toCanonicalValue(record[key]);
    }
    return sorted;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

/** Deterministic JSON: sorted keys, ISO dates, undefined dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(toCanonicalValue(value));
}

type AuditEventContent = Pick<
  AuditEventRow,
  | "id"
  | "depositRequestId"
  | "actorId"
  | "actorRole"
  | "eventType"
  | "fromStatus"
  | "toStatus"
  | "metadata"
  | "createdAt"
>;

export function computeAuditContentHash(event: AuditEventContent): string {
  return sha256Hex(
    canonicalJson({
      v: AUDIT_CHAIN_CONTENT_VERSION,
      id: event.id,
      createdAt: event.createdAt,
      depositRequestId: event.depositRequestId ?? null,
      actorId: event.actorId ?? null,
      actorRole: event.actorRole ?? null,
      eventType: event.eventType,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      metadata: event.metadata ?? null,
    }),
  );
}

export function computeAuditChainHash(
  sequence: number,
  prevHash: string,
  contentHash: string,
): string {
  return sha256Hex(`${sequence}:${prevHash}:${contentHash}`);
}

export interface SealAuditChainResult {
  sealed: number;
  headSequence: number;
  headHash: string;
}

async function sealWith(
  store: AuditChainStore,
  limit: number,
  now: Date,
): Promise<SealAuditChainResult> {
  const head = await store.auditEvent.findFirst({
    where: { sequence: { not: null } },
    orderBy: { sequence: "desc" },
  });
  let sequence = head?.sequence ?? 0;
  let prevHash = head?.chainHash ?? AUDIT_CHAIN_GENESIS_HASH;

  const pending = await store.auditEvent.findMany({
    where: { sealedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
  });

  for (const event of pending) {
    sequence += 1;
    const contentHash = computeAuditContentHash(event);
    const chainHash = computeAuditChainHash(sequence, prevHash, contentHash);
    await store.auditEvent.update({
      where: { id: event.id },
      data: { sequence, prevHash, contentHash, chainHash, sealedAt: now },
    });
    prevHash = chainHash;
  }

  return { sealed: pending.length, headSequence: sequence, headHash: prevHash };
}

/**
 * Appends unsealed audit events to the hash chain in (createdAt, id) order.
 * In Postgres the run holds a transaction-scoped advisory lock so two cron
 * invocations cannot assign the same sequence.
 */
export async function sealAuditChain(
  input: { limit?: number } = {},
  deps?: AuditChainDeps,
): Promise<SealAuditChainResult> {
  const db = await getDb(deps);
  const now = deps?.now?.() ?? new Date();
  const limit =
    Number.isInteger(input.limit) && input.limit! > 0
      ? Math.min(input.limit!, MAX_SEAL_LIMIT)
      : DEFAULT_SEAL_LIMIT;

  if (!db.$transaction) return sealWith(db, limit, now);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_KEY})`;
      return sealWith(tx, limit, now);
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

export type AuditChainFailureReason =
  "SEQUENCE_GAP" | "PREV_HASH_MISMATCH" | "CONTENT_HASH_MISMATCH" | "CHAIN_HASH_MISMATCH";

export interface AuditChainVerification {
  ok: boolean;
  checked: number;
  headSequence: number;
  headHash: string;
  unsealed: number;
  failure: { sequence: number; eventId: string; reason: AuditChainFailureReason } | null;
}

/** Recomputes the whole chain from genesis and stops at the first broken link. */
export async function verifyAuditChain(deps?: AuditChainDeps): Promise<AuditChainVerification> {
  const db = await getDb(deps);
  let expectedSequence = 1;
  let prevHash = AUDIT_CHAIN_GENESIS_HASH;
  let checked = 0;
  let failure: AuditChainVerification["failure"] = null;

  verify: for (;;) {
    const batch = await db.auditEvent.findMany({
      where: { sequence: { gte: expectedSequence } },
      orderBy: { sequence: "asc" },
      take: VERIFY_BATCH_SIZE,
    });
    if (batch.length === 0) break;

    for (const event of batch) {
      const sequence = event.sequence!;
      let reason: AuditChainFailureReason | null = null;
      if (sequence !== expectedSequence) reason = "SEQUENCE_GAP";
      else if (event.prevHash !== prevHash) reason = "PREV_HASH_MISMATCH";
      else if (event.contentHash !== computeAuditContentHash(event))
        reason = "CONTENT_HASH_MISMATCH";
      else if (event.chainHash !== computeAuditChainHash(sequence, prevHash, event.contentHash!)) {
        reason = "CHAIN_HASH_MISMATCH";
      }
      if (reason) {
        failure = { sequence, eventId: event.id, reason };
        break verify;
      }
      checked += 1;
      expectedSequence += 1;
      prevHash = event.chainHash!;
    }
    if (batch.length < VERIFY_BATCH_SIZE) break;
  }

  const unsealed = await db.auditEvent.count({ where: { sealedAt: null } });
  const result: AuditChainVerification = {
    ok: failure === null,
    checked,
    headSequence: expectedSequence - 1,
    headHash: prevHash,
    unsealed,
    failure,
  };
  logStructured(
    result.ok ? "info" : "error",
    result.ok ? "audit_chain.verified" : "audit_chain.integrity_failure",
    {
      checked: result.checked,
      headSequence: result.headSequence,
      headHash: result.headHash,
      unsealed: result.unsealed,
      failure: result.failure,
    },
  );
  return result;
}

// Free-text or contact fields that scrubSensitive does not cover by key.
const FREE_TEXT_KEYS = new Set([
  "to",
  "recipient",
  "subject",
  "name",
  "useragent",
  "reason",
  "note",
  "notes",
  "rejectionreason",
  "legalholdreason",
  "matches",
  "body",
  "message",
]);

function redactFreeText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactFreeText);
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    output[key] =
      FREE_TEXT_KEYS.has(normalized) && entry !== null ? AUDIT_REDACTED : redactFreeText(entry);
  }
  return output;
}

/**
 * Removes personal data from audit metadata for export: free-text fields
 * (reasons, notes, recipients, user agents) are replaced, then the logging
 * scrubber redacts identity keys (email, phone, document, address, IP, names)
 * and email/token patterns inside remaining strings.
 */
export function redactAuditMetadata(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  return scrubSensitive(redactFreeText(value));
}

export interface AuditExportEvent {
  sequence: number | null;
  id: string;
  createdAt: string;
  eventType: string;
  depositRequestId: string | null;
  actorId: string | null;
  actorRole: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  metadata: unknown;
  prevHash: string | null;
  contentHash: string | null;
  chainHash: string | null;
}

export const AUDIT_EXPORT_SIGNING_KEY_ENV = "AUDIT_EXPORT_SIGNING_KEY";
// PKCS#8 DER prefix for a raw 32-byte Ed25519 seed (RFC 8410).
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const DEV_SIGNING_SEED = createHash("sha256")
  .update("renttrust-dev-audit-export-signing-key")
  .digest();
// The fixed dev key is only for an explicitly local/test environment. Any
// other value, including a typo or an empty/unknown APP_ENV, fails closed.
const DEV_SIGNING_ENV_NAMES = new Set(["development", "dev", "test", "testing", "local"]);

function isDevelopmentSigningEnvironment(env: NodeJS.ProcessEnv): boolean {
  if (isProductionEnvironment(env)) return false;
  const environment = (env.APP_ENV?.trim() || env.NODE_ENV?.trim() || "").toLowerCase();
  return DEV_SIGNING_ENV_NAMES.has(environment);
}

export interface AuditExportSigningKey {
  privateKey: KeyObject;
  publicKeySpki: string;
  keyId: string;
  mode: "configured" | "development";
}

/**
 * Loads the export signing key: a 32-byte Ed25519 seed as 64 hex characters
 * (`openssl rand -hex 32`). The fixed, publicly known dev key is only used in
 * an explicit development/test environment; production and any unrecognized
 * environment refuse to sign without a configured key, so a typo in APP_ENV
 * cannot silently select a public key.
 */
export function getAuditExportSigningKey(
  env: NodeJS.ProcessEnv = process.env,
): AuditExportSigningKey {
  const raw = env[AUDIT_EXPORT_SIGNING_KEY_ENV]?.trim();
  const configured = Boolean(
    raw && !raw.startsWith("replace-with-") && !raw.includes("placeholder"),
  );
  if (configured && !/^[0-9a-f]{64}$/i.test(raw!)) {
    throw new Error(
      `${AUDIT_EXPORT_SIGNING_KEY_ENV} must be 64 hex characters (32-byte Ed25519 seed).`,
    );
  }
  if (!configured && !isDevelopmentSigningEnvironment(env)) {
    throw new Error(
      `${AUDIT_EXPORT_SIGNING_KEY_ENV} environment variable is required in production and in any environment that is not explicitly development/test.`,
    );
  }
  const seed = configured ? Buffer.from(raw!, "hex") : DEV_SIGNING_SEED;
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return {
    privateKey,
    publicKeySpki: spki.toString("base64"),
    keyId: createHash("sha256").update(spki).digest("hex").slice(0, 16),
    mode: configured ? "configured" : "development",
  };
}

export interface AuditExportSignature {
  algorithm: "Ed25519";
  keyId: string;
  /** DER SubjectPublicKeyInfo, base64. */
  publicKey: string;
  mode: "configured" | "development";
  /** What was signed: canonical JSON (sorted keys) of the export without `signature`. */
  signedContent: "canonicalJson(export without signature)";
  value: string;
}

/**
 * Verifies an export. By default the embedded key must match the app's own
 * configured signing key, so an attacker cannot forge a file with a key of
 * their own. An explicit pin is still accepted for external verifiers and for
 * exports signed by a different instance. Malformed signatures return false.
 */
export function verifyAuditExportSignature(
  exported: AuditExport,
  pinnedPublicKeySpki?: string,
): boolean {
  try {
    const signature = exported?.signature;
    if (!signature || signature.algorithm !== "Ed25519") return false;
    if (typeof signature.publicKey !== "string" || !signature.publicKey) return false;
    if (typeof signature.value !== "string" || !signature.value) return false;
    const expectedPublicKey = pinnedPublicKeySpki ?? getAuditExportSigningKey().publicKeySpki;
    if (expectedPublicKey !== signature.publicKey) return false;
    const unsigned: Record<string, unknown> = { ...exported };
    delete unsigned.signature;
    const publicKey = createPublicKey({
      key: Buffer.from(expectedPublicKey, "base64"),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(canonicalJson(unsigned), "utf8"),
      publicKey,
      Buffer.from(signature.value, "base64"),
    );
  } catch {
    return false;
  }
}

export interface AuditExport {
  format: typeof AUDIT_EXPORT_FORMAT;
  generatedAt: string;
  filter: { depositRequestId: string | null; from: string | null; to: string | null };
  hashAlgorithm: "sha256";
  chainHashFormula: "sha256(`${sequence}:${prevHash}:${contentHash}`)";
  genesisHash: string;
  verification: AuditChainVerification;
  redaction: { marker: typeof AUDIT_REDACTED; note: string };
  eventCount: number;
  truncated: boolean;
  events: AuditExportEvent[];
  signature: AuditExportSignature;
}

/**
 * Builds the counsel export. The chain is verified first so the export states
 * whether the trail was intact when it was produced, and the exported rows are
 * limited to the verified head and ordered by chain sequence, so the signed
 * file cannot contain a link the signed verification did not cover.
 */
export async function exportAuditTrail(
  input: {
    actorId: string;
    actorRole: ComplianceAuditActorRole;
    depositRequestId?: string | null;
    from?: Date | null;
    to?: Date | null;
  },
  deps?: AuditChainDeps & { env?: NodeJS.ProcessEnv },
): Promise<AuditExport> {
  // Resolve the key first: production without a key fails before any work.
  const signingKey = getAuditExportSigningKey(deps?.env);
  const db = await getDb(deps);
  const now = deps?.now?.() ?? new Date();
  const depositRequestId = input.depositRequestId?.trim() || null;
  const createdAt: Record<string, Date> = {};
  if (input.from) createdAt.gte = input.from;
  if (input.to) createdAt.lte = input.to;

  const verification = await verifyAuditChain({ db });
  const rows = await db.auditEvent.findMany({
    where: {
      // Only sealed links the verification actually covered are exportable.
      sequence: { not: null, lte: verification.headSequence },
      ...(depositRequestId ? { depositRequestId } : {}),
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    },
    orderBy: { sequence: "asc" },
    take: MAX_EXPORT_EVENTS + 1,
  });
  const truncated = rows.length > MAX_EXPORT_EVENTS;
  const events = rows.slice(0, MAX_EXPORT_EVENTS).map((row): AuditExportEvent => ({
    sequence: row.sequence ?? null,
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    eventType: row.eventType,
    depositRequestId: row.depositRequestId ?? null,
    actorId: row.actorId ?? null,
    actorRole: row.actorRole ?? null,
    fromStatus: row.fromStatus ?? null,
    toStatus: row.toStatus ?? null,
    metadata: redactAuditMetadata(row.metadata),
    prevHash: row.prevHash ?? null,
    contentHash: row.contentHash ?? null,
    chainHash: row.chainHash ?? null,
  }));

  const filter = {
    depositRequestId,
    from: input.from?.toISOString() ?? null,
    to: input.to?.toISOString() ?? null,
  };
  await recordComplianceAudit(db, {
    depositRequestId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    eventType: AUDIT_EXPORTED_EVENT,
    metadata: {
      filter,
      eventCount: events.length,
      truncated,
      chainOk: verification.ok,
      headSequence: verification.headSequence,
      headHash: verification.headHash,
      signingKeyId: signingKey.keyId,
    },
  });

  const unsigned: Omit<AuditExport, "signature"> = {
    format: AUDIT_EXPORT_FORMAT,
    generatedAt: now.toISOString(),
    filter,
    hashAlgorithm: "sha256",
    chainHashFormula: "sha256(`${sequence}:${prevHash}:${contentHash}`)",
    genesisHash: AUDIT_CHAIN_GENESIS_HASH,
    verification,
    redaction: {
      marker: AUDIT_REDACTED,
      note: "Metadata values that may contain personal data or free text are redacted. contentHash covers the unredacted event; chainHash can be checked from sequence, prevHash and contentHash.",
    },
    eventCount: events.length,
    truncated,
    events,
  };
  return {
    ...unsigned,
    signature: {
      algorithm: "Ed25519",
      keyId: signingKey.keyId,
      publicKey: signingKey.publicKeySpki,
      mode: signingKey.mode,
      signedContent: "canonicalJson(export without signature)",
      value: sign(
        null,
        Buffer.from(canonicalJson(unsigned), "utf8"),
        signingKey.privateKey,
      ).toString("base64"),
    },
  };
}
