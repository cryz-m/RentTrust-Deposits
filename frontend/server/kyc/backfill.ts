import { KYC_DOCUMENT_TYPES, isValidKycDocumentId, normalizeKycDocumentId, type KycDocumentType } from "../../lib/kyc-crypto.ts";
import {
  saveCustomerIdentity,
  type KycCustomerRow,
  type KycDb,
  type KycDepositRow,
  type KycVerificationRow,
} from "./service.ts";

const JSON_DOCUMENT_KEYS = new Set([
  "documentid",
  "documentoidentidad",
  "documentodeidentidad",
  "cedula",
  "identificacion",
  "idnumber",
  "passport",
  "pasaporte",
  "documento",
]);

const TEXT_DOCUMENT_PATTERN =
  /(?:documento\s*(?:de\s*)?identidad|documento\s*id|document_id|identificaci[oó]n|c[eé]dula|pasaporte|passport)\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9-]{3,31})/i;

const normalizeKey = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function inferDocumentType(label: string, explicit?: unknown): KycDocumentType {
  if (typeof explicit === "string" && KYC_DOCUMENT_TYPES.includes(explicit as KycDocumentType)) {
    return explicit as KycDocumentType;
  }
  const key = normalizeKey(label);
  if (key.includes("passport") || key.includes("pasaporte")) return "PASSPORT";
  if (
    key.includes("cedula") ||
    key.includes("identificacion") ||
    key.includes("documentoidentidad") ||
    key.includes("documentid") ||
    key === "documento"
  ) {
    return "NATIONAL_ID";
  }
  return "OTHER";
}

function cleanRemainingText(value: string): string | null {
  const cleaned = value.replace(/\s{2,}/g, " ").replace(/^[\s,;|]+|[\s,;|]+$/g, "").trim();
  return cleaned || null;
}

export interface ExtractedLegacyDocument {
  documentId: string;
  documentType: KycDocumentType;
  remainingNotes: string | null;
}

/**
 * Extracts a document identifier from legacy `DepositRequest.notes`.
 *
 * Recognizes the previous JSON shape (`{"guestPhone":"...","documentId":"..."}`) and a small set
 * of `label: value` text forms. Returns `null` when nothing is recognized, so callers leave the
 * original notes untouched instead of dropping data.
 */
export function extractDocumentIdFromNotes(notes: string | null | undefined): ExtractedLegacyDocument | null {
  if (typeof notes !== "string" || !notes.trim()) return null;

  try {
    const parsed: unknown = JSON.parse(notes);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      const key = Object.keys(record).find((entry) => JSON_DOCUMENT_KEYS.has(normalizeKey(entry)));
      if (!key) return null;
      const rawDocumentId = record[key];
      if (typeof rawDocumentId !== "string") return null;
      const documentId = normalizeKycDocumentId(rawDocumentId);
      if (!isValidKycDocumentId(documentId)) return null;

      const explicitTypeKey = Object.keys(record).find((entry) => normalizeKey(entry) === "documenttype");
      const documentType = inferDocumentType(key, explicitTypeKey ? record[explicitTypeKey] : undefined);
      const remaining = Object.fromEntries(
        Object.entries(record).filter(([entry]) => entry !== key && normalizeKey(entry) !== "documenttype"),
      );
      const remainingNotes = Object.keys(remaining).length > 0 ? JSON.stringify(remaining) : null;
      return { documentId, documentType, remainingNotes };
    }
  } catch {
    // Not JSON; fall through to the text parser.
  }

  const match = notes.match(TEXT_DOCUMENT_PATTERN);
  if (!match) return null;
  const documentId = normalizeKycDocumentId(match[1]);
  if (!isValidKycDocumentId(documentId)) return null;
  return {
    documentId,
    documentType: inferDocumentType(match[0]),
    remainingNotes: cleanRemainingText(notes.replace(match[0], " ")),
  };
}

export interface LegacyNotesDepositRow extends KycDepositRow {
  notes: string | null;
}

export type KycBackfillDb = KycDb & {
  depositRequest: NonNullable<KycDb["depositRequest"]> & {
    findMany(args: {
      where: { notes: { not: null } };
      take?: number;
      orderBy?: { createdAt: "asc" | "desc" };
      select?: Record<string, boolean>;
    }): Promise<LegacyNotesDepositRow[]>;
    update(args: { where: { id: string }; data: { notes: string | null } }): Promise<unknown>;
  };
};

export interface KycBackfillDeps {
  db?: KycBackfillDb;
}

async function getBackfillDb(deps?: KycBackfillDeps): Promise<KycBackfillDb> {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as KycBackfillDb);
}

export interface KycBackfillSummary {
  scanned: number;
  migrated: number;
  skipped: number;
  failed: number;
  errors: Array<{ depositRequestId: string; message: string }>;
}

/**
 * Moves legacy document IDs out of `DepositRequest.notes` into the encrypted `Customer` store.
 *
 * The rest of the notes object/text is preserved. Rows whose notes do not contain a recognizable
 * document are reported as `skipped` and are never modified. Re-running the backfill is safe:
 * extracted notes are already redacted, so they are skipped on later passes.
 */
export async function backfillKycFromDepositNotes(
  input: { limit?: number; now?: Date } = {},
  deps?: KycBackfillDeps,
): Promise<KycBackfillSummary> {
  const db = await getBackfillDb(deps);
  const limit = Number.isInteger(input.limit) && input.limit! > 0 ? Math.min(input.limit!, 500) : 100;
  const now = input.now ?? new Date();
  const summary: KycBackfillSummary = { scanned: 0, migrated: 0, skipped: 0, failed: 0, errors: [] };

  const deposits = await db.depositRequest.findMany({
    where: { notes: { not: null } },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, guestId: true, guestEmail: true, notes: true },
  });

  for (const deposit of deposits) {
    summary.scanned += 1;
    const extracted = extractDocumentIdFromNotes(deposit.notes);
    if (!extracted) {
      summary.skipped += 1;
      continue;
    }

    try {
      const { customer } = await saveCustomerIdentity({
        db,
        userId: deposit.guestId,
        email: deposit.guestEmail,
        documentType: extracted.documentType,
        documentId: extracted.documentId,
        now,
      });

      const existing = await db.kycVerification.findFirst({
        where: { customerId: customer.id, depositRequestId: deposit.id, source: "LEGACY_NOTES_BACKFILL" },
      });
      const verification: KycVerificationRow =
        existing ??
        (await db.kycVerification.create({
          data: {
            customerId: customer.id,
            depositRequestId: deposit.id,
            status: "PENDING",
            source: "LEGACY_NOTES_BACKFILL",
            submittedById: null,
          },
        }));

      await db.depositRequest.update({ where: { id: deposit.id }, data: { notes: extracted.remainingNotes } });
      await db.auditEvent.create({
        data: {
          depositRequestId: deposit.id,
          actorId: null,
          actorRole: null,
          eventType: "KYC_BACKFILLED_FROM_NOTES",
          metadata: {
            customerId: customer.id,
            verificationId: verification.id,
            hadRemainingNotes: extracted.remainingNotes !== null,
          },
        },
      });
      summary.migrated += 1;
    } catch {
      summary.failed += 1;
      summary.errors.push({ depositRequestId: deposit.id, message: "Backfill failed for this deposit." });
    }
  }

  return summary;
}

// Exported for tests and callers that need to verify a row without re-reading ciphertext.
export type { KycCustomerRow };
