# Trustless Work Escrow Role Mapping

RentTrust uses Trustless Work v1 single-release escrows on Stellar. Roles are locked once the escrow is funded. This does not limit where a disputed deposit goes: the platform's release signer can open a dispute and its dispute resolver can send the balance to any address (see [what the escrow contract allows](decisions/0001-custody-escrow-and-regulatory-classification.md#what-the-escrow-contract-allows)). Host and guest wallets are Privy server wallets that the backend signs for (see [ADR 0001](decisions/0001-custody-escrow-and-regulatory-classification.md)), so the app does not describe itself as non-custodial.

| Trustless Work role | Held by | Key source | Signs |
| --- | --- | --- | --- |
| `approver` | Host | Host embedded wallet | `approveMilestone` on a clean checkout |
| `serviceProvider` | Guest | Guest embedded wallet | — (identifies the guest) |
| `receiver` | Guest | Guest embedded wallet | — (receives the release) |
| `releaseSigner` | Platform | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | `releaseFunds` after the host approves or the review window expires |
| `disputeResolver` | Platform (mediator) | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | `resolveDispute` with the final split |
| `platformAddress` | Platform | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | — (receives the platform fee, needs a USDC trustline) |

The host signs `deployEscrow` and the guest signs `fundEscrow`. Either party signs `startDispute` when they open or escalate a claim.

## How a transaction is sent

1. Trustless Work returns `unsignedTransaction` (XDR) for the request.
2. The required signer signs it: users through their embedded wallet (Privy `raw_sign`), platform roles with their secret key.
3. How it is submitted depends on the operation:
   - **Deploy** (`deployEscrow`): the inner signed XDR always goes through `POST /helper/send-transaction`, never fee-bumped. The TW indexer only records escrows that endpoint submitted, and the helper returns the deployed `contractId`. The host pays the network fee from the **1 XLM starting balance** the sponsor funds during onboarding (the account itself and its reserves are sponsored).
   - **Other operations, sponsored**: the sponsor (`STELLAR_SPONSOR_SECRET_KEY`) wraps the signed inner transaction in a fee-bump and submits it **directly to Horizon**. Trustless Work's helper rejects fee-bumps (`STELLAR_TX_FEE_BUMP_REJECTED`). Horizon confirms the inner transaction hash.
   - **Other operations, unsponsored**: the inner signed XDR goes through `POST /helper/send-transaction`.

The hash stored on the escrow record is the submitted envelope's own network hash (the fee-bump hash for sponsored non-deploy operations, the inner hash for deploy and unsponsored operations), except `fundTxHash`: it is always the signed inner hash, the same value the claim records and Horizon indexes, so a funding finished by recovery stores the same kind of hash as a normal one. Without a sponsor, the signed envelope is sent unsponsored. This is only allowed outside production.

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

## One operation at a time, and recovery

Every fund-moving service (deploy, fund, manual/auto release, pre-check-in cancellation, claim acceptance, mediation split, guest dispute and expired-claim escalation) runs under a database claim on its `DepositRequest` (`server/deposits/escrow-operation.ts`):

- **Claim.** A single `updateMany` compare-and-swap sets `escrowOperation` only while it is null and the status is one the operation accepts. For deploy, no escrow record may exist yet. A second request (double click, retry after a timeout, a second cron instance, the escalation cron racing the guest) gets 409 and submits nothing. A request that read the deposit before another one finished also gets 409, because the claim re-checks the status atomically. Every claim carries an opaque token (`escrowOperationToken`), and its writes are fenced on it, so an attempt that was taken over cannot clear or overwrite the newer claim.
- **Hash before submit.** `executeEscrowTx` calls `onSigned` with the signed envelope's inner hash before anything reaches Trustless Work or Horizon. The claim stores it in `escrowOperationTxHash` (the latest hash) and, per step, in `escrowOperationSteps` (`{ "<transaction kind>": "<hash>" }`), so operations with two transactions (release: `approveMilestone` + `releaseFunds`; dispute split: `startDispute` + `resolveDispute`) keep both. `markSubmitting` is a separate signal, called only immediately before a live network submit.
- **Release.** After a success, the claim is cleared once the DB reflects the outcome. After a deterministic failure before any submit (signing, wallet, sponsor/fee-bump, Trustless Work rejection of the unsigned transaction), it is cleared at once. After a failure once a submit may have happened, the claim stays, because the outcome is unknown.
- **Next attempt on a held claim.** The next attempt asks Horizon about every stored step hash:
  - `NOT_FOUND` on any step: 409 until the claim is 15 minutes old (that envelope may still land), then it is taken over.
  - `SUCCESS`: never resubmit that step. Funding finishes its DB writes with the landed hash (`ESCROW_FUNDED` metadata `recovered: true`). The same operation (release, or a cancel that releases) skips a landed `approveMilestone` and submits only the release. A landed `releaseFunds` returns 409 "reconciliation required": the payout may already have been requested and is never repeated. Mediation and claim acceptance skip a landed `startDispute`. A landed first step (`approveMilestone` or `startDispute`) is only resumed once the claim is 15 minutes old: a younger claim may still be signing its second step, so a concurrent request gets 409. Anything else (a landed `resolveDispute`, a deploy, a different operation) returns 409 "reconciliation required".
  - `FAILED`: that envelope cannot land, so its step is redone and the claim is taken over immediately.
  - If the status already moved on (for example the deposit is `RELEASED` but clearing the claim failed), the claim cannot be taken over and the retry gets 409 before any transaction or payout; reconciliation reports the claim as `STUCK_OPERATION`.
- **Reconciliation.** `/api/cron/escrow-reconciliation` runs hourly (`CRON_SECRET` or an `ADMIN_MEDIATOR` session). It compares the DB with Trustless Work balances and flags, and reports `STUCK_OPERATION`, `FUNDED_ON_CHAIN_DB_PENDING`, `BALANCE_UNKNOWN`, `BALANCE_SHORTFALL`, `CHAIN_SETTLED_DB_OPEN`, `FUNDS_LEFT_ON_CHAIN` and `LOOKUP_FAILED`. It pages through both queries (bounded concurrency, row and time budgets) and never reports `ok: true` while rows remain: a partial run returns `complete: false`, `truncated: true` and a `nextCursor` to pass back as `?cursor=`. It answers 500 when anything disagrees or the scan is partial. It never moves funds or changes statuses.
