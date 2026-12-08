# Documentation

Organized by topic. New to the project or want every architecture and legal decision explained without jargon? Start with the **Plain-Language Guides** ([English](guides/how-renttrust-works-en.md) · [Español](guides/como-funciona-renttrust-es.md)).

| Folder | Contents |
| --- | --- |
| [guides/](guides/) | Plain-language ("for dummies") guides in **English** and **Spanish** explaining all decisions, keys, payments, and Costa Rica regulation. |
| [architecture/](architecture/) | Escrow roles and how transactions are signed. |
| [architecture/decisions/](architecture/decisions/) | Architecture decision records (ADRs). |
| [payments/](payments/) | Funding rails (card, SINPE, USDC) and fee policies. |
| [legal/](legal/) | Costa Rica compliance checklist and PSAV / Ley 10961 analysis. Needs counsel sign-off. |
| [accessibility/](accessibility/) | WCAG 2.2 AA static audit of public and guest flows (Spanish). |
| [operations/](operations/) | Runbooks, such as the live Testnet E2E run. |
| [research/](research/) | Background research. |

## ADR index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) | Escrow provider, platform keys, network, audit and custody classification | Accepted (D1, D2, D3a, D4, D5) / Proposed (D3b) |

## Adding an ADR

Copy the structure of ADR 0001 into `architecture/decisions/NNNN-short-title.md` and add it to the index above.
