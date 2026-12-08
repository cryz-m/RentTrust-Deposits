# Compliance controls: holds, screening, dual control, kill switch

Issue #83 proposed first-class `LEGAL_HOLD` / `SANCTIONS_HOLD` deposit statuses.
This implementation deliberately keeps holds in the separate `DepositHold` model:

- a deposit can have several concurrent holds of different types;
- placing or releasing a hold must not rewrite the lifecycle state;
- the existing deposit state machine, transitions and UI do not need new statuses;
- hold and release decisions are recorded in `AuditEvent`.

## Audit events

`server/compliance/audit.ts` centralizes event names and safe metadata.

| Event | When |
| --- | --- |
| `DEPOSIT_HOLD_PLACED` | An admin places a hold. |
| `DEPOSIT_HOLD_RELEASE_REQUESTED` | The first admin requests a release (dual control starts). |
| `DEPOSIT_HOLD_RELEASED` | A second, distinct admin approves and completes the release. |
| `DEPOSIT_HOLD_RELEASE_BLOCKED` | Approval is rejected because the approver is the requester or the hold placer. |
| `DEPOSIT_RELEASE_BLOCKED_BY_HOLD` | A release, cancellation, claim acceptance or mediation split is blocked by an active hold. |
| `DEPOSIT_RELEASE_BLOCKED_KILL_SWITCH` | The compliance kill switch blocks a release, cancellation, claim acceptance or mediation split. |
| `SANCTIONS_SCREENING_EVALUATED` | The cron records a screening decision before release. |

Hold audits include `actorId`, `actorRole`, the hold type and a normalized reason.
Screening audits include status, provider, reference id and a reason, but never the
raw `matches` payload, names, emails or document data.

## Audit chain, legal hold and counsel export

`AuditEvent` is append-only and tamper-evident (`server/compliance/audit-chain.ts`,
migration `20261207120000_audit_chain_legal_hold`).

- **Append-only in Postgres.** A trigger rejects `DELETE`, `TRUNCATE` and every
  `UPDATE` except the one-time seal (content columns unchanged, `sealedAt` was
  null). The deposit and actor foreign keys are `ON DELETE RESTRICT`, so deleting
  a deposit or user can no longer cascade into the trail.
- **Hash chain.** `/api/cron/audit-chain` (every 30 min, `CRON_SECRET` or an
  `ADMIN_MEDIATOR` session) seals unsealed rows in `(createdAt, id)` order under a
  Postgres advisory lock: `contentHash = sha256(canonical JSON of the event)`,
  `chainHash = sha256("${sequence}:${prevHash}:${contentHash}")`, genesis
  `prevHash` = 64 zeros. Writers keep using `auditEvent.create`; nothing changes
  at call sites.
- **Verification.** The same cron recomputes the chain from genesis and returns
  500 with `failure: { sequence, eventId, reason }` on the first broken link
  (`SEQUENCE_GAP`, `PREV_HASH_MISMATCH`, `CONTENT_HASH_MISMATCH`,
  `CHAIN_HASH_MISMATCH`). The head sequence and hash are logged on every run
  (`audit_chain.verified`); keep those logs outside the database as the external
  anchor, because removing the newest rows is only detectable against a
  previously recorded head.
- **Legal hold.** `Customer.legalHold` already blocks KYC erasure and the retention
  purge in `server/kyc/service.ts`. A second trigger now enforces it in Postgres:
  a held `Customer` cannot be deleted, have `erasedAt` set, or have `email` /
  `documentIdCiphertext` cleared; `TRUNCATE "Customer"` is rejected while any
  row is held. Release the hold first.
- **Counsel export.** `GET /api/admin/audit/export?depositRequestId=&from=&to=`
  (admin session + MFA step-up) returns `renttrust.audit-export.v1` JSON: the
  verification report, and per event the sequence, ids, statuses, redacted
  metadata and `prevHash` / `contentHash` / `chainHash`. Free-text and identity
  metadata (reasons, notes, recipients, user agents, emails, phones, documents,
  addresses, IPs, names) is replaced with `[REDACTED]`; KYC tables are never
  read. `contentHash` covers the unredacted row, so links stay checkable offline.
  Each export is itself recorded as `AUDIT_TRAIL_EXPORTED`. Exports cap at
  10,000 events (`truncated: true`); narrow the date range beyond that.
