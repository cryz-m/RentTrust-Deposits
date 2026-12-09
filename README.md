# RentTrust Deposits

Escrow-backed security deposit platform for short-term rentals, built on Next.js, PostgreSQL (Prisma), Trustless Work, and Stellar Testnet.

## Architecture

- `frontend/` — Next.js App Router application, Prisma schema and migrations, server domain services (`server/`), API routes (`app/api/`), and `node:test` unit/E2E suite (`tests/`).
- `docs/` — Documentation by topic (index: [docs/README.md](docs/README.md)):
  - `docs/guides/` — Plain-language ("for dummies") guides in English and Spanish explaining all architecture, keys, payments, and regulatory decisions.
  - `docs/architecture/` — Escrow roles and architecture decision records (ADRs).
  - `docs/payments/` — Card/SINPE/USDC funding rails and settlement flow.
  - `docs/legal/` — Costa Rica legal consent and compliance notes.
  - `docs/operations/` — Runbooks, such as the live Testnet E2E run.
  - `docs/research/` — Background research.
  - `docs/grants/` — Grant paperwork, such as the [Instawards SOW](docs/grants/instawards-sow.pdf) (30-day scoped engagement for the Testnet pilot and Costa Rica legal review).
  - `docs/compliance-controls.md` — Holds, sanctions screening, dual control and compliance kill switch.
  - `docs/kyc-pii.md` — KYC identity storage, encryption, access, retention, and notes backfill.

## Local Setup

1. Start local PostgreSQL from `frontend/`:

   ```bash
   cd frontend
   cp .env.example .env
   docker compose up -d
   ```

2. Install dependencies, generate the Prisma client, and apply migrations:

   ```bash
   pnpm install --frozen-lockfile
   pnpm db:generate
   pnpm db:migrate
   ```

3. Start the development server:

   ```bash
   pnpm dev
   ```

4. Run quality checks:

   ```bash
   pnpm typecheck && pnpm lint && pnpm test
   ```

## Staging Deploy (Vercel + Managed PostgreSQL + Cron)

1. Provision a managed PostgreSQL database (Neon, Supabase, or RDS) and configure `DATABASE_URL` (pooled) and `DIRECT_URL` (direct) in Vercel.
2. Set `APP_ENV=staging`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`, `SENTRY_DSN`, and all Auth, R2 storage, Embedded Wallet, Trustless Work, and Stellar Testnet variables from `frontend/.env.example`.
3. Run database migrations against staging:

   ```bash
   pnpm db:migrate:deploy
   ```

4. Vercel Cron (`frontend/vercel.json`) invokes `GET /api/cron/auto-release` every 15 minutes (`*/15 * * * *`) and `GET /api/cron/kyc-retention` daily at 03:00 UTC, using `Authorization: Bearer <CRON_SECRET>`.
5. Verify deployment health via `GET /api/health` and sponsor XLM balance via `GET /api/stellar/sponsor-health` (authenticated with `CRON_SECRET`).
6. Server logs emit single-line JSON via `logStructured` (`frontend/server/observability/logger.ts`); when `SENTRY_DSN` is set, `captureServerError` forwards error events to Sentry.

## Escrow, Wallet and Stellar Configuration

All of these are server-side. In production, missing values fail closed and never fall back to dev keys.

"Production" means `APP_ENV` (or, when unset, `NODE_ENV`) is `production`, `prod` or `mainnet`. A staging deployment with `NODE_ENV=production` and `APP_ENV=staging` runs on Testnet and may use simulated integrations, but the payment rail mock must be enabled explicitly there.

At startup (`frontend/instrumentation.ts`) a production server checks every variable below, and rejects Testnet values on `MAINNET`. If any of these checks fails, the process exits and the server refuses to start. Startup makes no network calls. `GET /api/health` is public and reports the mode of each integration (`live`/`simulated`, `resend`/`simulated`, ...), a `configured` boolean, the missing configuration by name (never by value) and whether `TRUSTLESS_WORK_PLATFORM_ADDRESS` holds a USDC trustline (checked on Horizon, cached for 30 seconds). It answers `503` when something required is missing in production or the trustline is definitively absent; a Horizon outage is reported but does not degrade it.

| Variable | Purpose |
| --- | --- |
| `TRUSTLESS_WORK_API_URL` / `TRUSTLESS_WORK_API_KEY` | Trustless Work v1 API (`https://dev.api.trustlesswork.com` for Testnet, `https://api.trustlesswork.com` for Mainnet) |
| `TRUSTLESS_WORK_PLATFORM_FEE_PERCENT` | Platform fee as a percent (default `1`, max `99`). Trustless Work adds 0.3% |
| `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | Platform key for the `releaseSigner` role |
| `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | Platform key for the `disputeResolver` role |
| `TRUSTLESS_WORK_PLATFORM_ADDRESS` | Receives the platform fee (needs a USDC trustline) |
| `STELLAR_SPONSOR_SECRET_KEY` | Pays fee bumps and sponsors new accounts and USDC trustlines |
| `NEXT_PUBLIC_STELLAR_NETWORK` | `TESTNET` or `MAINNET` (production requires `MAINNET`) |
| `STELLAR_NETWORK_PASSPHRASE` / `STELLAR_HORIZON_URL` | Network override (defaults to Testnet) |
| `STELLAR_USDC_ASSET_ISSUER` | USDC issuer: Testnet `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, Mainnet (Circle) `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` |
| `EMBEDDED_WALLET_PROVIDER=privy`, `EMBEDDED_WALLET_APP_ID`, `EMBEDDED_WALLET_APP_SECRET` | Privy server wallets (Stellar), signed via `raw_sign` |
| `EMAIL_PROVIDER_API_KEY` / `EMAIL_FROM` | Resend. Without a key, emails are simulated and reported as `SIMULATED`; production throws `EMAIL_PROVIDER_NOT_CONFIGURED` and never reports `SENT` |
| `PAYMENT_RAIL_MODE` | `mock`, `sandbox` or `live`. Only `mock` is implemented and it is refused in production (`APP_ENV=production` or MAINNET), so production fails with `PAYMENT_RAIL_NOT_CONFIGURED`. Deployed non-production builds must set `mock` explicitly |
| `SANCTIONS_SCREENING_PROVIDER` | Must be a real provider in production (`noop`/`manual` are rejected at startup) |

See [docs/architecture/escrow-roles.md](docs/architecture/escrow-roles.md) for who signs what and how fees reach the settlement amounts.

Evidence uploads use a presigned PUT that signs `content-length` and `x-amz-checksum-sha256`. After uploading, the client calls `POST /api/evidence/:id/confirm` so the server can re-hash the stored object. Only confirmed evidence can be read or attached to claims.

## Pilot Test Flow (Stellar Testnet)

1. **Host onboarding:** Host signs in with Email OTP or Google OAuth, registers a property, and generates a deposit link / QR code.
2. **Guest funding:** Guest opens the public deposit link, accepts the legal consent terms, and funds the USDC security deposit on Stellar Testnet with fee sponsorship.
3. **Stay lifecycle:** Deposit transitions through `FUNDED` -> `CHECKED_IN` -> `CHECKOUT_REVIEW`.
4. **Settlement:** Host either approves full release to the guest, proposes a partial damage claim (guest can accept or dispute for mediator review), or lets the review window expire for automatic release by the cron job.

Automated live run of the five scenarios: see [docs/operations/testnet-e2e.md](docs/operations/testnet-e2e.md).
