# Trustless Work Escrow Role Mapping

RentTrust uses Trustless Work single-release smart escrows on Stellar Testnet. Each RentTrust participant maps to the six Trustless Work escrow roles as follows:

| Trustless Work Role | RentTrust Role | Stellar Public Key Source | Responsibility |
| --- | --- | --- | --- |
| `approver` | `HOST` | Host embedded/connected wallet | Approves the checkout inspection milestone when the stay completes without damage. |
| `serviceProvider` | `GUEST` | Guest embedded/connected wallet | Deposits the security funds and fulfills the stay milestone. |
| `releaseSigner` | `HOST` / `Platform` | Host wallet (or `TRUSTLESS_WORK_PLATFORM_ADDRESS` for auto-release) | Signs the final fund release transaction once the milestone is approved. |
| `disputeResolver` | `ADMIN_MEDIATOR` | `TRUSTLESS_WORK_DISPUTE_RESOLVER_ADDRESS` | Arbitrates open disputes and submits split distributions between `GUEST` and `HOST`. |
| `platformAddress` | `Platform` | `TRUSTLESS_WORK_PLATFORM_ADDRESS` | Receives the platform fee configured via `TRUSTLESS_WORK_PLATFORM_FEE_BPS`. |
| `receiver` | `GUEST` | Guest embedded/connected wallet | Default recipient of the returned security deposit on a clean checkout release. |

## Lifecycle Notes

1. **Deploy & Fund**: `deployEscrow` registers all six roles on-chain; `fundEscrow` locks the `GUEST` deposit into the Stellar escrow contract.
2. **Normal Checkout**: `HOST` calls `changeMilestoneStatus` and `approveMilestone`, then `releaseSigner` executes `releaseFunds` to return the deposit to `receiver` (`GUEST`).
3. **Dispute**: Either `HOST` or `GUEST` calls `startDispute`, locking funds until `ADMIN_MEDIATOR` (`disputeResolver`) executes `resolveDispute` with the final `GUEST` / `HOST` split.
