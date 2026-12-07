# KYC PII handling

KYC identity documents are stored in `Customer` and `KycVerification`, never in
`DepositRequest.notes`.

## Encryption at rest

- `Customer.documentIdCiphertext` uses AES-256-GCM with a random 12-byte IV and
  authenticated data scope `renttrust:kyc:document-id:v1`.
- Ciphertext format: `v1.<iv>.<tag>.<ciphertext>` (base64url).
- `Customer.documentIdHash` is a keyed HMAC-SHA256 used only for duplicate
  detection. It is cleared on erasure.
- The key comes from `KYC_ENCRYPTION_KEY` (32 bytes as 64 hex characters:
  `openssl rand -hex 32`). Placeholder values fall back to a deterministic
  development key outside production and throw in production.
- Only `documentIdLast4` is exposed for masked views. Full plaintext is returned
  only to `ADMIN_MEDIATOR`.

## Access control and audit

- Submission: an authenticated user can submit their own KYC. Deposit-linked
  submissions must match the deposit guest (`guestId` or `guestEmail`). The
  public deposit link can submit for its own guest email (source
  `PUBLIC_DEPOSIT_LINK`).
- Read: `ADMIN_MEDIATOR` sees plaintext; the customer owner sees only the masked
  value; everyone else gets `403`.
- Erasure: the owner or a mediator can erase a record.
- Legal hold and verification decisions: `ADMIN_MEDIATOR` only.
- Every read, denied read, submission, review, legal-hold change, erasure, and
  retention purge writes an `AuditEvent` (`KYC_*`) with identifiers and metadata
  only. Audit metadata never contains the document number.

## Retention, minimization, and legal hold

- Default retention is `KYC_RETENTION_DAYS=365` from submission, capped at 3650
  days by configuration. Verification can extend the deadline.
- `GET|POST /api/cron/kyc-retention` (or `CRON_SECRET`) erases due records:
  ciphertext, hash, last four digits, document type, email, and rejection
  reasons are cleared, and `erasedAt` is set. The internal ID and audit trail
  remain as a tombstone. `vercel.json` invokes it daily at 03:00 UTC.
- `legalHold=true` blocks both manual erasure and retention until a mediator
  releases it. Releasing a hold does not erase immediately; the next retention
  run does.
- Retention only erases records whose `retentionUntil` is set and elapsed.

## Legacy notes backfill

Existing `DepositRequest.notes` may contain the old JSON shape
`{"guestPhone":"...","documentId":"..."}` or a `Cédula: ...`/`passport: ...`
text label. Run:

```bash
cd frontend
pnpm db:kyc:backfill          # optional numeric limit as first argument
```

or `POST /api/admin/kyc/backfill` as a mediator. The backfill:

1. extracts the document into the encrypted `Customer` store,
2. preserves the remaining notes (JSON keys or text) and writes them back,
3. creates a `KycVerification` with source `LEGACY_NOTES_BACKFILL`,
4. writes a `KYC_BACKFILLED_FROM_NOTES` audit event.

Rows whose notes do not contain a recognizable document are reported as
`skipped` and are not modified. Re-running is safe because migrated notes no
longer contain the document.
