# Fiat Payment Domain & Migrations

> Related docs: [Payment Rails Architecture](./payment-rails.md) · [KYC PII Handling](../kyc-pii.md) · [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md)

This document specifies the relational domain model, state machines, immutability invariants, and encryption boundaries introduced in `frontend/prisma/schema.prisma` and `frontend/prisma/migrations/20261208000000_fiat_payment_domain/migration.sql` for fiat on-ramps, off-ramps, double-entry accounting, reconciliation, and chargebacks.

## Entity Relationship Diagram

```mermaid
erDiagram
    User ||--o{ PaymentIntent : initiates
    User ||--o{ Beneficiary : owns
    User ||--o| Customer : kyc_profile

    Customer ||--o{ KycVerification : undergoes
    DepositRequest ||--o{ KycVerification : scopes
    DepositRequest ||--o{ PaymentIntent : funded_by
    DepositRequest ||--o| EscrowRecord : locks_in
    DepositRequest ||--o{ Payout : settles_via
    DepositRequest ||--o{ LedgerEntry : records

    FxQuote ||--o{ PaymentIntent : prices
    PaymentIntent ||--o{ PaymentAttempt : logs
    PaymentIntent ||--o{ Chargeback : disputed_by
    PaymentIntent ||--o{ EscrowRecord : links_to
    PaymentIntent ||--o{ LedgerEntry : posts

    Beneficiary ||--o{ Payout : receives
    Payout ||--o{ LedgerEntry : posts

    User {
        string id PK
        string email UK
        UserRole role
    }

    DepositRequest {
        string id PK
        string publicSlug UK
        decimal amount
        string currency
        DepositStatus status
    }

    EscrowRecord {
        string id PK
        string depositRequestId UK
        string paymentIntentId FK
        string contractId UK
    }

    KycVerification {
        string id PK
        string customerId FK
        string depositRequestId FK
        KycStatus status
        int tier
        string provider
        json checksJson
        datetime expiresAt
    }

    FxQuote {
        string id PK
        string sourceCurrency
        string targetCurrency
        decimal rate
        int spreadBps
        string provider
        datetime expiresAt
    }

    PaymentIntent {
        string id PK
        string depositRequestId FK
        string userId FK
        string fxQuoteId FK
        string provider
        string method
        string fiatCurrency
        decimal fiatAmount
        decimal usdcAmount
        string feePolicy
        PaymentIntentStatus status
        string providerIntentId UK
        string idempotencyKey UK
        datetime expiresAt
        datetime confirmedAt
    }

    PaymentAttempt {
        string id PK
        string paymentIntentId FK
        string providerEvent
        string providerStatus
        json rawPayload
        string errorMessage
    }

    Beneficiary {
        string id PK
        string userId FK
        BeneficiaryType type
        string holderName
        string countryCode
        string currency
        string encryptedAccountData
        string accountMask
        KycStatus kycStatus
        boolean isActive
    }

    Payout {
        string id PK
        string depositRequestId FK
        string beneficiaryId FK
        decimal amount
        string currency
        string method
        PayoutStatus status
        string provider
        string providerPayoutId UK
        string idempotencyKey UK
        string txHash
        int retries
        datetime paidAt
    }

    WebhookEvent {
        string id PK
        string provider
        string eventId
        string eventType
        json payload
        boolean signatureVerified
        WebhookEventStatus status
        datetime processedAt
    }

    LedgerEntry {
        string id PK
        string transactionId
        string account
        decimal debit
        decimal credit
        string currency
        string depositRequestId FK
        string paymentIntentId FK
        string payoutId FK
        string referenceType
        string referenceId
    }

    ReconciliationRun {
        string id PK
        datetime periodStart
        datetime periodEnd
        string provider
        ReconciliationStatus status
        int expectedCount
        int matchedCount
        int mismatchCount
        json totalsJson
        json mismatchesJson
    }

    Chargeback {
        string id PK
        string paymentIntentId FK
        decimal amount
        string currency
        ChargebackStatus status
        datetime deadlineAt
        json evidenceJson
    }
```

