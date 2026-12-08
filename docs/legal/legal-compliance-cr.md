# Costa Rica Pre-Mainnet Legal & Compliance Checklist

Internal checklist before enabling Stellar Mainnet and live fiat/USDC deposits in Costa Rica.

## 1. SUGEF & Financial Regulation (Ley N.º 7786)
- [ ] Confirm the custody classification with local counsel (PSAV / Ley 7786 scope): on-chain escrow, platform release and dispute keys, and server-side wallet signing. See [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md).
  - Statute text and references: [`ley-10961-psav-fuentes.md`](ley-10961-psav-fuentes.md). Art. 15 quater covers "control, por cualquier medio, de activos virtuales", so the platform-held release and dispute keys must be assessed.
  - Analysis and questions for counsel: [`psav-regulatory-analysis.md`](psav-regulatory-analysis.md).
- [ ] Verify SINPE Móvil and card payment processor (on/off-ramp) holds active local registration and AML/KYC controls.
- [ ] Enforce KYC, Travel Rule, and transaction-registration thresholds under Acuerdo SUGEF 13-19 (v7, arts. 7 & 21 bis) and Ley 7786 (arts. 20–21): full KYC for habitual clients, US$1,000/month occasional-client threshold with below-threshold traceability, and US$10,000 cash/transaction registration.

## 2. Municipal License & Lodging Eligibility
- [ ] Require host declaration of active municipal business license (*patente municipal*) and ICT / Costa Rica lodging registration where applicable.
- [ ] Validate property stays are short-term / tourist lodging with fixed check-in and check-out dates (Ley N.º 7527 exclusion).

## 3. Ministerio de Hacienda (Electronic Invoicing & Tax)
- [ ] Keep security deposits segregated as **Garantía en custodia (exenta de IVA)** — never book principal deposits as platform revenue.
- [ ] Configure platform electronic invoicing (*Factura Electrónica*) for any platform service fees charged in Costa Rica.
- [x] Notify lodging hosts in settlement receipts that they must issue a *Factura Electrónica* to the guest for any retained claim amount.
  - Evidence: `buildFiscalReceiptBreakdown` (`frontend/lib/legal-cr.ts`) is included in `DEPOSIT_RELEASED`, `DISPUTE_RESOLVED`, `CLAIM_ACCEPTED_BY_GUEST` / `CLAIM_ACCEPTED_RECEIPT` emails, and the guest UI receipt (`frontend/components/guest-payment-flow.tsx`), together with the platform and network fee lines (`tests/legal-consent.test.ts`, `tests/claim-response.test.ts`).

## 4. Consumer Protection & Data Privacy (MEIC / PRODHAB)
- [x] Maintain immutable `TERMS_ACCEPTED` audit logs (`termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`) prior to escrow funding.
  - Evidence: funding is refused without the event (`frontend/server/deposits/escrow.ts`, `tests/legal-consent.test.ts`).
- [x] Publish clear Spanish terms at `/legal/terms` covering Ley N.º 7472 transparency and Ley N.º 8968 (PRODHAB) data handling.
  - Evidence: `frontend/app/legal/terms/page.tsx` covers Ley N.º 7527, Ley N.º 7472 (MEIC), Ministerio de Hacienda custody/invoice separation, and Ley N.º 8968 (PRODHAB) data handling.

## Ownership

Unchecked items need sign-off from Costa Rican legal/fintech counsel before Mainnet. Engineering cannot close them. Record the reviewer and date next to each item when it is cleared.
