# Testnet E2E (live)

`frontend/tests-live/testnet-e2e.live.ts` runs the five pilot scenarios (#24) against Stellar Testnet and the Trustless Work dev API. Every returned transaction hash is checked on Horizon (`successful: true`) and logged with a stellar.expert link.

The database stays in memory. Escrow, wallets, fees and signatures are real.

`pnpm test` never runs it. It moves testnet funds and needs credentials.

## Run locally

```bash
cd frontend
RT_TESTNET_E2E=1 pnpm test:testnet
```

Without `RT_TESTNET_E2E=1` or any required variable below, every scenario is reported as skipped, with the reason.

## Required variables

| Variable | What it is |
| --- | --- |
| `TRUSTLESS_WORK_API_KEY` | Dev API key from the Trustless Work dApp |
| `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | Funded testnet account that signs `releaseFunds` |
| `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | Funded testnet account that signs `resolveDispute` |
| `TRUSTLESS_WORK_PLATFORM_ADDRESS` | Testnet account **with a USDC trustline** that receives the platform fee |
| `RT_TESTNET_USDC_FUNDER_SECRET` | Testnet account holding USDC, used to fund each guest (e.g. from the Circle testnet faucet) |
| `STELLAR_SPONSOR_SECRET_KEY` | Optional. A funded sponsor. Without it, Friendbot funds new accounts and transactions go unsponsored |
| `RT_TESTNET_DEPOSIT_AMOUNT` | Optional deposit size per scenario, default `5` (USDC) |

Each scenario creates new host and guest accounts, so a full run spends about 6 × `RT_TESTNET_DEPOSIT_AMOUNT` USDC.

## CI

`.github/workflows/testnet-e2e.yml` runs on `workflow_dispatch` and nightly at 06:00 UTC, using the repository secrets with the same names. If the secrets are missing, the run passes with every scenario skipped. Treat a skipped run as "not verified", not as green.

## Status

The harness is ready, but it has not been run against the live network yet. Doing that needs the credentials above. The acceptance criterion of #24 (all five scenarios on Testnet with verifiable hashes) stays open until a run with those secrets passes.
