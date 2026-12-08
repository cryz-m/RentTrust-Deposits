# PSAV Regulatory Analysis (Ley N.° 10961 / SUGEF)

> **Plain-language / "For Dummies" summary (including all 6 counsel questions):** [English](../guides/how-renttrust-works-en.md#part-3-costa-rica-law--regulation-ley-10961--psav--sugef--for-dummies) · [Español](../guides/como-funciona-renttrust-es.md#parte-3-regulación-en-costa-rica-ley-10961--psav--sugef--para-dummies)

- Status: Draft for counsel review. **Not legal advice.**
- Date: 2026-12-08
- Scope: Costa Rica pilot, before Stellar Mainnet and live deposits.
- Inputs: statute text in [ley-10961-psav-fuentes.md](ley-10961-psav-fuentes.md), regulatory analysis in [01-financiero-cripto-aml.md](../legal-research/01-financiero-cripto-aml.md), Acuerdo SUGEF 13-19 (v7, 11 Nov 2026), Acuerdo SUGEF 11-18 (v12, 2 Nov 2026), and the platform keys in [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md), [escrow-roles.md](../architecture/escrow-roles.md) and [payment-rails.md](../payments/payment-rails.md).

Statute quotes below come from the official SINALEVI text of Ley 10961. Section numbers follow art. 15 quater of Ley 7786 unless stated.

## Summary

1. Ley 10961 adds art. 15 quater to Ley 7786. Virtual asset service providers (PSAV) must register with SUGEF and meet AML/CFT duties. The law reads "Rige tres meses a partir de su publicación", which puts entry into force at about 19 September 2026. That date is derived from the 19 June 2026 publication reported by secondary sources and is not confirmed officially.
2. **RentTrust has a material risk of being a PSAV.** Item iii of the definition covers "Custodia, depósito, administración o control, por cualquier medio, de activos virtuales". The platform holds the release signer, the dispute resolver and the Privy app secret, which can sign as any user (ADR 0001, D2 and D3).
3. Registration "no representa una autorización de operación". It is a supervision registry, not a licence.
4. Banks and other obligated entities "no podrán mantener relaciones comerciales" with unregistered PSAV, and art. 81 fines the entity that does. **An unregistered RentTrust can lose access to banks, SINPE and anchors.**
5. CONASSIF approved the reform to **Acuerdo SUGEF 13-19 (v7, 11 November 2026)** extending AML/CFT duties to PSAVs (art. 15 quater) with a **6-month adaptation period** (through approx. May 2027; exact *La Gaceta* effective date / *dies a quo* to confirm with counsel/SUGEF). It requires full identification and beneficial-owner verification for **habitual clients** (likely including hosts), sets a **US$1,000** single or monthly-cumulative due-diligence threshold for **occasional clients**, and imposes **Travel Rule** / traceability duties even below US$1,000. However, the operational **SUGEF registration procedure for PSAVs** remains pending publicly because **Acuerdo SUGEF 11-18 (v12, 2 November 2026)** still covers only arts. 15 and 15 bis.

## 1. Classification: is RentTrust a PSAV?

### What the law covers

A PSAV is "cualquier persona física o jurídica que, como negocio, realiza cualquiera de las siguientes actividades u operaciones para sí mismos o en nombre de un tercero". Each activity in that definition maps to a RentTrust flow:

| Activity in art. 15 quater | RentTrust flow | Exposure |
| --- | --- | --- |
| i) "Intercambio entre activos virtuales y monedas de curso legal…" | Fiat to USDC is done by anchors and card providers, not by us | Low, while the rails stay with third parties |
| ii) "Transferencias de activos virtuales" | The platform signs and submits fund, release and resolution transactions | Medium to high |
| iii) "Custodia, depósito, administración o control, por cualquier medio, de activos virtuales" | Release signer, dispute resolver, and server-side signing for every user wallet | **High** |
| iv) "Participación y provisión de servicios financieros relacionados con la emisión, comercialización, la oferta o venta…" | Not applicable: we issue and sell no asset | Low |

