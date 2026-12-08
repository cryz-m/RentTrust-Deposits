# ADR 0001: Escrow provider, platform keys, network, audit and custody classification

> **Plain-language / "For Dummies" guides:** [English](../../guides/how-renttrust-works-en.md) · [Español](../../guides/como-funciona-renttrust-es.md)

- **Status:** Accepted for escrow provider (D1), platform key inventory & KMS plan (D2), custody wording (D3a), network staging (D4), and audit/retention/access (D5). Proposed for Mainnet signing model (D3b) and regulatory assumptions (drafted for internal review before counsel submission; fiat rails follow in `#59`–`#68`).
- **Date:** 2026-12-06. Updated 2026-12-07 (contract review, complete key inventory, state custody matrix, network plan, audit controls, threat model, and counsel assumptions).
- **Scope:** Costa Rica pilot on Stellar Testnet now; Stellar Mainnet in a future phase after pre-Mainnet gates pass.
- **Tracks:** `#58`, `#132`, `#133` (part of Epic `#57`).

## Context

RentTrust holds security deposits for short-term rentals. Five architectural decisions determine our engineering scope, operational risk, and regulatory classification (Costa Rica Ley N.º 7786 / SUGEF / PSAV) before building the real fiat layer:

1. Who provides the escrow logic: Trustless Work or our own Soroban contract?
2. Which keys does the platform hold, what can each do, and how are they protected?
3. Can we call the product "non-custodial" when wallets are Privy server wallets, and who controls funds in every deposit state?
4. How do we separate Stellar Testnet (current) from Mainnet (future)?
5. What audit trail do we keep, for how long, and who can read it?

### Quick answers (Plain English / Resumen en Español)

