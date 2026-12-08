# Trustless Work Escrow Role Mapping

RentTrust uses Trustless Work v1 single-release escrows on Stellar. Roles are locked once the escrow is funded. This does not limit where a disputed deposit goes: the platform's release signer can open a dispute and its dispute resolver can send the balance to any address (see [what the escrow contract allows](decisions/0001-custody-escrow-and-regulatory-classification.md#what-the-escrow-contract-allows)).

In Testnet/dev, wallets may use deterministic dev keys (`DeterministicTestnetWalletProvider`) or Privy server wallets for pilot compatibility. In **production (`NODE_ENV=production`) and Mainnet (`NEXT_PUBLIC_STELLAR_NETWORK=MAINNET`)**, the runtime fails closed:
- `EMBEDDED_WALLET_PROVIDER=privy` with valid credentials is strictly required (deterministic fallback is disabled).
- `USER_WALLET_SIGNING_MODE` defaults to `"user-controlled"`, rejecting server-side `signUserTransactionXdr` calls unless explicit per-transaction `userSignatureAuthorization` is supplied or `USER_WALLET_SIGNING_MODE=server-custodial-psav` is explicitly opted in.
- `validatePlatformRoleSeparation()` / `assertDistinctPlatformRoles()` enforces that `releaseSigner` and `disputeResolver` resolve to distinct Stellar public keys in every environment, and in production/Mainnet also requires `TRUSTLESS_WORK_PLATFORM_ADDRESS` to be explicitly configured and distinct from `disputeResolver`.

## Role → Key → Signing Authority → Separation Control

| Role | Held by | Key source | Signing authority (can sign / execute) | Separation & fail-closed control |
| --- | --- | --- | --- | --- |
| `approver` | Host | Host embedded wallet (Privy `walletId`; dev deterministic outside prod/Mainnet) | `deployEscrow`, `approveMilestone`, `startDispute` | Production/Mainnet enforces Privy provider + `userSignatureAuthorization` unless `USER_WALLET_SIGNING_MODE=server-custodial-psav`; never shares platform role keys |
| `serviceProvider` | Guest | Guest embedded wallet (Privy `walletId`; dev deterministic outside prod/Mainnet) | `fundEscrow`, `changeMilestoneStatus`, `startDispute` | Same user-wallet fail-closed policy as `approver`; identifies guest party on-chain |
| `receiver` | Guest | Guest embedded wallet | — (receives `releaseFunds` payout) | Bound to guest public key at deploy; locked on funding |
| `releaseSigner` | Platform | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` (prod/Mainnet) | `releaseFunds` after host approval or review-window expiry; can call `startDispute` | `assertDistinctPlatformRoles()` rejects identical key with `disputeResolver` in **all** environments (`PlatformRoleSeparationError`) |
| `disputeResolver` | Platform (mediator) | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` (prod/Mainnet) | `resolveDispute` (final split), `withdraw_remaining_funds` | Must be distinct from `releaseSigner` in all envs, and distinct from `platformAddress` in prod/Mainnet; requires separate operational custody (KMS / Stellar 2-of-3 multisig / external custodian) before Mainnet |
| `platformAddress` | Platform (treasury) | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | — (receives `platformFee` in USDC; pre-fund role edits unused in app; can call `startDispute`) | Required explicitly in prod/Mainnet (no fallback to `releaseSigner`) and must be distinct from `disputeResolver`; needs active USDC trustline |
| `sponsor` *(non-escrow)* | Platform (infra) | `STELLAR_SPONSOR_SECRET_KEY` | Fee-bump wrapper (`wrapFeeBumpTransaction`), sponsored account creation/USDC trustline, host 1 XLM top-up | Refused fallback in prod (`assertNonProductionFallback`); cannot sign escrow releases or move escrowed USDC |

The host signs `deployEscrow` and the guest signs `fundEscrow`. Either party signs `startDispute` when they open or escalate a claim.

## Binary Regulatory Decision Gate (Pre-Mainnet Blocker)

Before enabling Stellar Mainnet or live production funds, a formal business + legal sign-off is required between two mutually exclusive models (reflected in `USER_WALLET_SIGNING_MODE`):

1. **Option A — User-Controlled Signing (`USER_WALLET_SIGNING_MODE=user-controlled`, default):**
   - Complete Privy 2-of-2 key quorum / passkey user-authorized signing flows (tracked in spikes `#124`–`#128`) so every `deployEscrow`, `fundEscrow`, `approveMilestone`, and `startDispute` carries verifiable `userSignatureAuthorization`.
   - Combined with independent operational custody separation between `releaseSigner` and `disputeResolver` (dedicated KMS roles, Stellar 2-of-3 multisig, or independent external mediator/custodian), this sustains a non-custodial user-wallet posture.
2. **Option B — Explicit Server-Custodial PSAV Mode (`USER_WALLET_SIGNING_MODE=server-custodial-psav`):**
   - Explicitly opt in to server-initiated user signing **only after** obtaining PSAV / Ley N.º 7786 (SUGEF) registration, licensing, and full custodial compliance controls.
   - Until Option A (`#124`–`#128`) or Option B registration is finalized, the app must NOT claim "non-custodial" status in user-facing copy (see [ADR 0001](decisions/0001-custody-escrow-and-regulatory-classification.md)).

## How a transaction is sent

1. Trustless Work returns `unsignedTransaction` (XDR) for the request.
2. The required signer signs it: users through their embedded wallet (Privy `raw_sign`), platform roles with their secret key.
3. How it is submitted depends on the operation:
   - **Deploy** (`deployEscrow`): the inner signed XDR always goes through `POST /helper/send-transaction`, never fee-bumped. The TW indexer only records escrows that endpoint submitted, and the helper returns the deployed `contractId`. The host pays the network fee from the **1 XLM starting balance** the sponsor funds during onboarding (the account itself and its reserves are sponsored).
   - **Other operations, sponsored**: the sponsor (`STELLAR_SPONSOR_SECRET_KEY`) wraps the signed inner transaction in a fee-bump and submits it **directly to Horizon**. Trustless Work's helper rejects fee-bumps (`STELLAR_TX_FEE_BUMP_REJECTED`). Horizon confirms the inner transaction hash.
   - **Other operations, unsponsored**: the inner signed XDR goes through `POST /helper/send-transaction`.

The stored hash is the submitted envelope's own network hash (the fee-bump hash for sponsored non-deploy operations, the inner hash for deploy and unsponsored operations). Without a sponsor, the signed envelope is sent unsponsored. This is only allowed outside production.

## Fees and settlement

- `platformFee` is a percent (`TRUSTLESS_WORK_PLATFORM_FEE_PERCENT`, default `1`). Trustless Work also takes a 0.3% protocol fee.
- Both are deducted on-chain at release or resolution. Records store the **net** amounts (`releasedToGuestAmount`, `releasedToHostAmount`) and `feesWithheldAmount`.
- To split funds, the escrow must be disputed first. `resolveDispute` distributions must add up to the post-fee balance, read live from `GET /helper/get-escrow-by-contract-ids`.

## Lifecycle

1. **Deploy & fund**: the guest deploys with the roles above and funds the escrow.
2. **Clean checkout**: the host approves the milestone, then the platform release signer releases to the guest.
3. **Partial claim**: the guest has 48 hours to answer.
   - If the guest accepts, they open the dispute and the platform resolves the agreed split.
   - If the guest disputes, the dispute opens and a mediator decides the split, which the platform resolver signs.
   - If the guest does not answer, the cron escalates the claim to mediation.
4. **Cancellation before check-in**: a full release to the guest, minus on-chain fees.