"Como negocio" is met: the platform charges `platformFee` on every release.

### Arguments for and against

- **Against PSAV status:** the escrow is an on-chain contract whose roles are locked once it is funded, and fiat never touches the platform. This argument is weak: the platform's release signer can open a dispute and its dispute resolver can then send the funds to any address, including its own ([ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md#what-the-escrow-contract-allows)).
- **For PSAV status:** "control, por cualquier medio" is wide. In practice the platform can sign as both parties (`EMBEDDED_WALLET_APP_SECRET`), decide when funds are released, and set the split in a dispute. A supervisor looks at who can move funds, not at the contract design.
- **Not addressed by the law:** non-custodial software, smart contracts, or small-volume exemptions. Art. 15 quater leaves "el alcance de las actividades establecidas en este artículo" to the CONASSIF regulation; **Acuerdo SUGEF 13-19 (v7)** explicitly treats self-hosted/non-custodial wallets as risk factors (arts. 5 and 21 bis) without creating a blanket smart-contract or small-volume exemption.

### Working position until counsel decides

Treat RentTrust as **a likely PSAV** while option A of ADR 0001 (server-side signing) is in place. Moving to option B (user-authorized signing), and taking dispute resolution away from a platform key, reduces exposure under item iii. They do not remove item ii. Only counsel can say whether they take us out of scope.

## 2. Regulated providers (anchors, card rails)

- Every anchor and card provider must be **registered with SUGEF as a PSAV**. KYC in its home country is not enough. If a provider is unregistered, any regulated entity dealing with us takes on the same risk.
- If RentTrust becomes a registered subject, the ban binds us too: "los sujetos inscritos en los artículos 15, 15 bis, 15 ter y 15 quater, no podrán mantener relaciones comerciales" with unregistered providers.
- Relying on a provider's KYC is regulated: item f) covers "la delegación en terceros, de la debida diligencia del cliente y el beneficiario final" under CONASSIF controls. Under **Acuerdo SUGEF 13-19 (v7, art. 39)**, AML responsibility remains non-delegable even when relying on third-party KYC.
- Before using a global provider (MoonPay, Ramp), confirm through which legal entity it serves Costa Rican residents, and whether that entity is registered.

## 3. AML/KYC duties if RentTrust is a PSAV

Art. 15 quater, items a) to j), plus the paragraphs after them, require:

| Duty | Statute / SUGEF 13-19 anchor | Current state in the product |
| --- | --- | --- |
| Customer and beneficial-owner identification and due diligence | a); SUGEF 13-19 arts. 7–13 | Partial. KYC identity capture exists (encrypted document ID, mediator verification, retention; see [kyc-pii.md](../kyc-pii.md)), but it is not required to fund: `fundDepositEscrow` only checks `TERMS_ACCEPTED`. No beneficial-owner capture. |
| Records that allow transactions to be reconstructed | b), art. 22; SUGEF 13-19 arts. 13, 20 bis | Partial: on-chain hashes, deposit events and `AuditEvent` records for holds, screening decisions and KYC access exist ([compliance-controls.md](../compliance-controls.md)). There is no export for authorities. KYC retention is a configured default (`KYC_RETENTION_DAYS`, 365 days) that has not been validated against the 5-year AML record-keeping duty (Ley 7786 art. 22; SUGEF 13-19 art. 13). |
| PEP controls | c); SUGEF 13-19 art. 15 | Not built |
| New-technology risk controls | d); SUGEF 13-19 art. 6 | Not built |
| Controls on virtual-asset transfers (travel rule, FATF standard) | e), paragraph after j); SUGEF 13-19 art. 21 bis | Not built |
| Controls on reliance on third parties | f); SUGEF 13-19 art. 39 | Not built |
| Enhanced controls for high-risk countries | h); SUGEF 13-19 | Not built |
| Suspicious transaction reports, including attempts, to the UIF-ICD, kept confidential | i), j), art. 25; SUGEF 13-19 art. 23 | No process |
| Documented and updated risk assessment | Paragraph after the definitions; SUGEF 13-19 arts. 5–6 | None |
| Immediate freezing of assets of designated persons, and a ban on dealing with them | Paragraph on transfers, art. 33 bis; SUGEF 13-19 arts. 17, 43 (24h UIF report) | Partial, off-chain only. Admin holds (`DepositHold`, dual control), the release guard and the compliance kill switch block every release path the platform signs ([compliance-controls.md](../compliance-controls.md)). The sanctions screening gate runs only in the auto-release cron, and only a `manual` provider (always pending) and a dev/test no-op exist; there is no real screening provider. The contract has no freeze function. Opening a dispute blocks `releaseFunds`, but we have not designed or tested that as a freeze. |
| Compliance officer, or a structure SUGEF authorises instead | Risk-based paragraph; SUGEF 13-19 arts. 24–27 | Not appointed |
| No clients that are companies with bearer shares | Art. 16 f) | Not checked |

