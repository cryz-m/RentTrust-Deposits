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
- [ ] Notify lodging hosts in settlement receipts that they must issue a *Factura Electrónica* to the guest for any retained claim amount.

## 4. Consumer Protection & Data Privacy (MEIC / PRODHAB)
- [ ] Maintain immutable `TERMS_ACCEPTED` audit logs (`termsVersion`, `acceptedAt`, `ipAddress`, `userAgent`) prior to escrow funding.
- [ ] Publish clear Spanish terms at `/legal/terms` covering Ley N.º 7472 transparency and Ley N.º 8968 (PRODHAB) data handling.
