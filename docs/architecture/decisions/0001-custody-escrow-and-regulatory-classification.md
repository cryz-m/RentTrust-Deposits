# ADR 0001: Escrow provider, platform keys and custody classification

- Status: Accepted for the escrow provider (D1), platform keys (D2) and custody wording (D3a). Proposed for the Mainnet signing model (D3b), pending counsel review.
- Date: 2026-12-06
- Scope: Costa Rica pilot, Stellar Testnet. Required before Mainnet.

## Context

RentTrust holds security deposits for short-term rentals. Three questions decide how much engineering, risk and regulation we carry:

1. Who provides the escrow logic: Trustless Work or our own Soroban contract?
2. Which keys does the platform hold, and what can they do?
3. Can we call the product "non-custodial" when wallets are Privy server wallets?

## Decision

### D1. Use Trustless Work. Do not write our own Soroban escrow.

- Trustless Work already ships single-release escrows on Stellar with roles, milestones and disputes. The `milestone`/`release`/`resolveDispute` flow matches our lifecycle.
- A custom contract needs design, an external audit and ongoing maintenance. The pilot cannot afford that, and a bug in it puts user funds at risk.
- Revisit only if Trustless Work cannot express a required rule or its availability becomes a business risk.

### D2. Platform keys: three escrow roles plus the wallet app secret

| Key | Env var | Can do | Cannot do |
| --- | --- | --- | --- |
| Release signer | `TRUSTLESS_WORK_RELEASE_SIGNER_SECRET` | `releaseFunds` after host approval or review-window expiry | Choose a different recipient or amount |
| Dispute resolver | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | `resolveDispute` with a final split | Act on an escrow that is not disputed |
| Sponsor | `STELLAR_SPONSOR_SECRET_KEY` | Pay fees (fee bump), sponsor accounts and trustlines | Move escrowed funds |
| Wallet app secret | `EMBEDDED_WALLET_APP_SECRET` | Sign any transaction as any user through Privy `raw_sign` (see D3) | Nothing: it is limited only by what a user's own key can do |

The escrow role table is in [escrow-roles.md](../escrow-roles.md).

The wallet app secret is the most powerful key: it can sign as every user, so together with the release signer and dispute resolver the platform can drive the whole fund flow. Among the escrow roles, the dispute resolver is the most powerful: it can split a disputed deposit. Protect all four accordingly (secret manager, no shared dev copy, rotation plan, audit log of every call). The wallet app secret stops being a user-signing key only when D3b moves signing to the user.

### D3. Wallet custody

What the code does today (`frontend/server/wallet/embedded-wallet.ts`):

- Wallets are Privy server wallets (`chain_type: "stellar"`).
- Wallets are created without a user owner or authorization key, so they are app-controlled.
- Our backend signs for the user by calling Privy `raw_sign` with the app secret (HTTP Basic auth). The user does not approve each signature.

Consequence: whoever holds `EMBEDDED_WALLET_APP_SECRET` can sign as any user. A regulator or counsel may therefore treat the platform as **controlling** user assets, even though the escrow itself is on-chain. "Non-custodial" is a legal classification, not a technology label, and this setup is weak evidence for it.

#### D3a. Do not describe the product as "non-custodial" (Accepted)

This follows from the code, not from a legal opinion, so it needs no counsel review.

- Do not use "non-custodial" in user-facing copy, marketing or docs. Describe the model factually: "deposits are held in an on-chain escrow; the platform cannot redirect them to itself."
- Revisit only after D3b moves signing to the user and counsel confirms the classification.

#### D3b. Mainnet signing model (Proposed, pending counsel)

- Keep Privy server wallets for the Testnet pilot only.
- Before Mainnet, choose one path with counsel (see Options below).

## Options considered for wallet custody

| Option | Who controls user keys | Effort | Regulatory outlook |
| --- | --- | --- | --- |
| A. Keep server-side signing (current) | Platform, in practice | None | Highest risk. Treat as custodial and plan for it. |
| B. User-authorized signing (Privy user signers or authorization keys: the user's session or device approves each signature) | User | Medium | Strongest "non-custodial" argument. Recommended target. |
| C. External wallet (Freighter, passkey) | User | Medium-high | Cleanest. Worse onboarding for renters. |

Recommended: B before Mainnet. If counsel says A is acceptable under Ley N.º 7786, record that here and keep the copy factual.

## Regulatory classification (to confirm, not legal advice)

- Engineering position: the platform never holds fiat. Fiat on/off-ramps are regulated third parties (see [payment-rails.md](../../payments/payment-rails.md)). Funds sit in an on-chain escrow whose release rules are fixed at deploy time.
- Open question for counsel: do the release signer and dispute resolver keys, plus server-side wallet signing, make RentTrust a service provider under Ley N.º 7786 (SUGEF) or a payment service provider?
- This item is tracked in [legal-compliance-cr.md](../../legal/legal-compliance-cr.md) section 1. Engineering cannot close it.

## Consequences

- Positive: faster delivery, audited escrow logic, an explicit list of platform keys.
- Negative: dependency on Trustless Work availability and fee (0.3% protocol fee plus our platform fee). The dispute resolver key is a trust point users must accept.
- Follow-ups:
  1. Counsel review of D3b and the SUGEF scope.
  2. Spike option B (Privy user signers) on Testnet.
  3. Key management: secret storage, rotation and audit log for all four D2 keys.
  4. Keep UI and legal copy consistent with D3a.