| # | Plain-English answer | Respuesta en español simple | Detail |
| --- | --- | --- | --- |
| **1** | **Use Trustless Work** (existing audited digital safe). Do **not** build our own Soroban contract — too slow, expensive, and one bug risks real funds. | **Usar Trustless Work** (caja fuerte digital ya probada). **No** construir contrato propio en Soroban — es caro, lento y un bug pone fondos en riesgo. | [D1](#d1-use-trustless-work-do-not-write-our-own-soroban-escrow) |
| **2** | RentTrust holds **5 platform keys/accounts**: Release signer, Dispute resolver, Platform fee address (can edit roles before funding), Sponsor (pays fees, cannot touch deposits), and Privy wallet app secret (can currently sign as any user). Migrate to KMS/HSM + multi-sig before Mainnet. | RentTrust maneja **5 llaves/cuentas de plataforma**: Release signer, Dispute resolver, Platform address (puede editar roles antes del fondeo), Sponsor (paga fees, no toca fondos) y Wallet app secret (hoy puede firmar por cualquier usuario). Migrar a KMS/HSM + multi-firma antes de Mainnet. | [D2](#d2-platform-keys-inventory-custody-and-key-management-plan) |
| **3** | **NO — do not call it "non-custodial" today.** Backend signs via Privy server wallets and holds escrow control keys. Move to user-authorized signing (Option B) before Mainnet with counsel review. | **NO — hoy no podemos llamarlo "no custodial".** El servidor firma con billeteras Privy de servidor y tiene llaves de control del escrow. Pasar a firma autorizada por el usuario (Opción B) antes de Mainnet con revisión legal. | [D3](#d3-wallet-custody-and-non-custodial-classification) |
| **4** | **Stellar Testnet for now; Mainnet later** once KMS/multi-sig, fail-closed checks, fiat rails, and legal sign-off are complete. | **Stellar Testnet por ahora; Mainnet a futuro** cuando estén listos KMS/multi-firma, fail-closed, capa fiat y aval legal. | [D4](#d4-network-configuration-testnet-now-mainnet-later) |
| **5** | **Immutable audit trail** (`AuditEvent` + on-chain tx hashes), **minimum 5-year retention**, and **least-privilege RBAC** (users see only their deposits; admins only assigned cases). | **Auditoría inmutable** (`AuditEvent` + hashes on-chain), **retención mínima de 5 años** y **acceso por rol** (usuarios solo ven sus depósitos; admins solo casos asignados). | [D5](#d5-audit-trail-retention-and-access-control) |

---

## Decision

### D1. Use Trustless Work. Do not write our own Soroban escrow.

- Trustless Work already ships single-release escrows on Stellar with roles, milestones, and disputes. The `milestone` / `release` / `resolveDispute` flow matches our lifecycle.
- A custom Soroban contract requires specification, external security audit, upgrade governance, and ongoing maintenance. The pilot cannot afford that, and a contract bug puts user funds directly at risk.
- Revisit only if Trustless Work cannot express a required rule or its availability/pricing becomes a business blocker.

#### Alternatives discarded

| Alternative | Why discarded |
| --- | --- |
| **Custom Soroban smart contract** | High upfront cost (design + third-party audit + upgrade/migration tooling) and slow time-to-pilot; unnecessary when Trustless Work already covers single-release escrow + dispute splits. |
| **Direct fiat custody in RentTrust bank account** | Out of scope and high regulatory burden (requires direct financial/custody licensing). Fiat custody stays with regulated on/off-ramp providers. |

#### Vendor lock-in, costs, limits, SLA and exit plan

- **Costs:** Trustless Work charges a **0.3% protocol fee** on-chain at release or dispute resolution, alongside RentTrust's configurable `platformFee` (`TRUSTLESS_WORK_PLATFORM_FEE_PERCENT`, default `1%`).
- **Operational limits & dependencies:**
  - Every write operation builds an `unsignedTransaction` via the Trustless Work REST API (`frontend/lib/trustless-work.ts`).
  - `deployEscrow` must be submitted through `POST /helper/send-transaction` (unsponsored) so Trustless Work's indexer records the contract and returns `contractId`. Sponsored non-deploy operations bypass the helper and submit directly to Horizon.
  - Single-release v1 supports up to 50 recipients in `resolveDispute` and locks roles, amount, fee, and trustline once funded.
- **SLA & availability:** No enterprise uptime SLA is assumed during the pilot. Transient API errors (`429`, `5xx`, transport errors) are handled with bounded retries, idempotency keys (`rt:<depositId>:<op>`), and Horizon hash reconciliation.
- **Exit plan:**
  1. All escrow logic is isolated behind `TrustlessWorkClient` (`frontend/lib/trustless-work.ts`).
  2. Already-deployed escrows are independent Soroban contracts on Stellar; if the Trustless Work API becomes unavailable permanently, open escrows can still be inspected and wound down directly on Stellar/Horizon using the deployed contract IDs and platform/user keys.
  3. New deposits can be routed to a replacement escrow provider or a future audited in-house Soroban contract without migrating historical settled escrows.

---

### D2. Platform keys: inventory, custody and key management plan

RentTrust operates **five platform-controlled keys/accounts** (three escrow-related keys, one network sponsor key, and one embedded-wallet app secret):

| Key / Account | Env var | Custodian (current → Mainnet) | Can do | Cannot do |
| --- | --- | --- | --- | --- |
| **Release signer** | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | Platform backend env → KMS/HSM (ops-release role) | Call `releaseFunds` after host approval or review-window expiry; open a dispute (`startDispute`) | Choose a different recipient or amount in `releaseFunds` |
| **Dispute resolver** | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | Platform backend env → KMS/HSM + Stellar multi-sig (mediator/compliance role) | Call `resolveDispute` and `withdraw_remaining_funds`, sending a disputed escrow's balance to any address | Open a dispute, or move funds before a dispute is open |
| **Platform fee address** | `TRUSTLESS_WORK_PLATFORM_ADDRESS` *(secret held separately; defaults to release signer outside production)* | Platform ops (shared w/ release signer in dev) → Dedicated treasury keypair in KMS/HSM + multi-sig | Receive `platformFee` in USDC (requires USDC trustline); **before funding**, modify escrow roles, amount, fee, and trustline; open a dispute | Change roles/amount/fee/trustline once the escrow has a balance |
| **Network sponsor** | `STELLAR_SPONSOR_SECRET_KEY` | Platform backend env → KMS/HSM (hot fee-payer wallet with capped XLM balance) | Wrap transactions in fee-bumps, sponsor account creation/reserves, top up host 1 XLM deploy balance, sponsor USDC trustlines | Sign escrow operations or move escrowed USDC |
| **Wallet app secret** | `EMBEDDED_WALLET_APP_SECRET` | Platform backend env → Scoped/deprecated for user signing once D3b moves to user-authorized signing | Sign any transaction as any user through Privy `raw_sign` (see D3) | Nothing: limited only by what a user's own key can do |

> **Critical control concentration:**
> 1. **`releaseSigner` + `disputeResolver` together can redirect any funded deposit.** The first can open a dispute; the second can send the disputed balance to any address without host or guest signatures. Backend code restricts splits to host/guest (`frontend/server/deposits/escrow-split.ts`), which is an application rule, not a contract rule.
> 2. **`platformAddress` can alter roles before funding.** In production, `TRUSTLESS_WORK_PLATFORM_ADDRESS` must be a dedicated keypair with strict access control, never left to the non-production fallback.
> 3. **`EMBEDDED_WALLET_APP_SECRET` is the single highest-privilege secret** until D3b removes server-side user signing.

#### Key management plan (Testnet vs Mainnet)

| Control | Testnet (current) | Mainnet (required before launch) |
| --- | --- | --- |
| **Secret storage** | Platform secret manager injected as env vars; no secrets in git; `assertNonProductionFallback` blocks dev fallbacks when `NODE_ENV=production` | Dedicated KMS/HSM (e.g., AWS KMS / GCP Cloud KMS) for signing or envelope-encrypted secrets; zero plaintext private keys on developer machines |
| **Role separation** | Distinct env vars for `releaseSigner`, `disputeResolver`, `platformAddress`, and `sponsor` | Separate IAM roles/identities and separate operational owners for `releaseSigner`, `disputeResolver`, and `platformAddress` |
| **Multi-signature** | Single-key Stellar accounts | Stellar account multi-sig (e.g., 2-of-3 threshold) on `disputeResolver` and `platformAddress` so no single runtime or insider can redirect funds alone |
| **Rotation** | Manual rotation between test cycles | Scheduled rotation every 90–180 days (and immediately on offboarding/incident). Because funded escrows lock their roles on-chain, retired keys remain restricted to winding down existing escrows until settled, then revoked |
| **Break-glass & kill switch** | `COMPLIANCE_KILL_SWITCH=true` halts all release/cancel/mediation paths (HTTP 423) | Documented break-glass runbook (`#74`): kill switch + dual-approval emergency signing + offline M-of-N hardware recovery keys stored in encrypted vault |
| **Recovery** | Re-provision Testnet keys and Friendbot/sponsor funds | Offline M-of-N seed backup for treasury/multi-sig signers; quarterly recovery drill |

---

### D3. Wallet custody and "non-custodial" classification

What the code does today (`frontend/server/wallet/embedded-wallet.ts`):

- User wallets are Privy server wallets (`chain_type: "stellar"`).
- Wallets are created without a user owner or authorization key, so they are app-controlled.
- Our backend signs for users by calling Privy `raw_sign` with `EMBEDDED_WALLET_APP_SECRET` (HTTP Basic auth). Users do not approve each signature.

Because whoever holds `EMBEDDED_WALLET_APP_SECRET` can sign as any user, a regulator or counsel may treat the platform as **controlling** user assets even though the escrow sits on-chain. "Non-custodial" is a legal classification, not a technology label.

#### D3a. Do not describe the product as "non-custodial" (Accepted)

This follows directly from the code and requires no counsel review:

- Do not use "non-custodial" in user-facing copy, marketing, or docs. Describe the model factually: *"deposits are held in an on-chain escrow; RentTrust holds the keys that release them and resolve disputes."*
- Do not claim that the platform cannot redirect deposits. With its escrow keys it can (see D2).
- Revisit only after D3b moves signing to the user and counsel confirms the regulatory classification.

#### D3b. Mainnet signing model (Proposed, pending internal & counsel review)

- Keep Privy server wallets for the Testnet pilot only.
- Before Mainnet, choose one path below with counsel.
- Note that Option B removes server-side signing of **user** wallets, but does not by itself remove platform power over `releaseSigner` and `disputeResolver` (addressed via D2 multi-sig / separation).

Privy limits for Option B (from Privy documentation as of 2026-12-07; not yet tested against our account):

- Policy `chain_type` does not list Stellar ([policies](https://docs.privy.io/controls/policies/overview)), and we sign a bare hash with `raw_sign`. Do not rely on a Privy policy to restrict what a server key signs.
- A [2-of-2 key quorum](https://docs.privy.io/recipes/wallets/two-of-two-server-in-the-loop) of user and server prevents the backend from signing alone, but requires an active user Privy session (any background flow signing as a user must be redesigned).
- Adding a server key as an [additional signer](https://docs.privy.io/controls/authorization-keys/owners/overview) lets it sign alone within its policy and would undo the 2-of-2 guarantee.

#### Options considered for wallet custody

| Option | Who controls user keys | Effort | Regulatory outlook |
| --- | --- | --- | --- |
| **A. Keep server-side signing (current)** | Platform, in practice | None | Highest risk. Treat as custodial / PSAV-scoped and plan licensing accordingly. |
| **B. User-authorized signing (Privy user signers / 2-of-2 key quorum)** | User | Medium | Strongest "non-custodial" argument for user wallets. **Recommended Mainnet target.** |
| **C. External wallet (Freighter, passkey)** | User | Medium-high | Cleanest separation, but high onboarding friction for short-term rental guests. |

#### Role → Key → Signature matrix

Full escrow role mapping (see also [escrow-roles.md](../escrow-roles.md)):

| Escrow / System Role | Actor | Key source | Signs on-chain | Notes |
| --- | --- | --- | --- | --- |
| `approver` | Host | Host Privy wallet (`EMBEDDED_WALLET_APP_SECRET` today) | `deployEscrow`, `approveMilestone`, `startDispute` | Host pays `deployEscrow` network fee from sponsor-funded 1 XLM balance |
| `serviceProvider` | Guest | Guest Privy wallet (`EMBEDDED_WALLET_APP_SECRET` today) | `fundEscrow`, `changeMilestoneStatus`, `startDispute` | Identifies the guest |
| `receiver` | Guest | Guest Privy wallet | — | Receives `releaseFunds` payout |
| `releaseSigner` | Platform | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | `releaseFunds`, (can call `startDispute`) | Releases after host approval or review-window expiry |
| `disputeResolver` | Platform (mediator) | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | `resolveDispute`, `withdraw_remaining_funds` | Splits disputed escrow; cannot open a dispute alone |
| `platformAddress` | Platform (treasury) | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | Pre-fund role/amount edits (unused in app), (can call `startDispute`) | Receives `platformFee`; requires USDC trustline |
| `sponsor` *(non-escrow)* | Platform (infra) | `STELLAR_SPONSOR_SECRET_KEY` | Fee-bump wrapper, account/trustline sponsorship, host 1 XLM top-up | Cannot move escrowed USDC |

#### Custody matrix by deposit state

Every `DepositStatus` in `frontend/prisma/schema.prisma`, who controls funds in that state, and which keys can move them:

| State | Where funds sit | Effective control today (Testnet / Privy server wallets) | Control target (Mainnet / Option B + multi-sig) | Key(s) that transition out |
| --- | --- | --- | --- | --- |
| `DRAFT` | No funds yet | None (off-chain record only) | None | Host (`deployEscrow`) |
| `PENDING_FUND` | Escrow deployed, 0 USDC balance; fiat/USDC still outside escrow | Guest wallet (backend can sign via Privy app secret); `platformAddress` can still edit unfunded escrow roles | Guest controls own wallet; `platformAddress` locked in multi-sig | Guest (`fundEscrow`) or Host/Guest cancel |
| `FUNDED` | Locked in Soroban escrow contract (roles immutable) | **Platform** via `releaseSigner` + `disputeResolver` (and Privy app secret) | **Shared / governed**: escrow locked on-chain; release requires `releaseSigner`; dispute split requires multi-sig `disputeResolver` | Host check-in (off-chain) or pre-check-in cancel (`releaseSigner`) |
| `CHECKED_IN` | Locked in Soroban escrow contract | Same as `FUNDED` | Same as `FUNDED` | Checkout transition (off-chain) |
| `CHECKOUT_REVIEW` | Locked in Soroban escrow contract | Same as `FUNDED` | Same as `FUNDED` | Host (`approveMilestone`) + Platform (`releaseSigner`), auto-release cron (`releaseSigner`), or Host claim (off-chain) |
| `CLAIM_PROPOSED` | Locked in Soroban escrow contract (48h guest response window) | Same as `FUNDED` | Same as `FUNDED` | Guest accept/dispute (`startDispute`) or cron escalation (`startDispute`) |
| `DISPUTE_OPEN` | Locked in Soroban escrow contract (`disputed = true`) | **Platform** (`disputeResolver` can send balance to any address) | **Multi-sig mediator** (`disputeResolver` 2-of-3) | Platform (`disputeResolver` → `resolveDispute`) |
| `RELEASED` | Sent to Guest wallet (`receiver`) + fees to TW & `platformAddress` | Guest wallet (backend still has Privy `raw_sign` today); off-ramp provider during payout | Guest controls own wallet; regulated off-ramp provider handles fiat payout | Terminal (triggers off-ramp payout) |
| `RESOLVED_SPLIT` | Distributed to Host & Guest wallets per split + fees to TW & `platformAddress` | Host/Guest wallets (backend still has Privy `raw_sign` today); off-ramp provider during payout | Host/Guest control own wallets; regulated off-ramp provider handles fiat payouts | Terminal (triggers off-ramp payouts) |
| `CANCELLED` | If never funded: none. If funded before check-in: released to Guest minus on-chain fees | Same as `DRAFT` or `RELEASED` | Same as `DRAFT` or `RELEASED` | Terminal |

#### State & actor diagram

```mermaid
stateDiagram-v2
    [*] --> DRAFT: "Host creates deposit"
    DRAFT --> PENDING_FUND: "Host signs deployEscrow (via TW helper)"
    DRAFT --> CANCELLED: "Cancelled before deploy"
    PENDING_FUND --> FUNDED: "Guest signs fundEscrow (USDC locked)"
    PENDING_FUND --> CANCELLED: "Cancelled before funding"
    FUNDED --> CANCELLED: "Cancel pre-check-in (releaseSigner)"
    FUNDED --> CHECKED_IN: "Check-in confirmed"
    CHECKED_IN --> CHECKOUT_REVIEW: "Checkout window starts"
    CHECKOUT_REVIEW --> RELEASED: "Host approves or window expires (releaseSigner)"
    CHECKOUT_REVIEW --> CLAIM_PROPOSED: "Host submits damage claim (48h window)"
    CLAIM_PROPOSED --> DISPUTE_OPEN: "Guest accepts/disputes or cron escalates (startDispute)"
    DISPUTE_OPEN --> RESOLVED_SPLIT: "Mediator signs resolveDispute (disputeResolver)"
    RELEASED --> [*]
    RESOLVED_SPLIT --> [*]
    CANCELLED --> [*]
```

---

### D4. Network configuration: Testnet now, Mainnet later

**Decision:** Run exclusively on **Stellar Testnet** for the current pilot, E2E verification, and fiat sandbox phase. Enable **Stellar Mainnet** only in a future release after KMS/multi-sig (D2), fail-closed config (`#72`), fiat rails (`#60`–`#65`), and counsel sign-off are complete.

| Parameter | Env var(s) | Testnet (current) | Mainnet (future target) |
| --- | --- | --- | --- |
| **Network selector & passphrase** | `NEXT_PUBLIC_STELLAR_NETWORK`, `STELLAR_NETWORK_PASSPHRASE` | `TESTNET` / `Test SDF Network ; September 2015` | `MAINNET` / `Public Global Stellar Network ; September 2015` |
| **Horizon URL** | `STELLAR_HORIZON_URL` | `https://horizon-testnet.stellar.org` | `https://horizon.stellar.org` (or dedicated RPC/Horizon provider) |
| **USDC issuer** | `STELLAR_USDC_ASSET_ISSUER` (code `USDC`) | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` (Circle Mainnet USDC) |
| **Trustless Work API** | `TRUSTLESS_WORK_API_URL`, `TRUSTLESS_WORK_API_KEY` | `https://dev.api.trustlesswork.com` + Testnet API key (simulated mode refused if `NODE_ENV=production`) | Production Trustless Work Mainnet API URL + production API key (strictly fail-closed) |
| **Sponsor XLM** | `STELLAR_SPONSOR_SECRET_KEY` | Testnet sponsor account (funded via Friendbot/Testnet XLM); covers fee-bumps, reserves, and host 1 XLM deploy balance | Dedicated Mainnet XLM hot wallet with capped balance, automated low-balance alerts, and treasury top-up runbook (`#74`) |
| **`platformAddress` trustline** | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | Funded Testnet account with active Testnet USDC trustline (verified at startup/preflight) | Dedicated Mainnet treasury account with active Circle USDC trustline verified before enabling deposits; never defaults to `releaseSigner` |

---

### D5. Audit trail, retention and access control

#### Events recorded

1. **Off-chain (`AuditEvent` table in Postgres):**
   - Lifecycle transitions (`fromStatus`, `toStatus`, `actorId`, `actorRole`, `depositRequestId`, `createdAt`).
   - Legal consent: `TERMS_ACCEPTED` (`termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`) — mandatory before funding.
   - Compliance & holds (`frontend/server/compliance/audit.ts`, see [compliance-controls.md](../../compliance-controls.md)): `DEPOSIT_HOLD_PLACED`, `DEPOSIT_HOLD_RELEASE_REQUESTED`, `DEPOSIT_HOLD_RELEASED`, `DEPOSIT_HOLD_RELEASE_BLOCKED`, `DEPOSIT_RELEASE_BLOCKED_BY_HOLD`, `DEPOSIT_RELEASE_BLOCKED_KILL_SWITCH`, `SANCTIONS_SCREENING_EVALUATED` (status, provider, reference ID, and normalized reason only — **never** raw screening payloads or sensitive PII).
   - Admin & payment actions: `ADMIN_PAYMENT_INTENT_CREATED`, mediation split approvals, and (once `#60`–`#65` land) payment intent/webhook/payout/ledger events.
2. **On-chain (Stellar ledger + DB references):**
   - `contractId`, `deployTxHash`, `fundTxHash`, `releaseTxHash` / dispute resolution hash (fee-bump envelope hash for sponsored non-deploy ops; inner hash for deploy/unsponsored), plus `releasedToGuestAmount`, `releasedToHostAmount`, and `feesWithheldAmount`.

#### Retention policy

- **Minimum 5 years** from deposit settlement/closure for all `AuditEvent` records, deposit/escrow records, fiscal receipt breakdowns, and on-chain transaction references (aligned with Costa Rica Ley N.º 7786 AML record-keeping and Código de Normas y Procedimientos Tributarios / Ministerio de Hacienda).
- **Legal/sanctions hold extension:** any deposit with an active `LEGAL` or `SANCTIONS` hold is exempt from deletion/archival purge until the hold is formally closed plus the statutory retention window.
- **Immutability & PII hygiene:** `AuditEvent` is append-only (no update/delete API routes). Raw KYC documents and screening match payloads stay segregated in encrypted PII storage (`docs/kyc-pii.md`) and are never written into `AuditEvent.metadata`.

#### Access control (who can read)

| Role | What they can read | Enforcement |
| --- | --- | --- |
| **Guest / Host** | Only their own deposit status, settlement/fiscal receipts, and public Stellar transaction links (`stellar.expert`) | Authenticated session + deposit participant check; no access to internal `AuditEvent` rows or other users' cases |
| **Admin / Mediator (`ADMIN_MEDIATOR`)** | Case details, holds, and audit trail for **assigned cases only** | `isAdminAssignedToCase` check; dual control required to release any hold (`releaseRequestedById !== approverId`) |
| **Compliance / External auditors / Regulators** | Time-bounded, scoped audit exports (CSV/JSON) on formal request | Exported by authorized ops/compliance operator; every export is itself logged |
| **Platform engineers** | No standing read/write access to production PII or audit tables | Audited break-glass procedure only |

---

## What the escrow contract allows

Read from the Trustless Work single-release v1 source, branch `single-release-main`, commit `6e4d40e`. Not yet verified against the deployed WASM hash on Testnet.

| Behaviour | Source |
| --- | --- |
| Once the escrow has a balance, roles, amount, fee, and trustline cannot be changed. Before funding, the `platformAddress` key can change them (the platform address itself stays) | [validators/escrow.rs, L74-L124](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/6e4d40e25057dc51fcffd9c5cbee05eaf369380a/contracts/escrow/src/core/validators/escrow.rs#L74-L124) |
| Every role except the dispute resolver can open a dispute, including the release signer and the platform | [validators/dispute.rs, L90-L112](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/6e4d40e25057dc51fcffd9c5cbee05eaf369380a/contracts/escrow/src/core/validators/dispute.rs#L90-L112) |
| `resolveDispute` checks the signer, the disputed flag, the total, and the number of recipients (up to 50). It does not check who the recipients are | [validators/dispute.rs, L42-L75](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/6e4d40e25057dc51fcffd9c5cbee05eaf369380a/contracts/escrow/src/core/validators/dispute.rs#L42-L75) |
| `withdraw_remaining_funds` lets the dispute resolver move funds to any address when the escrow is disputed, released, or resolved | [dispute.rs, L21-L77](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar/blob/6e4d40e25057dc51fcffd9c5cbee05eaf369380a/contracts/escrow/src/core/dispute.rs#L21-L77) |

---

## Threat model

| Threat | Impact | Current controls (Testnet) | Pre-Mainnet mitigation |
| --- | --- | --- | --- |
| **Key theft** (`EMBEDDED_WALLET_APP_SECRET`, `releaseSigner`, `disputeResolver`, `platformAddress`, `sponsor`) | Theft of user wallets, unauthorized release/dispute redirect, pre-fund role swap, or XLM sponsor drain | Env vars outside git; `assertNonProductionFallback` in prod; `COMPLIANCE_KILL_SWITCH` halts app-initiated releases | KMS/HSM for all platform keys; Stellar 2-of-3 multi-sig on `disputeResolver` & `platformAddress`; Option B (user-authorized signing) removes master user-signing power; capped sponsor XLM balance + alerts |
| **Malicious insider** | Single admin/engineer triggers dispute + resolves to arbitrary address, or lifts compliance hold | Dual control on hold release (`release-guard.ts`); `isAdminAssignedToCase`; `AuditEvent` logging; backend restricts splits to host/guest | Separate operational owners for `releaseSigner` vs `disputeResolver`; on-chain multi-sig so no single person can sign `resolveDispute`; audited break-glass only |
| **Trustless Work API / Horizon outage** | Deposits cannot deploy, fund, release, or resolve during outage | Bounded retries on `429`/`5xx`/network errors (`TrustlessWorkClient`, `fetchWithRetry`); sponsored non-deploy ops bypass TW helper and hit Horizon directly | Monitoring/alerting (`#69`), operational runbook (`#74`), and direct-to-Horizon/Soroban fallback procedure for emergency wind-down |
| **Failed or ambiguous transaction** | Network timeout after submission leaves DB out of sync with on-chain escrow state | `executeEscrowTx` reconciles ambiguous submissions by querying the known transaction hash on Horizon rather than blindly re-signing | Automated reconciliation job (`#65`) comparing DB state, ledger entries, and on-chain escrow balances/flags |
| **Replay / duplicate submission** | Duplicate funding, double release, or duplicate fiat payout | Deterministic `Idempotency-Key` (`rt:<depositId>:<op>`); Stellar sequence numbers prevent XDR replay; deposit state machine guards transitions | Persisted webhook/payment idempotency keys (`#61`) and double-entry ledger uniqueness constraints (`#65`) |

---

## Regulatory assumptions for counsel review (Draft — pending internal review before sending)

> **Status:** Prepared in advance for internal review. **Not yet sent to counsel** — will be finalized together with the fiat layer architecture (`#59`–`#68`) before formal submission. Tracked in [legal-compliance-cr.md](../../legal/legal-compliance-cr.md) and [psav-regulatory-analysis.md](../../legal/psav-regulatory-analysis.md).

1. **PSAV / Ley N.º 7786 (Art. 15 quater) scope:** Confirm whether holding `releaseSigner` and `disputeResolver` (which together can redirect a funded on-chain escrow) plus server-side Privy signing (`EMBEDDED_WALLET_APP_SECRET`) classifies RentTrust as a Virtual Asset Service Provider (*PSAV*) or payment service provider subject to SUGEF registration.
2. **Effect of Option B + multi-sig:** Confirm whether moving user wallets to 2-of-2 user-authorized signing (D3b Option B) and placing `disputeResolver` under multi-sig materially changes the custody/PSAV classification.
3. **Fiat custody boundary:** Confirm that routing all CRC/USD on-ramp (SINPE/card) and off-ramp payouts exclusively through a locally regulated third-party provider keeps fiat custody outside RentTrust's balance sheet and license scope.
4. **Security deposit tax treatment (Hacienda):** Confirm that principal security deposits held in escrow remain exempt from IVA (*garantía en custodia*), while RentTrust issues *Factura Electrónica* only for its platform fee and hosts invoice guests for retained claim amounts.
5. **Audit retention & data privacy (PRODHAB, Ley N.º 8968):** Confirm that a 5-year minimum retention for `AuditEvent` and settlement records (with segregated encrypted KYC/PII and no raw screening payloads in audit logs) satisfies both AML/tax retention and PRODHAB minimization duties.

---

## Consequences

- **Positive:** Faster delivery with audited escrow logic, complete and unambiguous key/custody inventory, clear Testnet→Mainnet boundary, defined audit/retention/access posture, and a concrete threat model before writing the fiat layer.
- **Negative:** Ongoing dependency on Trustless Work availability and its 0.3% protocol fee; `disputeResolver` remains a trust point until multi-sig/governance is implemented; Option B will require UX redesign for flows that currently sign asynchronously for users.
- **Follow-ups:**
  1. Internal review of the regulatory assumptions above, then formal submission to Costa Rica counsel alongside `#59` (fiat provider & SUGEF/PSAV).
  2. Spike Option B (Privy user signers / 2-of-2 quorum) on Testnet.
  3. Implement KMS/HSM, key separation, multi-sig, and rotation runbook before Mainnet (`#74`).
  4. Keep UI, docs, and legal copy strictly consistent with D3a (no "non-custodial" claims).
  5. Verify Trustless Work deployed WASM behaviour on Testnet against commit `6e4d40e`.
  6. Proceed to fiat domain model (`#60`), orchestrator (`#61`), FX/currency (`#64`), and ledger (`#65`).