- **Signed export.** Each export carries an Ed25519 `signature` over the
  canonical JSON (sorted keys) of the export without `signature`, plus the
  signer's SPKI public key and `keyId`. `verifyAuditExportSignature` checks it
  against the app's configured public key by default; an external verifier can
  pass a pinned key instead of trusting the embedded one. The key is
  `AUDIT_EXPORT_SIGNING_KEY` (32-byte seed, 64 hex chars); production and any
  unrecognized environment refuse to export without it. Dev/test sign with a
  fixed, public dev key and mark `mode: "development"`.
- **No physical delete.** `DepositRequest`, `EscrowRecord`, `ClaimDispute`,
  `DepositHold` and `EvidenceFile` reject `DELETE`/`TRUNCATE` in Postgres, and
  their foreign keys to `DepositRequest` are `ON DELETE RESTRICT` (no cascade).
  Personal data is removed by anonymizing `Customer`, never by deleting records.
- **Evidence integrity.** The presigned PUT signs `content-type`,
  `content-length` and `x-amz-checksum-sha256`. `POST /api/evidence/:id/confirm`
  re-downloads and re-hashes the object. A mismatch sets
  `verificationFailedAt` / `verificationFailureReason` and records
  `EVIDENCE_VERIFICATION_FAILED` instead of deleting the row; a match records
  `EVIDENCE_VERIFIED`. A missing object (404) stays retryable (422); auth, server or
  timeout failures return 503 (`STORAGE_ERROR`) and leave the upload retryable. A trigger keeps the hashed
  fields (`storageKey`, `sha256Hash`, `sizeBytes`, `mimeType`, owner, stage)
  immutable and each verification outcome write-once. Failed uploads do not
  count toward the arrival-evidence quota.
- **Bucket (infrastructure, not code).** Enable versioning and a default
  retention / Object Lock (or R2 bucket lock rule) on the evidence bucket so an
  object cannot be overwritten or deleted after confirmation.

## Dual control

`DepositHold` stores the release workflow so no extra approval table is needed:

1. `POST /api/admin/holds/:id/release-request` records `releaseRequestedById`,
   `releaseRequestedByRole`, `releaseRequestedAt` and `releaseRequestReason`.
2. `POST /api/admin/holds/:id/release-approve` requires a different
   `ADMIN_MEDIATOR` session.
3. For `SANCTIONS` and `LEGAL` holds the approver must also differ from the admin
   who placed the hold.

Every hold type requires two distinct admins, so manual release is covered as
well. While a hold is `ACTIVE`, `assertReleaseAllowed` refuses to move funds.
After the hold is released with dual control, the normal release authorization
applies.

Service-level callers can use `requestHoldRelease` + `approveHoldRelease`, or
`releaseHold` with two explicit actor ids.

## Release guard

`server/compliance/release-guard.ts` is the single gate in front of every path
that moves escrowed funds. `assertReleaseAllowed` accepts an `operation` of
`manual-release`, `auto-release`, `cancel`, `claim-accept` or `mediation`, checks
the kill switch first and active holds second, and audits the blocked decision
with the deposit id, actor, operation and a normalized reason before throwing.
If the audit write fails the guard throws and no escrow transaction is signed or
sent.

`approveAndReleaseDeposit`, `cancelDepositBeforeCheckIn` (FUNDED escrows),
guest claim acceptance and `resolveDisputeSplit` all call it. Dispute-opening
paths (the `DISPUTE` claim action and `escalateExpiredClaims`) do not release
funds and are not guarded.

## Kill switch

Set `COMPLIANCE_KILL_SWITCH=true` (also accepts `1`, `yes`, `on`) to pause every
deposit release path (manual release, auto-release, pre-check-in cancellation,
claim acceptance and mediation split), including deposits without holds. Holds
can still be placed and released while releases are paused. The cron returns
`{ paused: true }` without processing candidates, and every guarded operation
returns HTTP 423.

The switch is read through `isComplianceKillSwitchEnabled` so tests can inject a
deterministic value instead of mutating `process.env`.

## Screening persistence

Screening results are not stored in a new table. The decision is persisted as the
`sanctionsScreeningProvider`, `sanctionsScreeningReferenceId` and
`sanctionsScreeningStatus` metadata on `SANCTIONS_SCREENING_EVALUATED` audit
events. This is enough for the compliance trail while keeping raw screening
payloads out of the database.