## State Machines

### `PaymentIntentStatus`

Enforced in `frontend/lib/fiat-domain.ts` (`PAYMENT_INTENT_TRANSITIONS`, `assertPaymentIntentTransition`).

| Current State | Allowed Next States                            | Terminal? | Notes                                                     |
| ------------- | ---------------------------------------------- | --------- | --------------------------------------------------------- |
| `CREATED`     | `PENDING`, `PROCESSING`, `FAILED`, `EXPIRED`   | No        | Initial intent created with idempotency key               |
| `PENDING`     | `PROCESSING`, `CONFIRMED`, `FAILED`, `EXPIRED` | No        | Awaiting guest payment action or anchor callback          |
| `PROCESSING`  | `CONFIRMED`, `FAILED`, `EXPIRED`               | No        | Provider confirmed authorization; settlement in flight    |
| `CONFIRMED`   | `REFUNDED`                                     | No        | USDC delivered / deposit funded; eligible only for refund |
| `FAILED`      | _(none)_                                       | Yes       | Terminal failure                                          |
| `EXPIRED`     | _(none)_                                       | Yes       | Intent expired before settlement                          |
| `REFUNDED`    | _(none)_                                       | Yes       | Funds refunded to payer                                   |

### `PayoutStatus`

Enforced in `frontend/lib/fiat-domain.ts` (`PAYOUT_TRANSITIONS`, `assertPayoutTransition`).

| Current State | Allowed Next States               | Terminal? | Notes                                                  |
| ------------- | --------------------------------- | --------- | ------------------------------------------------------ |
| `CREATED`     | `PENDING`, `PROCESSING`, `FAILED` | No        | Off-ramp payout registered                             |
| `PENDING`     | `PROCESSING`, `PAID`, `FAILED`    | No        | Queued with off-ramp provider                          |
| `PROCESSING`  | `PAID`, `FAILED`, `RETURNED`      | No        | Transfer submitted to SINPE / bank rail                |
| `PAID`        | `RETURNED`                        | No        | Settled; may still bounce asynchronously as `RETURNED` |
| `FAILED`      | _(none)_                          | Yes       | Terminal failure before settlement                     |
| `RETURNED`    | _(none)_                          | Yes       | Bank/rail returned funds after submission/settlement   |

### Supporting Status Enums

- **`WebhookEventStatus`**: `RECEIVED`, `PROCESSED`, `IGNORED`, `FAILED`.
- **`ChargebackStatus`**: `OPEN`, `EVIDENCE_SUBMITTED`, `WON`, `LOST`, `REVERSED`.
- **`ReconciliationStatus`**: `RUNNING`, `MATCHED`, `MISMATCHED`, `FAILED`.
- **`BeneficiaryType`**: `BANK`, `SINPE`.

## Data Dictionary & Constraints

### Additive Extensions to Existing Models

- **`KycVerification`**: Extended additively (no duplicate KYC table) with `tier` (`Int @default(0)`), `provider` (`String?`), `checksJson` (`Json?`), and `expiresAt` (`DateTime?`), plus index `KycVerification_expiresAt_idx`.
- **`EscrowRecord`**: Extended with optional `paymentIntentId` (`String?`) referencing `PaymentIntent.id` (`ON DELETE SET NULL`), plus index `EscrowRecord_paymentIntentId_idx`.

### New Domain Tables