The freezing duty is a design question for the escrow, and should go to an ADR. The rows above were checked against `frontend/` on 2026-12-08; rows marked "Not built" or "No process" have no matching code.

## 4. Limits and thresholds

- **Habitual clients (SUGEF 13-19 v7, arts. 7, 9):** Full identification, verification, and beneficial-owner capture from onboarding. Hosts with recurring deposits will likely be classified as habitual clients.
- **Occasional clients (SUGEF 13-19 v7, art. 7):** Full due diligence is triggered when a single transaction or cumulative transactions within a calendar month equal or exceed **US$1,000**.
- **Transfers below US$1,000 (SUGEF 13-19 v7, art. 21 bis — Travel Rule):** Not a blanket KYC/record exemption; minimum originator/beneficiary traceability data (at least name plus wallet/account or unique reference) is still required, along with policies for self-hosted/non-custodial wallets.
- **Transaction registration (Ley 7786 arts. 20–21, 23, 81):** **US$10,000** (single or multiple transactions). Distinct from the US$1,000 occasional-client KYC threshold.
- **Adaptation window (SUGEF 13-19 v7, Transitorio Único):** 6 months from entry into force of the reform (approx. May 2027 if counted from 11 November 2026; confirm exact *La Gaceta* publication date and whether SUGEF counts from Ley 10961's September 2026 entry into force).
- **Proposed product controls**, to be validated with counsel:
  - full onboarding KYC and beneficial-owner capture for habitual clients (hosts);
  - per-deposit and monthly cumulative aggregation for occasional clients (guests) against the **US$1,000** threshold, plus minimum traceability fields on all transfers;
  - a hard block on funding when required KYC is missing, enforced the same way `TERMS_ACCEPTED` is enforced today;
  - aligning `KYC_RETENTION_DAYS` with the 5-year AML record-keeping duty (Ley 7786 art. 22; SUGEF 13-19 art. 13).

None of these controls is implemented. KYC capture exists but is not a funding precondition. The checklist item is still open in [legal-compliance-cr.md](legal-compliance-cr.md).

## 5. Sanctions (art. 81 as reformed)

| Subject | Breach | Fine |
| --- | --- | --- |
| Art. 14 entities (banks and similar) | Includes dealing with providers that "no mantengan su inscripción vigente ante la Sugef" | 0.5% to 2% of patrimony |
| Art. 15 quater persons (PSAV) | Not registering transactions of US$10,000 or more, or multiple transactions | 5% to 50% of the transaction |
| Art. 15 quater persons (PSAV) | Due diligence, records, PEP, reporting and controls failures; refusing to register; dealing with unregistered providers | 2 to 100 base salaries |

SUGEF or the Dirección Nacional de Notariado imposes the fines. They are due within eight working days, with a 3% monthly surcharge if late. Final sanctions go on a public list.

## 6. Contracts

**With providers**
- Anchors and card rails: a warranty that their SUGEF registration is current, notice if they lose it, termination rights, an allocation of AML duties, cooperation on suspicious reports, and access to KYC records when we rely on them.
- Trustless Work: who is liable if the contract fails, its own regulatory status, protocol fee terms, and an availability commitment.

**With users (host and guest)**
- Describe the platform's role accurately. It holds release and resolution keys, so no "non-custodial" wording (ADR 0001, D3a).
- Mediation rules: deadlines (the current 48 hours), evidence, how the split is decided, and limits of liability.
- KYC consent and data use, under Ley 8968 (PRODHAB), including how long AML records are kept. That retention period overrides deletion requests.
- Consumer transparency under Ley 7472. State that short tourist stays fall outside Ley 7527, which counsel must confirm.
- A right to suspend or refuse a deposit for AML reasons, without telling the user why, as the confidentiality duty in art. 25 requires.

## 7. Questions for counsel

1. Do the release signer, the dispute resolver and server-side wallet signing amount to "control, por cualquier medio" under item iii?
2. If we move to user-authorized signing (ADR 0001, option B), does item ii still apply because the platform submits transactions?
3. Should we register as a PSAV now as a precaution, given that registration is not a licence?
4. Do we need a compliance officer, or can SUGEF authorise a smaller structure at our volume?
5. Under Acuerdo SUGEF 13-19 (v7, 11 November 2026), how do habitual-client KYC (hosts), the US$1,000/month occasional-client threshold (guests), Travel Rule duties (art. 21 bis) alongside a regulated anchor, and the 6-month adaptation deadline apply to RentTrust—and what is the current SUGEF registration procedure/form for art. 15 quater PSAVs given Acuerdo SUGEF 11-18 (v12) still covers only arts. 15 and 15 bis?
6. How do we meet the freezing duty for funds already locked in an on-chain escrow?

## Next steps

| # | Action | Owner |
| --- | --- | --- |
| 1 | Written opinion on questions 1 to 3 | Counsel |
| 2 | Check the printed La Gaceta (Alcance 78) and sign off on the statute text | Counsel |
| 3 | Confirm SUGEF PSAV registration procedure/forms (SUGEF 11-18 gap) and exact 6-month adaptation deadline for SUGEF 13-19 v7 | Legal / product |
| 4 | Get proof of SUGEF registration from every anchor and card provider before Mainnet | Product |
| 5 | Design tiered KYC, caps and a funding block | Engineering |
| 6 | Write an ADR on freezing and AML holds for on-chain escrows | Engineering |

## Sources

- Official: [SINALEVI, Ley 10961](https://sinalevi.go.cr/ResultadosNormativa/Informacion?param1=107347&param2=151588&param3=1), read 2026-12-06.
- Official: [Acuerdo SUGEF 13-19 (v7, 11 Nov 2026)](https://www.sugef.fi.cr/normativa/normativa_vigente/SUGEF%2013-19%20(v7%2011%20de%20noviembre%20de%202026).pdf) and [Acuerdo SUGEF 11-18 (v12, 2 Nov 2026)](https://www.sugef.fi.cr/normativa/normativa_vigente/ACUERDO%20SUGEF%2011-18%20(v12%202%20de%20noviembre%20de%202026).pdf).
- Internal legal research: [01-financiero-cripto-aml.md](../legal-research/01-financiero-cripto-aml.md).
- Statute reproduction checked against the official text: [bufetedecostarica.com](https://bufetedecostarica.com/ley-proveedores-de-servicios-de-activos-virtuales-en-costa-rica-10961/).
- Commentary: [LexLatin](https://lexlatin.com/opinion/costa-rica-proveedores-activos-virtuales-cambio-ley-10961), [Consortium Legal](https://consortiumlegal.com/2026/06/24/regulacion-activos-virtuales-costa-rica/), [KPMG Costa Rica](https://kpmg.com/cr/es/insights/2026/06/newsflash-jun-4.html), [CRHoy](https://crhoy.com/nacionales/nueva-ley-exige-que-proveedores-de-criptomonedas-sean-inscritos-ante-sugef/).
