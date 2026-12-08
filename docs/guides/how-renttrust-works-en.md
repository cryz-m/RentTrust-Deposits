# How RentTrust Works — Plain-Language Guide ("For Dummies")

> **Versión en Español:** [Cómo Funciona RentTrust (Guía para Dummies)](como-funciona-renttrust-es.md)  
> **Technical & legal sources:** [ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) · [Escrow Roles](../architecture/escrow-roles.md) · [Payment Rails](../payments/payment-rails.md) · [PSAV Analysis](../legal/psav-regulatory-analysis.md)

This guide explains **every architectural and regulatory decision** in RentTrust in plain English — with everyday analogies, zero unexplained jargon, and direct answers to every open question.

---

## The 30-Second Big Picture

RentTrust manages **security deposits for short-term rentals** (like a damage deposit when you rent a vacation home).

Instead of putting the guest's deposit into RentTrust's own bank account, the money is locked inside a **digital safe (an on-chain escrow)** on the Stellar blockchain using **USDC** (a digital dollar always worth ~$1 USD).

- If the stay goes smoothly, the safe returns the deposit to the guest.
- If something breaks, the host can file a claim; the guest has 48 hours to agree or dispute it, and a mediator decides the fair split.
- **Right now we are on Stellar Testnet** (play/test money for our Costa Rica pilot). Before touching **Mainnet** (real money), legal counsel must sign off on a few key items listed below.

---

## Part 1: The 3 Core Architecture Questions & Decisions (ADR 0001)

[ADR 0001](../architecture/decisions/0001-custody-escrow-and-regulatory-classification.md) asks three foundational questions. Here is each question, the exact decision we made, and **why**.

### Question 1: Who provides the digital safe (escrow) — Trustless Work or our own Soroban contract?

- **Short answer (Accepted — Decision D1):** **Use Trustless Work. Do NOT build our own smart contract.**
- **What this means in plain English:**
  - A "Soroban contract" is custom code we would write from scratch to act as our digital safe on the Stellar blockchain.
  - **Trustless Work** is a specialized provider that already built and shipped this exact digital safe, complete with roles, deposit/release steps, and dispute resolution.
- **Why we chose Trustless Work:**
  - Writing our own digital safe from scratch takes months, requires paying for an expensive external security audit, and requires permanent maintenance.
  - **One single bug in a custom contract could permanently lose real user money.**
