# Payment Rails Architecture

> The platform's custody and regulatory classification is **still pending legal advice**. [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) records the platform keys (D2), requires that the product is not described as "non-custodial" (D3a), and leaves the Mainnet signing model (D3b) and the SUGEF scope as open questions for counsel. Fiat custody stays with regulated providers; wallet custody is covered in the ADR.

RentTrust abstracts fiat-to-USDC on-ramps and off-ramps behind `PaymentRailProvider` (`frontend/server/payments/rail-provider.ts`) so the platform never takes custody of guest or host fiat funds.

## Regulated Provider Integration Model

1. **On-Ramp (Fiat -> Guest Stellar USDC)**:
   - **Costa Rica (SINPE / Local Banks)**: Regulated Stellar Anchors implementing **SEP-24** (interactive) or **SEP-6** (programmatic) collect local CRC/USD via SINPE and mint/deliver Testnet or Mainnet USDC directly to `guestPublicKey`.
   - **Global Cards (Visa / Mastercard)**: Providers such as **MoonPay** or **Ramp Network** process card authorization under their own KYC/AML and PCI-DSS scope, delivering USDC straight to the guest's embedded Stellar wallet before `fundDepositEscrow` locks funds into Trustless Work.
2. **Off-Ramp (Stellar USDC -> Fiat Payout)**:
   - After escrow release or dispute resolution, `initiatePayout` delegates USDC-to-fiat settlement to the configured anchor or card payout rail toward the beneficiary's bank or SINPE account.
3. **Testnet Simulation**:
   - `TestnetMockRailProvider` models 0% SINPE fees and 2.9% + $0.30 card fees with deterministic intent IDs, simulated Testnet USDC delivery, and simulated off-ramp settlement.
   - `getPaymentRailProvider` fails closed with `PAYMENT_RAIL_NOT_CONFIGURED` (HTTP 503) in production, because no live rail is implemented yet. It is called before any on-chain release, so a release or split never starts without a payout path. Deployed non-production builds (`NODE_ENV=production`, `APP_ENV=staging`) need `PAYMENT_RAIL_PROVIDER=testnet-mock`; local dev and tests default to the mock.

## Fee Absorption Policies (`FeeAbsorptionPolicy`)

| Policy | Guest Charged | Host Fee | Net USDC to Escrow |
| --- | --- | --- | --- |
| `HOST_ABSORBS` | `grossAmount` | `feeAmount` | `grossAmount` |
| `GUEST_PAYS` | `grossAmount + feeAmount` | `0` | `grossAmount` |
| `PLATFORM_ABSORBS` | `grossAmount` | `0` | `grossAmount` |

- `POST /api/payments/intent` authenticates the caller via `getSessionFromRequest`, validates deposit participation, and returns `{ intent, feeEstimate }`.
