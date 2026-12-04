# RentTrust Deposits

Escrow-backed security deposit platform for short-term rentals, built on Next.js, PostgreSQL (Prisma), Trustless Work, and Stellar Testnet.

## Architecture

- `frontend/` — Next.js App Router application, Prisma schema and migrations, server domain services (`server/`), API routes (`app/api/`), and `node:test` unit/E2E suite (`tests/`).
- `docs/` — Architecture and compliance references:
  - `docs/escrow-roles.md` — Escrow roles and milestone responsibilities.
  - `docs/payment-rails.md` — Card/SINPE/USDC funding rails and settlement flow.
  - `docs/legal-compliance-cr.md` — Costa Rica legal consent and compliance notes.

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

4. Vercel Cron (`frontend/vercel.json`) invokes `GET /api/cron/auto-release` every 15 minutes (`*/15 * * * *`) using `Authorization: Bearer <CRON_SECRET>`.
5. Verify deployment health via `GET /api/health` and sponsor XLM balance via `GET /api/stellar/sponsor-health` (authenticated with `CRON_SECRET`).
6. Server logs emit single-line JSON via `logStructured` (`frontend/server/observability/logger.ts`); when `SENTRY_DSN` is set, `captureServerError` forwards error events to Sentry.

## Pilot Test Flow (Stellar Testnet)

1. **Host onboarding:** Host signs in with Email OTP or Google OAuth, registers a property, and generates a deposit link / QR code.
2. **Guest funding:** Guest opens the public deposit link, accepts the legal consent terms, and funds the USDC security deposit on Stellar Testnet with fee sponsorship.
3. **Stay lifecycle:** Deposit transitions through `FUNDED` -> `CHECKED_IN` -> `CHECKOUT_REVIEW`.
4. **Settlement:** Host either approves full release to the guest, proposes a partial damage claim (guest can accept or dispute for mediator review), or lets the review window expire for automatic release by the cron job.