- **The trade-off:**
  - We depend on Trustless Work staying online, and Trustless Work charges a **0.3% protocol fee** (on top of RentTrust's own platform fee).
  - We will only reconsider building our own contract if Trustless Work cannot support a rule we need or becomes a reliability risk.

---

### Question 2: Which secret keys does RentTrust hold, and what can each key do?

- **Short answer (Accepted — Decision D2):** RentTrust's backend holds **4 secret keys**. Each key has a specific job — and one of them (the wallet app secret) is currently much more powerful than the others.

| # | Key name (and env var) | Everyday analogy | What it CAN do | What it CANNOT do |
| --- | --- | --- | --- | --- |
| 1 | **Release signer** (`TRUSTLESS_WORK_RELEASE_SIGNER_SECRET`) | **The "return deposit" button** | Release the deposit back to the guest once the host approves checkout or the review window expires. | Change who receives the money or the amount in a normal release. It can open a dispute. |
| 2 | **Dispute resolver** (`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`) | **The referee / judge** | Only when a deposit is actively disputed, sign the final split (e.g., 30% to host, 70% to guest). The contract lets it pay **any address**. | Move a deposit before a dispute is open. |
| 3 | **Sponsor** (`STELLAR_SPONSOR_SECRET_KEY`) | **The one who pays postage stamps** | Pay tiny Stellar network fees (gas) and sponsor new accounts/USDC trustlines so guests and hosts never need to buy crypto (XLM). | Touch or move the deposit money itself. |
| 4 | **Wallet app secret** (`EMBEDDED_WALLET_APP_SECRET`) | **The master key (most powerful today)** | Sign *any* blockchain transaction as *any* user through Privy (`raw_sign`). | **Nothing limits it** beyond what a user's own wallet can do. |

- **Why this matters:**
  - Because key #4 can sign on behalf of both the guest and the host, **holding all 4 keys together gives the platform huge power over the entire money flow**.
  - **Keys #1 and #2 together are enough to redirect a deposit:** #1 opens a dispute and #2 sends the money to any address, with no signature from the guest or the host.
  - **How they must be protected (decided in ADR 0001, D2; not implemented yet):** Store all 4 in a proper secret manager, never use shared developer copies in production, maintain a key-rotation plan, and write an audit log every time a key is used. The decision is made. Secret storage, rotation and the audit log are still pending (see Part 4).
  - Key #4 only stops being a "master user-signing key" once we move signing to the user (see Question 3 below).

---

### Question 3: Can we call RentTrust "non-custodial" when wallets are Privy server wallets?

- **Short answer:** **NO — do NOT call RentTrust "non-custodial" today.**
- **What "non-custodial" actually means:**
  - "Non-custodial" is a **legal classification**, not a tech buzzword. It means: *"Only the user holds the key to their wallet; the company literally cannot move the user's money without the user's personal approval."*
- **What our code actually does today** (`frontend/server/wallet/embedded-wallet.ts`):
  - When a host or guest signs up, RentTrust creates a **Privy server wallet** for them.
  - That wallet is created **without** a user-controlled owner/authorization key.
  - When a transaction needs to be signed, our backend calls Privy (`raw_sign`) using the master key (#4) and signs **automatically for the user**, without asking the user to approve each signature.
- **Decision D3a — What we say today (Accepted — effective immediately):**
  - **Never use the word "non-custodial"** in the app UI, marketing, terms, or docs.
  - Instead, state the exact factual truth:
    > *"Deposits are held in an on-chain escrow; RentTrust holds the keys that release them and resolve disputes."*
  - We can only revisit this wording after we move signing to the user **and** legal counsel confirms the classification.
- **Decision D3b — What we do before Mainnet / real money (Proposed — pending legal counsel):**
  - Keep Privy server wallets **only for the Testnet pilot** (test funds).
  - Before launching on **Mainnet** (real funds), pick one of three paths with legal counsel:

| Option | Who approves each transaction? | Engineering effort | UX for normal renters | Legal / regulatory outlook |
| --- | --- | --- | --- | --- |
| **A. Keep server-side signing (current)** | RentTrust's backend | None | Easiest | **Highest risk.** Likely treated as custodial / regulated under Ley N.º 7786 (SUGEF). |
| **B. User-authorized signing via Privy (Recommended)** | The user's own session or device | Medium | Smooth (no crypto wallet needed) | **Strongest "non-custodial" argument.** Recommended target before Mainnet. |
| **C. External wallet (Freighter, passkey)** | The user's external wallet | Medium–High | Hardest (most renters don't have crypto wallets) | Cleanest legally, worst onboarding friction. |

---

## Part 2: How Money, Deposits & Fees Flow (Plain English)

### 1. How real money (Colones / USD) enters and leaves without RentTrust holding fiat

RentTrust **never holds fiat money** (regular colones or dollars in a bank account). Regulated third-party providers handle the conversion:

- **Money in (On-ramp: Bank/Card → USDC):**
  - **Costa Rica (SINPE / local banks):** A regulated Stellar Anchor collects CRC/USD via SINPE and delivers USDC straight to the guest's wallet.
  - **Credit/Debit Cards (Visa/Mastercard):** A regulated provider (such as MoonPay or Ramp Network) handles card processing and KYC, delivering USDC straight to the guest's wallet.
- **Money out (Off-ramp: USDC → Bank/SINPE):**
  - After the escrow releases, the anchor or payout rail converts USDC back into CRC/USD and sends it to the guest's or host's bank/SINPE account.
- **In Testnet today:** `TestnetMockRailProvider` simulates 0% SINPE fees and 2.9% + \$0.30 card fees with fake Testnet USDC.

### 2. The 5-step life of a security deposit

1. **Deploy & Fund:** The guest accepts the legal terms, pays via SINPE/card, and the USDC is locked in the Trustless Work escrow. The roles (who is host, who is guest, who is mediator) are **locked once the escrow is funded**. That does not protect a disputed deposit: RentTrust's keys can still send it to any address.
2. **Clean Checkout (Happy path):** The stay ends with no damage. The host clicks approve (`approveMilestone`), and RentTrust's **Release signer** releases the full deposit (minus on-chain fees) back to the guest. If the host forgets to act and the review window expires, an automated cron job releases the deposit to the guest automatically.
3. **Partial Damage Claim (48-hour clock):** If the host reports damage, the guest has **48 hours** to respond:
   - **Guest agrees:** A dispute is opened formally (required by Trustless Work to split funds) and the platform resolves the agreed split.
   - **Guest disagrees:** A human mediator reviews the evidence, decides the split, and RentTrust's **Dispute resolver** signs that final split on-chain.
   - **Guest ignores it for 48h:** The automated cron escalates the claim to mediation.
4. **Cancellation before check-in:** Full release back to the guest, minus on-chain fees.
5. **Fees:**
   - **Trustless Work protocol fee:** `0.3%`
   - **RentTrust platform fee:** default `1%` (configurable via `TRUSTLESS_WORK_PLATFORM_FEE_PERCENT`)
   - **Stellar blockchain network fee:** Paid by RentTrust's **Sponsor key** so users never need XLM.
   - **Who pays payment-rail fees?** Configurable per policy:
     - `HOST_ABSORBS`: Host pays the rail fee; guest pays exact deposit amount.
     - `GUEST_PAYS`: Guest pays deposit + rail fee; host pays 0.
     - `PLATFORM_ABSORBS`: RentTrust absorbs the rail fee.

---

## Part 3: Costa Rica Law & Regulation (Ley 10961 / PSAV / SUGEF) — For Dummies

> **Disclaimer:** This is a plain-language summary of [psav-regulatory-analysis.md](../legal/psav-regulatory-analysis.md) for team alignment. **It is NOT legal advice.** Costa Rican legal counsel must confirm all regulatory conclusions before Mainnet.

### What is Ley 10961 and what is a "PSAV"?

- **PSAV** stands for *Proveedor de Servicios de Activos Virtuales* (**Virtual Asset Service Provider** — essentially any business handling crypto/stablecoins like USDC for others).
- **Ley N.º 10961** (which adds **article 15 quater** to Costa Rica's anti-money-laundering law, **Ley N.º 7786**) requires PSAVs operating as a business in Costa Rica to **register with SUGEF** (Costa Rica's financial regulator) and follow anti-money-laundering (AML) and Know-Your-Customer (KYC) rules.
- **Important:** SUGEF registration is a **supervision registry, NOT a business license** — but **banks and regulated providers are legally banned from doing business with an unregistered PSAV** (fines up to 0.5%–2% of the bank's equity). That means if RentTrust is considered a PSAV and doesn't register, **we could lose access to banks, SINPE, and payment anchors**.

### Why might RentTrust be classified as a PSAV today?

The law covers any business doing any of these four activities:
1. Exchanging crypto ↔ fiat (*Low risk for us*, because third-party anchors/card rails do this, not RentTrust).
2. Transferring virtual assets (*Medium-to-high risk*, because our backend signs and submits deposit/release/dispute transactions).
3. **"Custody, deposit, administration, or control, by any means, of virtual assets"** (*HIGH risk today*, because our backend holds the Release signer, Dispute resolver, and the Privy master key that signs for every user).
4. Issuing/selling virtual assets (*Not applicable* — we don't issue a token).

**Working position right now:** Treat RentTrust as **a likely PSAV** while server-side signing (Option A) is in place.

### The 6 Open Questions for Legal Counsel — Explained & Answered with Our Current Working Position

In [psav-regulatory-analysis.md](../legal/psav-regulatory-analysis.md#7-questions-for-counsel), there are 6 open legal questions. Here is what each one actually means in plain English, and what our engineering working position is until a lawyer signs off:

| # | Question for counsel | What it means in plain English | Our current engineering working position (until counsel confirms) |
| --- | --- | --- | --- |
| **1** | Do the release signer, dispute resolver, and server-side wallet signing count as *"control, by any means"* (item iii)? | The money is in a smart contract, but our keys can redirect it. Does holding the release/referee keys + signing for users mean the law treats us as controlling the money? | **Assume YES for now.** Regulators look at practical control over moving funds, not just smart-contract diagrams. Moving to Option B (user-authorized signing) reduces this risk significantly. |
| **2** | If we move to user-authorized signing (Option B), does item ii (*transfers of virtual assets*) still apply because our backend submits transactions? | Even if the user approves every signature on their own device, does relaying/submitting their signed transaction to Stellar still make us a PSAV? | **Possibly YES — counsel must confirm.** Switching to Option B removes our "master user key" (item iii), but does not automatically eliminate item ii. |
| **3** | Should we register with SUGEF as a PSAV now as a precaution, since registration is not a license? | Should we register proactively so banks, SINPE, and anchors won't cut us off? | **Lean toward registering if counsel says we're in scope** (or if partners require it). Registration unlocks bank/anchor relationships, though it brings full AML/KYC compliance duties. |
| **4** | Do we need a full-time compliance officer, or can SUGEF authorize a smaller structure for our pilot volume? | Can a small early-stage team get a lighter compliance setup from SUGEF instead of hiring a dedicated compliance officer on day one? | **Ask counsel & SUGEF.** The law allows a risk-based structure authorized by SUGEF, which could fit a small pilot. |
| **5** | How do Acuerdo SUGEF 13-19 (v7, 11 Nov 2026) thresholds, Travel Rule, and the 6-month adaptation deadline apply, and what is the SUGEF PSAV registration procedure (given SUGEF 11-18 v12 still omits art. 15 quater)? | CONASSIF's AML rules are now published (**SUGEF 13-19 v7**): **habitual clients** (hosts) need full KYC; **occasional clients** (guests) trigger full KYC at **US\$1,000** (single or monthly cumulative), with minimum **Travel Rule** traceability even below US\$1,000 (distinct from the US\$10,000 art. 81 reporting rule). The operational SUGEF registration form is still missing from SUGEF 11-18. | **Plan for habitual KYC (hosts) + US\$1,000/month aggregation (guests) + below-threshold traceability.** Confirm with counsel/SUGEF how Travel Rule interacts with a regulated anchor, the exact adaptation deadline (~May 2027), and the PSAV registration channel. |
| **6** | How do we comply with the legal duty to *immediately freeze* assets of sanctioned/designated persons if funds are already locked in an on-chain escrow? | If the government tells us to freeze a criminal's deposit right now, our current Trustless Work escrow has no "freeze" button (opening a dispute blocks the normal release, but we have not designed or tested that as a freeze). How do we satisfy the law? | **Needs a new ADR + legal guidance.** Today we have no tested way to freeze an already-funded escrow; we need to design an AML hold / freeze mechanism (or legal workaround) before Mainnet. |

---

## Part 4: What Is Decided vs. What Is Pending Before Mainnet

### Already Decided (Accepted)
- [x] **Use Trustless Work** for escrows instead of building a custom Soroban contract (ADR 0001, D1).
- [x] **Document the 4 platform keys and decide how they must be protected** (Release signer, Dispute resolver, Sponsor, Wallet app secret) (ADR 0001, D2). This records the decision only. The protection itself is not implemented yet (see pending list).
- [x] **Never call RentTrust "non-custodial"** in UI, marketing, or docs while server-side signing is active (ADR 0001, D3a).
- [x] **Block funding unless legal terms are accepted** (`TERMS_ACCEPTED` audit log) and include Costa Rica fiscal receipt reminders (`Factura Electrónica`) in settlement emails.

### Still Pending Before Mainnet (Real Money)
- [ ] **Legal counsel written opinion** on PSAV classification (questions 1–3 above) and SUGEF scope.
- [ ] **Decide Mainnet wallet signing model** (Option B — Privy user-authorized signing — is recommended; spike it on Testnet).
- [ ] **Verify SUGEF registration** of every payment anchor and card provider (SINPE, MoonPay, Ramp, etc.) before going live.
- [ ] **Build KYC/AML controls** aligned with Acuerdo SUGEF 13-19 v7 (habitual-client KYC for hosts, US\$1,000/month occasional-client aggregation for guests, Travel Rule traceability, 5-year AML retention alignment, and a hard funding block without KYC).
- [ ] **Implement protection for all 4 platform keys:** secret storage, rotation plan and an audit log of every key use (ADR 0001, D2 and consequence 3).
- [ ] **Write an ADR on freezing / AML holds** for funds locked in on-chain escrows.
- [ ] **Publish final Spanish legal terms** at `/legal/terms` (Ley 7472 consumer protection, Ley 8968 PRODHAB privacy, Ley 7527 short-term tourist exclusion).

---

## Part 5: Glossary for Dummies

| Term | Plain-English Meaning |
| --- | --- |
| **Escrow** | A digital safe with fixed rules. Neither the guest nor the host can grab the money whenever they want; the safe only releases money when the agreed rules are met. |
| **Stellar / Soroban** | **Stellar** is the fast, low-cost blockchain network we use. **Soroban** is Stellar's smart-contract engine (the code that powers the digital safe). |
| **USDC** | A regulated "stablecoin" (digital dollar) designed to stay worth \$1.00 USD. |
| **XLM** | Stellar's native coin used to pay tiny network fees. RentTrust's **Sponsor** pays this so users never have to buy or see XLM. |
| **Fee bump / Sponsor** | A Stellar feature that lets RentTrust pay the blockchain transaction fee on behalf of a user. |
| **Trustline** | On Stellar, an account must explicitly "opt in" to hold a token like USDC. That opt-in is called a trustline (our Sponsor pays for it). |
| **Privy server wallet** | A crypto wallet created and managed on Privy's servers so users can log in with email/Google instead of managing seed phrases. Today our backend signs for it via `raw_sign`. |
| **Non-custodial vs. Custodial** | **Non-custodial** = only the user controls their keys and approves moving funds. **Custodial** = a company holds or controls the keys/funds on the user's behalf (usually regulated). |
| **On-ramp / Off-ramp (Anchor)** | A regulated bridge that turns regular bank/card money (CRC/USD) into USDC (**on-ramp**) and turns USDC back into bank/SINPE money (**off-ramp**). |
| **Testnet vs. Mainnet** | **Testnet** = practice blockchain with fake money (where our pilot runs today). **Mainnet** = live production blockchain with real money. |
| **PSAV** | *Proveedor de Servicios de Activos Virtuales* (Virtual Asset Service Provider) — legal category in Costa Rica under Ley 10961 / Ley 7786. |
| **SUGEF / CONASSIF** | Costa Rica's financial regulator (**SUGEF**) and the council that writes detailed financial rules (**CONASSIF**). |
| **KYC / AML** | **Know Your Customer** (verifying who a user is, e.g., ID check) and **Anti-Money Laundering** (monitoring and reporting suspicious financial activity). |
| **ADR** | *Architecture Decision Record* — a short document explaining **why** the engineering team made an important technical choice. |
