# Documentation

Organized by topic. Start with the ADRs if you need to know why something is built the way it is.

| Folder | Contents |
| --- | --- |
| [architecture/](architecture/) | Escrow roles and how transactions are signed. |
| [architecture/decisions/](architecture/decisions/) | Architecture decision records (ADRs). |
| [payments/](payments/) | Funding rails (card, SINPE, USDC) and fee policies. |
| [legal/](legal/) | Costa Rica compliance checklist. Needs counsel sign-off. |
| [operations/](operations/) | Runbooks, such as the live Testnet E2E run. |
| [research/](research/) | Background research. |

## ADR index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) | Escrow provider, platform keys and custody classification | Accepted (D1, D2, D3a) / Proposed (D3b) |

## Adding an ADR

Copy the structure of ADR 0001 into `architecture/decisions/NNNN-short-title.md` and add it to the index above.