| Model               | Purpose                                                                                            | Key Constraints & Indexes                                                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FxQuote`           | Captures quoted FX rate (`Decimal(18,8)`) and spread (`spreadBps`) with TTL (`expiresAt`)          | Indexes on `(sourceCurrency, targetCurrency, expiresAt)`, `provider`, `expiresAt`                                                                                                                                                                                                       |
| `PaymentIntent`     | Tracks fiat on-ramp intent, quoted/charged amounts (`Decimal(18,6)`), fee policy, and provider IDs | Unique `providerIntentId`, unique `idempotencyKey`; `ON DELETE RESTRICT` on `DepositRequest` & `User`; indexes on `(depositRequestId, status)`, `(userId, createdAt)`, `(status, expiresAt)`, `fxQuoteId`, `(provider, status)`                                                         |
| `PaymentAttempt`    | Append-only log of provider transitions/events per `PaymentIntent`                                 | `ON DELETE CASCADE` on `PaymentIntent`; indexes on `(paymentIntentId, createdAt)`, `providerStatus`                                                                                                                                                                                     |
| `Beneficiary`       | Encrypted host/guest payout destination (`BANK` or `SINPE`) with masked display (`accountMask`)    | `encryptedAccountData` stores AES-256-GCM ciphertext only; indexes on `(userId, isActive)`, `kycStatus`, `type`                                                                                                                                                                         |
| `Payout`            | Off-ramp disbursement linked to `DepositRequest` and `Beneficiary`                                 | Unique `providerPayoutId`, unique `idempotencyKey`; `ON DELETE RESTRICT` on `DepositRequest` & `Beneficiary`; indexes on `(depositRequestId, status)`, `beneficiaryId`, `(status, createdAt)`, `(provider, status)`                                                                     |
| `WebhookEvent`      | Idempotent inbox for provider webhook deliveries                                                   | Composite unique `(provider, eventId)`; indexes on `(status, createdAt)`, `(provider, eventType)`                                                                                                                                                                                       |
| `LedgerEntry`       | Append-only double-entry accounting journal (`Decimal(18,6)`)                                      | DB `CHECK` constraint (`LedgerEntry_single_sided_amount_check`), PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`LedgerEntry_immutable_guard`), `ON DELETE RESTRICT` FKs, indexes on `transactionId`, `(account, currency, createdAt)`, FKs, `(referenceType, referenceId)`, `createdAt` |
| `ReconciliationRun` | Periodic settlement vs. ledger reconciliation batch summary                                        | Indexes on `(provider, periodStart, periodEnd)`, `(status, createdAt)`                                                                                                                                                                                                                  |
| `Chargeback`        | Card/rail dispute tracking linked to a `PaymentIntent`                                             | `ON DELETE RESTRICT` on `PaymentIntent`; indexes on `paymentIntentId`, `(status, deadlineAt)`                                                                                                                                                                                           |

## Security & Accounting Invariants

1. **Append-Only Ledger Immutability**:
   - Database trigger `LedgerEntry_immutable_guard` (`prevent_ledger_entry_mutation()`) rejects every `UPDATE` and `DELETE` on `"LedgerEntry"`. Corrections must be posted as compensating reversing entries with a new `transactionId`.
   - `LedgerEntry_single_sided_amount_check` enforces that every row has non-negative `debit`/`credit` with strictly one side `> 0`.
   - `assertBalancedLedgerLines()` in `frontend/lib/fiat-domain.ts` validates balanced batches in exact integer micro-units (`10^-6`, `bigint`) per currency before insertion.
2. **Beneficiary Encryption & PCI-DSS Scope Exclusion**:
   - `Beneficiary.encryptedAccountData` uses AES-256-GCM (`v1.<iv>.<tag>.<ciphertext>`, 12-byte random IV, 16-byte tag, AAD `renttrust:fiat:beneficiary-account:v1`) via `encryptBeneficiaryAccountData` / `decryptBeneficiaryAccountData`.
   - Key loading (`getPayoutEncryptionKey`) prefers `PAYOUT_ENCRYPTION_KEY`, falls back to `KYC_ENCRYPTION_KEY`, and fails closed when `NODE_ENV=production` if neither non-placeholder key is configured.
   - `assertNoForbiddenPaymentCardFields()` recursively rejects cardholder/PCI keys (`pan`, `cardNumber`, `cvv`, `cvc`, `securityCode`, `pin`, `track1`, `track2`, etc.) so card PAN/CVV data is never stored.
   - Only masked last-4 strings (`accountMask`, e.g. `****4066`) are persisted in plaintext for UI display.
