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
| `DEPOSIT_RELEASE_BLOCKED_BY_HOLD` | Auto-release or manual release is blocked by an active hold. |
| `DEPOSIT_RELEASE_BLOCKED_KILL_SWITCH` | The compliance kill switch blocks a release. |
| `SANCTIONS_SCREENING_EVALUATED` | The cron records a screening decision before release. |

Hold audits include `actorId`, `actorRole`, the hold type and a normalized reason.
Screening audits include status, provider, reference id and a reason, but never the
raw `matches` payload, names, emails or document data.

## Dual control

`DepositHold` stores the release workflow so no extra approval table is needed:

1. `POST /api/admin/holds/:id/release-request` records `releaseRequestedById`,
   `releaseRequestedByRole`, `releaseRequestedAt` and `releaseRequestReason`.
2. `POST /api/admin/holds/:id/release-approve` requires a different
   `ADMIN_MEDIATOR` session.
3. For `SANCTIONS` and `LEGAL` holds the approver must also differ from the admin
   who placed the hold.

Every hold type requires two distinct admins, so manual release is covered as
well. While a hold is `ACTIVE`, `approveAndReleaseDeposit` refuses to release the
deposit. After the hold is released with dual control, the normal release
authorization applies.

Service-level callers can use `requestHoldRelease` + `approveHoldRelease`, or
`releaseHold` with two explicit actor ids.

## Kill switch

Set `COMPLIANCE_KILL_SWITCH=true` (also accepts `1`, `yes`, `on`) to pause every
automatic and manual deposit release, including deposits without holds. Holds can
still be placed and released while releases are paused. The cron returns
`{ paused: true }` without processing candidates, and manual release returns HTTP
423.

The switch is read through `isComplianceKillSwitchEnabled` so tests can inject a
deterministic value instead of mutating `process.env`.

## Screening persistence

Screening results are not stored in a new table. The decision is persisted as the
`sanctionsScreeningProvider`, `sanctionsScreeningReferenceId` and
`sanctionsScreeningStatus` metadata on `SANCTIONS_SCREENING_EVALUATED` audit
events. This is enough for the compliance trail while keeping raw screening
payloads out of the database.
