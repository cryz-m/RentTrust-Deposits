# Documentation

Organized by topic. New to the project or want every architecture and legal decision explained without jargon? Start with the **Plain-Language Guides** ([English](guides/how-renttrust-works-en.md) · [Español](guides/como-funciona-renttrust-es.md)).

| Folder | Contents |
| --- | --- |
| [guides/](guides/) | Plain-language ("for dummies") guides in **English** and **Spanish** explaining all decisions, keys, payments, and Costa Rica regulation. |
| [architecture/](architecture/) | Escrow roles and how transactions are signed. |
| [architecture/decisions/](architecture/decisions/) | Architecture decision records (ADRs). |
| [payments/](payments/) | Funding rails (card, SINPE, USDC) and fee policies. |
| [legal/](legal/) | Costa Rica compliance checklist ([legal-compliance-cr.md](legal/legal-compliance-cr.md)), PSAV / Ley 10961 analysis ([psav-regulatory-analysis.md](legal/psav-regulatory-analysis.md)) and statute sources ([ley-10961-psav-fuentes.md](legal/ley-10961-psav-fuentes.md)). Needs counsel sign-off. |
| [legal-research/](legal-research/) | Spanish legal research memos for review by a Costa Rican lawyer: finance, crypto and AML (01), consumer, data and contracts (02), lodging, taxes and municipal (03). Files: [01](legal-research/01-financiero-cripto-aml.md), [02](legal-research/02-consumo-datos-contratos.md), [03](legal-research/03-hospedaje-tributos-municipal.md). Consolidated memo: [legal-research-cr.md](legal-research-cr.md). |
| [accessibility/](accessibility/) | WCAG 2.2 AA static audit of public and guest flows (Spanish). |
| [operations/](operations/) | Runbooks, such as the live Testnet E2E run ([testnet-e2e.md](operations/testnet-e2e.md)). |
| [research/](research/) | Background research, such as [arrendamiento-costa-rica.md](research/arrendamiento-costa-rica.md) (landlord, tenant and intermediary in Costa Rica). |
| [security/](security/) | Security and privacy runbooks and notes: [breach-response.md](security/breach-response.md), [rate-limiting.md](security/rate-limiting.md) and [issue-77-rate-limiting.md](security/issue-77-rate-limiting.md). |

## Top-level documents

| Document | Contents |
| --- | --- |
| [compliance-controls.md](compliance-controls.md) | Deposit holds, sanctions screening, dual control, release guard and compliance kill switch. |
| [kyc-pii.md](kyc-pii.md) | KYC identity storage, encryption, access, retention and notes backfill. |
| [legal-research-cr.md](legal-research-cr.md) | Consolidated legal memo for Costa Rica, for counsel review. |

## ADR index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) | Escrow provider, platform keys, network, audit and custody classification | Accepted (D1, D2, D3a, D4, D5) / Proposed (D3b) |

## Adding an ADR

Copy the structure of ADR 0001 into `architecture/decisions/NNNN-short-title.md` and add it to the index above.
