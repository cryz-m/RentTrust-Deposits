# Trustless Work Escrow Role Mapping

RentTrust uses Trustless Work v1 single-release escrows on Stellar. Roles are fixed at deploy time, so the platform cannot change who receives funds after deploy. Host and guest wallets are Privy server wallets that the backend signs for (see [ADR 0001](decisions/0001-custody-escrow-and-regulatory-classification.md)), so the app does not describe itself as non-custodial.

| Trustless Work role | Held by | Key source | Signs |
| --- | --- | --- | --- |
| `approver` | Host | Host embedded wallet | `approveMilestone` on a clean checkout |
| `serviceProvider` | Guest | Guest embedded wallet | — (identifies the guest) |
| `receiver` | Guest | Guest embedded wallet | — (receives the release) |
| `releaseSigner` | Platform | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | `releaseFunds` after the host approves or the review window expires |
| `disputeResolver` | Platform (mediator) | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | `resolveDispute` with the final split |
| `platformAddress` | Platform | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | — (receives the platform fee, needs a USDC trustline) |

The guest signs `deployEscrow`, `fundEscrow` and, when they object to a claim, `startDispute`. The host signs `startDispute` when a claim escalates without an answer.

## How a transaction is sent

1. Trustless Work returns `unsignedTransaction` (XDR) for the request.
2. The required signer signs it: users through their embedded wallet (Privy `raw_sign`), platform roles with their secret key.
3. The sponsor (`STELLAR_SPONSOR_SECRET_KEY`) wraps it in a fee-bump transaction, so users never need XLM.
4. `POST /helper/send-transaction` submits it. The stored hash is the envelope's own network hash.

Without a sponsor, the signed envelope is sent unsponsored. This is only allowed outside production.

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
