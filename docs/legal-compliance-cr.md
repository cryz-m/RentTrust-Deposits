# Costa Rica Pre-Mainnet Legal & Compliance Checklist

Internal checklist before enabling Stellar Mainnet and live fiat/USDC deposits in Costa Rica.

## 1. SUGEF & Financial Regulation (Ley N.º 7786)
- [ ] Confirm non-custodial / escrow architecture review with local counsel (PSAV / Ley 7786 scope).
- [ ] Verify SINPE Móvil and card payment processor (on/off-ramp) holds active local registration and AML/KYC controls.
- [ ] Enforce per-transaction and monthly volume thresholds aligned with Costa Rica compliance tiers.

## 2. Municipal License & Lodging Eligibility
- [ ] Require host declaration of active municipal business license (*patente municipal*) and ICT / Costa Rica lodging registration where applicable.
- [ ] Validate property stays are short-term / tourist lodging with fixed check-in and check-out dates (Ley N.º 7527 exclusion).

## 3. Ministerio de Hacienda (Electronic Invoicing & Tax)
- [ ] Keep security deposits segregated as **Garantía en custodia (exenta de IVA)** — never book principal deposits as platform revenue.
- [ ] Configure platform electronic invoicing (*Factura Electrónica*) for any platform service fees charged in Costa Rica.
- [x] Notify lodging hosts in settlement receipts that they must issue a *Factura Electrónica* to the guest for any retained claim amount.
  - Evidence: `buildFiscalReceiptBreakdown` (`frontend/lib/legal-cr.ts`) is included in `DEPOSIT_RELEASED` and `DISPUTE_RESOLVED` emails, together with the platform and network fee lines (`tests/legal-consent.test.ts`).

## 4. Consumer Protection & Data Privacy (MEIC / PRODHAB)
- [x] Maintain immutable `TERMS_ACCEPTED` audit logs (`termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`) prior to escrow funding.
  - Evidence: funding is refused without the event (`frontend/server/deposits/escrow.ts`, `tests/legal-consent.test.ts`).
- [ ] Publish clear Spanish terms at `/legal/terms` covering Ley N.º 7472 transparency and Ley N.º 8968 (PRODHAB) data handling.

## Ownership

Unchecked items need sign-off from Costa Rican legal/fintech counsel before Mainnet. Engineering cannot close them. Record the reviewer and date next to each item when it is cleared.
