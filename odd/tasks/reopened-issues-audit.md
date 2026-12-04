# Reopened issues audit (#3 #5 #6 #7 #8 #10 #19 #21 #22 #23 #24)

Objective: fix every finding in the reopen comments of 2026-12-04, removing fake crypto, mocks that hide broken contracts, and auth bypasses.
Branch: `fix/reopened-issues-audit` (from `feat/public-catalog`) · Delivery: ask-on-risk · Test runner: `pnpm test` (node:test, frontend/)

## Specs

- S1 (#3). Remove the `x-actor-id` / `x-actor-role` header fallback; evidence access only via signed session. Bind size and sha256 into the presigned PUT, and verify the stored object (size + sha256) server-side after upload before it can be read or used. Tests for spoofing and altered object.
- S2 (#5). Wallet signing must produce a valid Stellar transaction signature (Stellar SDK), and `ensureUsdcTrustline` must create a real `changeTrust` (sponsored) instead of returning `{ready:true}`.
- S3 (#6). Fee-bump and sponsored account + USDC trustline built as real XDR envelopes with the Stellar SDK (`FeeBumpTransaction`, `beginSponsoringFutureReserves`/`createAccount`/`changeTrust`/`endSponsoringFutureReserves`).
- S4 (#7). Trustless Work payloads match the Swagger (`dev.api.trustlesswork.com/docs-json`): deploy `signer`; fund `amount`; approve `approver`; release `releaseSigner`; change-status `serviceProvider`/`newStatus`/`newEvidence`; dispute `signer`; resolve `distributions` array of `{address, amount}`; get-escrow `/helper/get-escrow-by-contract-ids`. Signed XDR submitted via `/helper/send-transaction`. Contract tests validate request bodies.
- S5 (#8). `platformFee` is a percent (1 = 1%); trustline `{address, symbol}`; fund sends `amount`.
- S6 (#10). Release amounts are net of platform fee + Trustless Work fee (0.3%); DB and payout use the net amount.
- S7 (#19). Guest ACCEPT runs `startDispute` → `resolveDispute` signed by the dispute resolver with a distributions array; `reviewDeadlineAt` persisted on claim creation; claims past deadline escalate to mediation (48h).
- S8 (#21). Mediation opens the dispute if needed, signs as dispute resolver, distributions array, amounts net of fees.
- S9 (#22). Links use `/d/${slug}`; `ARRIVAL_WINDOW_OPEN` and `CHECKOUT_REVIEW_REMINDER` are triggered; host notified on guest reject/accept. Tests for routes and sends.
- S10 (#23). Real fiscal receipt with breakdown (custody / retained / fee / invoice notice) exposed via page or endpoint and included in release + resolution emails.
- S11 (#24). Opt-in Testnet E2E harness using real Trustless Work API key + funded accounts, reporting explorer tx hashes; manual/nightly CI workflow. Cannot be proven green without real credentials.
- S12. No mock/simulated path may report success silently in production: simulated modes must be explicit and blocked when `NODE_ENV=production`.

## Tasks

| ID | Specs | Route | Status | Commit |
|----|-------|-------|--------|--------|
| T1 | S1 | inline | pending | |
| T2 | S2 S3 S12 | inline | pending | |
| T3 | S4 S5 S6 S7 S8 S12 | inline | pending | |
| T4 | S9 S10 | inline | pending | |
| T5 | S11 | inline | pending | |

## Log

- L1 (2026-12-04, user): "se reabrieron issues revisalas y revisa que no hayan mockups y cosas raras audita y fixea"
- L2: Baseline `pnpm test` 94/94 pass on `feat/public-catalog` HEAD b85cd96. Uncommitted user work in `frontend/app/page.tsx` and `next-env.d.ts` left untouched.
- L3: Extra finding: evidence upload components swallow PUT failures (`.catch(() => null)`), so evidence is registered even if never uploaded. Folded into T1.
