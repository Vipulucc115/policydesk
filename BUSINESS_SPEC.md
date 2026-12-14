# Business Spec — Track 1 · Policy Administration

Status key: ✅ agreed · 🟡 proposed, awaiting review · ⬜ not started

All money is in USD. All customer data is fictional. Premiums and limits are illustrative, not real rates.

## 0. Summary

A broker platform for **one commercial product, Cyber Liability for tech startups**, with two roles:
- The **Broker** creates customers, issues policies, adds coverage mid-term, corrects effective dates, and cancels.
- The **Policyholder** views coverage, pays through Stripe, and reads a statement where every amount traces back to an action and a payment record.

The money model, in one formula used everywhere:

> **amount = annual rate × covered days ÷ days in term**, rounded half-up to the cent per line. Calendar-date math, 12:01 AM convention.

- Pay to bind for new business; bill afterwards for mid-term changes.
- Pro-rata cancellation with a fully earned $50 fee.
- An append-only ledger: corrections reverse and rebook, never edit.

**Integrations (live, sandbox):** Stripe test mode (Checkout with card and ACH, webhooks, refunds) and Resend (policyholder notices). **Stretch:** QuickBooks sandbox journal sync.

---

## 1. Foundation

### 1.1 Product ✅ (agreed 2026-12-14)

**One product: Cyber Liability for tech startups.** It's sold by a fictional carrier through brokers using this platform.

A policy has **one mandatory base coverage** and **zero or more optional add-on coverages**. Each coverage has a fixed **annual premium** and its own **limit**.

| Code | Coverage | Kind | Limit | Annual premium |
|---|---|---|---|---|
| `BASE` | Network Security & Privacy Liability + Breach Response | Mandatory | $1,000,000 aggregate | $1,800 |
| `EXTORTION` | Cyber Extortion / Ransomware | Optional | $250,000 sublimit | $400 |
| `BI` | Business Interruption & Data Restoration | Optional | $250,000 sublimit | $500 |
| `SOCIAL_ENG` | Social Engineering / Funds Transfer Fraud | Optional | $100,000 sublimit | $350 |
| `REGULATORY` | Regulatory Fines & PCI Penalties | Optional | $250,000 sublimit | $300 |

What each coverage pays for:
- **BASE, third-party:** lawsuits from people whose data leaked (defense, settlements, judgments).
- **BASE, first-party:** forensics, breach counsel, customer notification, credit monitoring.
- **EXTORTION:** ransom payments and negotiators.
- **BI:** lost income and system recovery costs during an outage caused by a cyber event.
- **SOCIAL_ENG:** losses from staff being tricked into sending money, such as a fake CEO email.
- **REGULATORY:** fines from regulators (GDPR, US states) and card-network (PCI) penalties.

Rules:
- Every add-on sublimit sits **inside** the $1M aggregate. It's not extra limit.
- Limits, deductibles and premiums are **fixed**. Choosing limits or deductibles is out of scope.
- The base coverage can't be removed mid-term. Removing it means cancelling the policy.
- **Assumption:** Sublimits and premiums are illustrative. They're consistent with Corgi's public estimate of about $2–4k a year for Seed-stage GL, E&O and Cyber combined.

### 1.2 Policy term and dates ✅ (agreed 2026-12-14)

> Cross-check: the user's previous insurance codebase (Kiwi coordinator) uses the same pattern. Policy dates are `YYYY-MM-DD` strings compared as calendar days in one business time zone. Transaction times are UTC ISO timestamps. Servers run `TZ=UTC`, with a test across several time zones. The one difference: Kiwi uses a single zone (IST), while we use a per-policy US zone because the US has several.

**Core principle: two kinds of time.**
| Kind | Examples | Stored as | Shown as |
|---|---|---|---|
| **Instant** (a moment something happened) | booked-at, payment and refund times, webhook received, audit log | UTC (`timestamptz` / epoch) | The viewer's local time zone |
| **Calendar date** (a legal date on the policy) | policy start and end, coverage effective date, cancellation date | `DATE` / `"YYYY-MM-DD"`, never time-zone converted | The same date for every viewer |

**All premium math uses only effective (calendar) dates. Booked-at never affects an amount.** So a correction booked "three weeks later" changes amounts only through the effective date it changes, and the app needs no demo clock.

- **T1 Length.** Every term is exactly 12 months. End = start + 1 year, calculated by the system, not typed. Days in term is the actual count (365, or 366 when the term includes Feb 29), so a full term always charges exactly the annual premium.
- **T2 Start date limits.** Start may be from **60 days in the past** to **90 days in the future**, relative to "today" in the policy's time zone. A past start requires the broker to confirm a **"no known loss"** statement.
- **T3 Dates and time zones.**
  - Effective dates are stored as calendar dates. Day math uses epoch-day integers (days since 1970-01-01), so it gives the same answer on any server.
  - Each policy has an IANA **time zone set from the insured's state** (CA → America/Los_Angeles). It's used only to work out "today" for validation and status, and to label "12:01 AM PT". It's never used in amount math.
  - Servers run in UTC. A test checks that premium math gives identical results under different time zones.
- **T4 Expiry.** After the end date the policy shows as Expired and is read-only. Renewals are out of scope.
- **T5 Effective-date bounds.**
  - Coverage added mid-term must start ≥ policy start and < policy end.
  - Add-ons always end when the policy ends.
  - Cancellation must be ≥ start and ≤ end. A cancellation on the start date is a flat cancel, meaning nothing is earned.
- **T6 Day counting and rounding.**
  - Coverage runs from 12:01 AM on the start date to 12:01 AM on the end date: the start day counts and the end day doesn't.
  - Charge = annual premium × covered days ÷ days in term.
  - Each charge is rounded to the cent, with halves rounded up. Money is stored as integer cents.
  - The UI shows the formula next to the rounded result.
  - Example: term 2027-01-01 → 2028-01-01 (365 days); SOCIAL_ENG from 2027-03-08 covers 299 days; $350 × 299 ÷ 365 = $286.71.

### 1.3 Who creates what ✅ (agreed 2026-12-14)

- **W1 Customer:** only the broker creates and edits customers. The policyholder has read-only access to their business details.
- **W2 Policyholder login:** created automatically with the customer. The broker gets a one-time invite link to send; the policyholder sets a password from it. Seeded demo policyholders have known passwords. Emailing the invite through Resend is undecided (see Step 3, integrations).
- **W3:** exactly one policyholder user per customer.
- **W4 Policy creation:** the broker creates a **Draft**, chooses coverages, sees the priced breakdown, then **Issues** it. There's no policyholder accept step. Drafts can be discarded. Issued policies are never deleted, only cancelled.
- **W5 Changes:** only the broker can add coverage, correct effective dates or cancel. The policyholder has no change-request feature.
- **W6 Payments:**
  - Only the policyholder pays, through the payment sandbox, from their portal.
  - The broker can **copy a payment link** to send, but can't take a card or mark anything paid by hand.
  - Every payment is backed by an external payment record.
- **W7 Refunds:** created by the system as a result of a broker action (a cancellation or a premium-reducing correction) and sent to the payment provider automatically. Rules are in Step 5.
- **W8 Attribution:**
  - Every policy transaction and money record stores its **actor** (broker user, policyholder user, payment-provider webhook, or system) and a UTC **booked-at** time.
  - Nothing is hard-deleted; mistakes are fixed with new records.

| Action | Broker | Policyholder | System / provider |
|---|---|---|---|
| Create or edit customer | ✅ | view only | — |
| Create, price, issue policy | ✅ | ❌ | — |
| Add coverage, correct date, cancel | ✅ | ❌ | — |
| Pay amount due | copy link only | ✅ | webhook confirms status |
| Refund | triggers by action | ❌ | creates and sends |
| View history and statement | all customers | own policies only | — |
### 1.4 Broker scope ✅ (agreed 2026-12-14)

- **B1:** one brokerage with a shared book. Every broker sees and acts on every customer and policy.
- **B2:** two seeded broker logins, both with full access, so the audit trail shows different actors. No admin role, invites or sign-up.
- **B3 No price overrides:** brokers can't edit premiums, discount or enter amounts. Every amount comes from the rate table (1.1) and the day-count formula (1.2). Manual adjustments are a deliberate cut.
- **B4 Correctable mistakes:**
  | Correction | In scope |
  |---|---|
  | Effective date of an added coverage | ✅ (debrief scenario) |
  | Void a coverage added in error (full reversal) | ✅ stretch |
  | Customer name, contact, email (non-financial edit, logged) | ✅ |
  | Policy start date | ❌ cancel flat and re-issue instead |
  | Customer state after a policy is issued | ❌ locked (it drives the policy time zone) |
  | Cancellation date / reinstatement | ❌ extension |
- **B5 Correction rules:**
  - A free-text reason is required.
  - Moving coverage earlier requires the no-known-loss confirmation.
  - No second approver in v1. Maker-checker is listed as next.
- **B6 Broker home:** policy list with a status filter and customer search. Each row shows status, balance due and latest payment status.
- **B7 Visibility:** the broker sees everything the policyholder sees, plus internal references (payment-provider IDs, webhook event IDs, actors).
- **B8 Out of scope:** commissions, claims, renewals, quotes without issuing, bulk actions.
### 1.5 Customer scope and fields ✅ (agreed 2026-12-14)

- **C1 Fields:**
  | Field | Required | Notes |
  |---|---|---|
  | Legal business name | ✅ | Named insured |
  | Contact name | ✅ | |
  | Contact email | ✅ | Policyholder login; unique across users |
  | Mailing address: street, city, state, ZIP | ✅ | State drives the policy time zone |
  | Industry | ✅ | SaaS / Fintech / Healthtech / AI-ML / E-commerce / Other. Display only, not used in pricing |
  | Phone | optional | |
  - Not collected: revenue (pricing is a flat rate table), EIN/SSN, bank or card details. The payment provider holds card data.
- **C2:** US only (50 states plus DC). **Assumption:** policy time zone = the main time zone of the mailing state (e.g. TX → America/Chicago). It affects only "today," never amounts.
- **C3 Validation:** email format and uniqueness, 5-digit ZIP, state from a list, business name of at least 2 characters. No address verification.
- **C4 Editing:** name, contact, email and phone are editable, with every edit logged. State is locked once a policy is issued. Customers are never deleted.
- **C5 Policyholder portal:** business details (read-only); policies with status, term, and each coverage's limit, annual premium and effective dates plus a time zone label; amount due with a Pay button; statement; plain-language history.
- **C6 Hidden from the policyholder:**
  - Hidden: internal IDs (provider, webhook, actor) and the broker's free-text reasons.
  - Shown instead: a fixed customer-facing label (e.g. "Effective date corrected") and the broker's name ("Corrected by Sam Chen, your broker").
- **C7 Seed data:** 2 fictional customers. Northwind Analytics, Inc. (SaaS, CA) has a mid-term, paid policy with an add-on, so the correction scenario can be run immediately. Ledgerline Payments LLC (Fintech, NY).
### 1.6 Policy statuses ✅ (agreed 2026-12-14)

Two independent dimensions, never merged into one field: **policy status** (is the business covered?) and **billing status** (who owes whom?).

**S1 Policy status (user-facing names):**
| Status | Meaning | Stored or calculated |
|---|---|---|
| **Draft** | Broker is building it. No money involved. Can be discarded (deleted) | stored |
| **Payment pending** | Broker issued the quote and the premium is locked. Waiting for the first payment to succeed. Not covered | stored |
| **Issued** | First payment succeeded, policy is bound, start date still in the future | calculated: bound and today < start |
| **Active** | Bound and in term | calculated: bound and start ≤ today < end (and before any cancellation date) |
| **Cancelled** | Cancelled, and the cancellation date has been reached | stored cancellation date, calculated against today |
| **Expired** | Bound, ran to its end date, not cancelled | calculated: bound and today ≥ end |

- Exactly **six** statuses. **Known gap (deliberate):** an abandoned Payment-pending policy stays Payment pending. There's no Withdrawn status; it can't be deleted because its payment attempts must stay traceable. Listed as next.
- Stored lifecycle: `DRAFT → PAYMENT_PENDING → BOUND → CANCELLED`. Issued, Active and Expired are **calculated** from dates using "today" in the policy time zone, so no midnight job is needed and the status can't go stale.
- A future-dated cancellation shows **Active** with a badge "Cancels on <date>" until that date.
- Cancelled takes precedence over Expired.

**S2 Pay to bind:**
- **New business:**
  - The policy binds only when the first payment **succeeds** (confirmed by the provider webhook).
  - A pending payment keeps it Payment pending.
  - A failed payment keeps it Payment pending, shows "Payment failed, try again," and the policyholder can retry.
- **If the start date passes while Payment pending:** payment is still accepted and coverage starts on the original start date. This is the same backdating risk as T2, covered by the broker's no-known-loss confirmation.
- **Mid-term charges** (added coverage, corrections) are **billed afterwards**: they create an amount due, and coverage doesn't depend on paying them. They can't be collected in advance; a backdated correction is discovered after the fact.
- **Out of scope (next):** cancellation for non-payment of mid-term charges, and payment terms or overdue status.

**S3 Billing status (calculated from the ledger):**
- Values: Paid up · Amount due $X · Payment processing · Payment failed · Refund pending $X · Credit $X.
- If several apply, the most urgent wins: Failed > Processing > Refund pending > Amount due > Credit > Paid up.
- Payment and refund lifecycles are in Steps 3 and 5.

**S4:** charges are due immediately. No due dates, overdue status or reminders in v1.

**S5 Coverage-line states:**
- **Active**, with effective dates.
- **Corrected:** the superseded version stays visible, struck through and linked to its replacement.
- **Voided:** added in error and fully reversed.
- **Ended by cancellation.**
- Superseded versions are never deleted.

---

## 2. Issue policy and pricing ✅ (agreed 2026-12-14)

- **P1 Premium at issue** = sum of the annual premiums of the chosen coverages. The term is always a full 12 months, so nothing is prorated at issue. Example: BASE $1,800 + EXTORTION $400 = $2,200 premium.
- **P2 Policy fee:** a flat **$50 policy fee per policy, fully earned at bind, never refunded.** No state premium or surplus-lines taxes and no stamping fees (simplification, documented). Example total: $2,250.
- **P3 Payment plan:** pay in full, annually, up front. No installments.
- **P4 When the charge hits the ledger:**
  - Initial charges are posted **at bind**, in the same step as the first successful payment.
  - While Payment pending, the UI shows "$X due to activate" as a quote amount, not a ledger debt.
  - So the ledger only ever holds money for coverage that actually existed.
- **P5 One ledger charge per coverage line**, plus one fee line. Each links to its coverage line.
  ```
  Premium — Network Security & Privacy (BASE)   $1,800.00
  Premium — Cyber Extortion / Ransomware        $  400.00
  Policy fee (fully earned)                      $   50.00
  ```
- **P6 Price lock:**
  - Annual premiums are copied onto the policy's coverage lines at issue (a rate snapshot), so later rate-table changes don't affect issued policies.
  - Mid-term add-ons use the rate in effect at the time of the endorsement.
- **P7 Issue form:**
  - **Inputs:** customer (existing or created inline); start date, with the end date calculated; BASE always on and locked; add-ons as checkboxes; a no-known-loss checkbox, shown only when the start date is in the past.
  - **Live price breakdown** next to the form.
  - **Policy number** assigned at issue, e.g. `CYB-2027-00042`.
  - **Revise quote:** the broker can send a Payment-pending policy back to Draft to edit it, unless a payment is processing. Earlier failed attempts stay linked.
- **P8 Declarations page:** printable HTML with insured, policy number, term with time zone, coverages with limits and premiums, fee, and total. No PDF or e-signature.
## 3. Premium collection, payment states, integrations ✅ (agreed 2026-12-14)

- **I1 Payment provider: Stripe test mode, using Stripe Checkout** (hosted page). Card data never touches the app.
- **I2 Payment methods:**
  | Method | Test input | State shown |
  |---|---|---|
  | Card | `4242 4242 4242 4242` | Successful immediately |
  | Card | `4000 0000 0000 0002` | Failed (declined) |
  | US bank account (ACH) | Stripe's test bank | **Processing (pending)**, then Succeeded or Failed |
  - ACH is included so "pending" is real, not faked. It's also the usual way commercial premiums are paid.
- **I3 Source of truth:**
  - Payment status changes only on **signed Stripe webhooks** (`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`). The success redirect is display-only.
  - Each webhook **event ID is processed once**; repeats are recorded as "duplicate ignored."
- **I4 Payment attempt states:** `Created → Processing → Succeeded | Failed`, and `Created → Expired` for abandoned checkouts.
  - Only Succeeded posts a "Payment received" ledger entry.
  - Failed and expired attempts are kept in history with their reason and never affect the balance.
- **I5 Amount:**
  - "Pay" always charges the **full outstanding balance**; no partial payments.
  - Only **one attempt in flight** per policy; the Pay button is disabled while processing.
  - Charges added during processing become amount due afterwards.
  - The first payment charges the locked quote amount, and on success bind, charges and payment are posted together (P4).
- **I6 Out of scope:** chargebacks, disputes and ACH returns after success (listed as next).
- **I7 Second integration: Resend (email).** It sends the policyholder their invite link, payment receipt (or failure), coverage-change and correction notices, and refund confirmation. **Stretch:** a QuickBooks Online sandbox that posts each charge, payment and refund as a journal entry, built only if the core is finished early.
- **I8 Integration log (broker-only page):**
  - Inbound: every Stripe webhook (event ID, type, received time, processed or duplicate-ignored).
  - Outbound: every call (Checkout session, refund, email) with provider IDs.
  - This page plus Stripe dashboard screenshots is submission item 5.
- **I9 Live vs simulated (for the README):**
  - **Live (sandbox):** Stripe payments, refunds and webhooks; Resend email.
  - **Simulated / internal:** rating, policy issuance, taxes (none), chargebacks and ACH returns (not built), accounting books (unless QuickBooks stretch is built).
## 4. Mid-term coverage change (endorsement) ✅ (agreed 2026-12-14)

Terminology: a mid-term change is an **endorsement**. An increase is **additional premium (AP)**; a decrease is **return premium (RP)**.

- **E1 When:** only on a bound policy (Issued or Active), not Cancelled or Expired. Payment-pending policies use Revise quote. If a cancellation is scheduled, the effective date must be before it.
- **E2 What:**
  - Any add-on not already active; each add-on at most once per policy.
  - A voided add-on can be added again.
  - Several add-ons per endorsement are allowed: same effective date, one charge line each.
- **E3 Effective date:** ≥ policy start and < policy end. Future dates are allowed. Past dates require the no-known-loss confirmation.
- **E4 Calculation:** AP = annual rate (current rate table) × days(effective → policy end) ÷ days in term, rounded half-up to the cent.
  - Example: term 2027-01-01 → 2028-01-01 (365 days); SOCIAL_ENG $350, effective 2027-03-15 → 292 days → $350 × 292 ÷ 365 = **$280.00**.
  - The broker sees a preview with the formula before confirming.
- **E5 Records:**
  - One policy transaction ("Endorsement #n") with actor, booked-at, optional reason and no-known-loss flag.
  - One new coverage line per add-on (limit, annual rate, effective → end).
  - One ledger charge per add-on, linked to the transaction and coverage line and storing its formula inputs (rate, days, term days).
  - Amount due goes up; coverage is in force regardless of payment.
- **E6 Policyholder view:**
  - Coverage page shows the new line with its effective date and time zone.
  - Statement line: "Coverage added by Sam Chen, your broker: $350.00/yr × 292 of 365 days = $280.00."
  - Amount due with a Pay button.
  - Resend email: "Your coverage changed, $X due."
- **E7:** no endorsement fee.
- **E8 Out of scope:** removing an add-on mid-term (return premium on one line). Voiding a coverage added in error (stretch) covers mistakes. Listed as next.
- **E9:** per-policy endorsement numbers (#1, #2…). Corrections are their own numbered transactions that reference the endorsement they correct.
## 5. Cancellation and refund rule ✅ (agreed 2026-12-14)

**Concepts:**
- **Earned premium** covers days already covered.
- **Unearned premium** is returned as **return premium**.
- **A credit is not a refund.** Return premium reduces what's owed (credit); a refund is money actually sent back. They're separate statement lines.

- **X1 Rule:** **pro-rata for every cancellation; the $50 policy fee is always kept (fully earned).** Same day-count formula as endorsements. **Assumption / simplification:** no short-rate penalty and no minimum earned premium, though real carriers often apply these to insured-requested cyber cancellations.
- **X2 Who, when, why:**
  - Only the broker, and only on a bound policy.
  - Reason is required: Insured request · Replaced by another policy · Underwriting decision · Issued in error. It's recorded and shown, with no effect on the math.
  - Effective date is ≥ start and ≤ end, and no earlier than 60 days before today.
  - A future date shows as Active with a "Cancels on…" badge, and **money is settled when the cancellation is booked**.
  - Cancelling on the start date is a flat cancel (everything returned except the fee).
  - No claims check (no claims system).
- **X3 Calculation per coverage line:**
  - `earned = round(annual rate × days(line effective → cancel date) ÷ days in term)` and `return = charged − earned`.
  - Earned is calculated first, so earned + return = charged exactly to the cent.
  - A line effective after the cancel date returns in full.
- **Worked example (also seed and demo data):**
  - Policy 2027-01-01 → 2028-01-01 (365 days): BASE $1,800 + EXTORTION $400 + fee $50 = $2,250, paid.
  - Endorsement #1: SOCIAL_ENG from 2027-03-15 = $280.00, paid.
  - Cancelled effective 2027-07-01.
  | Line | Charged | Earned days | Earned | Return |
  |---|---|---|---|---|
  | BASE | $1,800.00 | 181 | $892.60 | $907.40 |
  | EXTORTION | $400.00 | 181 | $198.36 | $201.64 |
  | SOCIAL_ENG | $280.00 | 108 | $103.56 | $176.44 |
  | Policy fee | $50.00 | fully earned | $50.00 | $0.00 |
  | **Total** | **$2,530.00** | | **$1,244.52** | **$1,285.48** |
- **X4 Netting:**
  - Refund = total return premium − unpaid balance (if any).
  - If the return is smaller than what's owed, no refund is made and the remaining amount due stays open (collection out of scope).
- **X5 Refund routing:**
  - Refunds go back to the original Stripe payments, **newest first**, each capped at that payment's remaining refundable amount.
  - Example: $280.00 to the Mar 15 payment, then $1,005.48 to the Jan 1 payment.
  - One ledger entry per Stripe refund, linked to the payment and the cancellation.
- **X6 Refund states:**
  - `Pending → Succeeded | Failed`, confirmed by webhook.
  - A failed refund leaves a Credit on the policy, with a broker "Retry refund" button.
- **X7 Guardrails:**
  - No cancelling while a payment is processing.
  - No endorsements or corrections after cancellation.
  - Cancellation can't be undone.
- **X8 Statement lines:**
  - Return premium appears per coverage as a credit, showing the earned days.
  - The policy fee is shown as "fully earned, not returned."
  - Each refund is shown as money out to the specific payment method and payment.
- **X9:** a Resend email with the cancellation date and refund amount.
- **X10 Out of scope (next):** short-rate and minimum earned premium, non-payment cancellation and notice periods, reinstatement, post-cancel corrections, collecting balances on cancelled policies.
## 6. History, statement, traceability ✅ (agreed 2026-12-14)

- **H1 Two linked views:**
  - **Policy history:** what happened to coverage.
  - **Financial statement:** where the money went.
  - Each history item shows the amounts it created, and each statement line names its action.
- **H2 Append-only ledger.** Entries are never edited or deleted; mistakes are fixed with a reversal plus a new entry.
  | Type | Sign | Example |
  |---|---|---|
  | Charge | + | Premium BASE $1,800 · fee $50 · AP $280 |
  | Reversal | − | Reverses an earlier charge exactly |
  | Return premium | − | Credit on cancellation |
  | Payment | − | Money in (Stripe) |
  | Refund | + | Money out (Stripe), undoes part of a payment |
  - Positive balance = customer owes; negative = we owe the customer. **Balance = sum of entries.**
  - Every entry stores: type, cents, booked-at (UTC), actor, policy transaction, coverage line (if any), payment or refund record (if any), and formula inputs (annual rate, days, term days) for calculated amounts.
- **H3 Statement:** columns are booked date, description, coverage period, charges, payments & credits, running balance; sorted by booked time. Policyholder wording is plain language; the broker additionally sees internal IDs and reasons.
- **H4 "How was this calculated?"** Every amount opens a panel showing:
  - the formula with inputs and the rounding step,
  - the coverage period with time zone,
  - the action (number, actor, booked time),
  - the linked payment or refund (Stripe IDs and webhook event, broker only),
  - and what reversed it, if anything.
- **H5 Summary cards:**
  - Charged · Credits · Payments received · Refunds sent · Balance.
  - **Net premium by coverage** (charges − reversals − returns per coverage line).
- **H6 History timeline:** each event shows what, who, booked time (viewer's time zone), effective date and amounts created. Failed payment attempts are included.
- **H7 Reconciliation panel (broker):**
  - (a) Ledger sum = displayed balance.
  - (b) Ledger payments and refunds = linked Stripe records (from stored webhook data).
  - The panel turns red on mismatch.
- **H8 Scope:** one statement per policy; printable via the browser. Out of scope: combined account statement, CSV/PDF export, "coverage as of a past date" view.
- **H9 Screens:**
  - Policyholder: policy page with Coverage · Statement · History tabs.
  - Broker: the same, plus a broker panel (IDs, reasons, reconciliation, link to the integration log).
## 7. Correction scenario ✅ (agreed 2026-12-14)

> Scenario: the customer has paid for the policy and an add-on. Three weeks later the broker learns the add-on began a week earlier. Correct the date and show the revised amount due, keeping the original charge and the correction visible. Reviewers change the date live.

- **K1 Reverse and rebook:**
  - A correction posts a **reversal** of the current charge (exact amount) plus a **new charge** at the corrected date.
  - The original stays visible.
  - The UI also shows the **net effect** prominently.
  ```
  Endorsement #1  Charge    SOCIAL_ENG from Mar 15: $350 × 292/365   +$280.00   (original, kept)
  Payment                                                            −$280.00
  Correction #2   Reversal  Reverses Endorsement #1 charge           −$280.00
  Correction #2   Charge    SOCIAL_ENG from Mar 8:  $350 × 299/365   +$286.71
                                                         Amount due:   $6.71
  ```
  - Customer message: "Your broker corrected the start date of Social Engineering coverage from Mar 15 to Mar 8. The extra 7 days of coverage cost $6.71."
- **K2 Coverage line:**
  - The old version is marked **Corrected** (struck through, linked to its replacement); the new version is active.
  - The coverage page shows "Effective Mar 8 2027, corrected from Mar 15 on Apr 5."
- **K3 Both directions:**
  - **Earlier date:** a higher charge, so the difference becomes an amount due.
  - **Later date:** a lower charge, so the result is a credit. It's netted against any unpaid balance, then **refunded automatically**, newest payment first (W7 and X5).
  - **Original unpaid:** the amount due simply becomes the new charge.
- **K4 Confirmations:**
  - **Earlier** requires the no-known-loss confirmation.
  - **Later** requires "insured agrees; no claims in the removed period."
  - A reason is always required.
  - The new date must be ≥ start, < end, and ≠ the current date.
- **K5 Repeated corrections:**
  - Each correction reverses the **current active version**.
  - **Invariant:** net premium per coverage = the rounded formula for its current effective date, whatever the history.
- **K6 Rounding:**
  - Net change = the **difference of the two rounded lines**, which can differ by 1¢ from "rate × moved days ÷ term days."
  - Example (seed): $335.62 − $328.90 = $6.72, while 7 × $350 ÷ 365 = $6.7123.
  - The drill-down shows both lines, so the cent is explained.
- **K7 Guardrails:** no corrections while a payment is processing or after a cancellation is booked. Only an add-on's effective date can be corrected (not the policy start).
- **K8 Records:**
  - A Correction #n transaction storing: the endorsement it references, old and new dates, reason, confirmation, actor and booked-at.
  - Two ledger entries (reversal and new charge) with formula inputs.
  - A Resend email with the plain-language explanation and the net amount.
- **K9 Seed data** (real past dates inside the 60-day window; seed payments are real Stripe test payments created by the seed script):
  - Northwind Analytics, Inc.: term **2026-11-01 → 2027-11-01** (365 days), BASE + EXTORTION + fee = **$2,250, paid**.
  - Endorsement #1: SOCIAL_ENG recorded effective **2026-11-23**: $350 × 343/365 = **$328.90, paid**.
  - Expected demo: correct to **2026-11-16** → $350 × 350/365 = $335.62 → **$6.72 due**. A later date, e.g. 2026-11-30 → $322.19, gives **−$6.71, refunded**.
- **K10 Demo script (debrief and 5-minute video):**
  1. Policyholder view of the paid policy.
  2. Broker corrects the date and the preview shows the formula.
  3. Reversal and new charge appear, plus the amount due.
  4. Policyholder sees the explanation and pays through Stripe.
  5. Webhook shows in the integration log.
  6. Replayed webhook shows "duplicate ignored."
  7. Drill into any amount.
  8. Reconciliation panel is green.

---

## 8. Out of scope and what we'd build next ✅

Each item was cut deliberately to protect the core workflow. These are the candidates for the debrief's "one thing you left out" question.

| Area | Left out | Why it's safe to cut | What we'd build next |
|---|---|---|---|
| Pricing | Rating factors (revenue, industry, state), limit and deductible choices, taxes and stamping fees, endorsement fees | The brief allows "a simple pricing model"; the rate table is snapshotted per policy, so real rating can plug in later | A rating engine with versioned rate tables and state premium tax lines |
| Billing | Installments, due dates and overdue status, dunning, **cancellation for non-payment** | Pay in full plus pay-to-bind means new business can't be unpaid; only mid-term amounts can be | Payment terms, reminders, a non-payment notice and cancellation workflow |
| Payments | Chargebacks, disputes, ACH returns after success; broker-recorded offline or check payments | Stripe test mode can simulate them, but each is a reversal flow of its own | Payment-reversal entries driven by `charge.dispute.*` and ACH return webhooks |
| Cancellation | Short-rate penalty, minimum earned premium, reinstatement, state notice periods, collecting balances on cancelled policies | Pro-rata keeps one formula; the rule is documented | Rule per cancellation reason (short-rate for insured requests, MEP for cyber) |
| Endorsements | Removing an add-on mid-term (return premium on one line), changing limits | The math exists in cancellation per line; only the UI was cut | Remove-coverage endorsement reusing the per-line return logic |
| Corrections | Correcting the policy start date, corrections after cancellation, maker-checker approval for backdating | The start date reprices everything; cancel flat and re-issue covers it | Approval queue for backdated changes; re-rating of the whole policy |
| Lifecycle | Renewals, a Withdrawn status for abandoned quotes, claims | Named as extensions in the brief | Renewal offers 60 days before expiry; claims intake |
| People | Commissions, per-broker book, multiple users per customer, broker or admin management | One brokerage with a shared book is enough to exercise both roles | Commission ledger, agency hierarchy |
| Reporting | Combined account statement, CSV/PDF export, "coverage as of a past date" view, real accounting books (unless QuickBooks stretch is built) | The per-policy statement and drill-down meet the traceability requirement | As-of queries over the coverage-line history; GL sync |
| Documents | PDF policy documents, e-signature | A printable HTML declarations page covers it | Generated policy documents and signed applications |

---

## 9. Build phases (business priority)

Ordered so that a working end-to-end slice exists as early as possible. Each phase is demoable on its own.

| Phase | Delivers | Spec sections | Done when |
|---|---|---|---|
| **P0 Foundation** | Login for both roles, seeded brokers and customers, rate table, date and money utilities (epoch-day math, cents, half-up rounding) with tests | 1.1–1.5, T3, T6 | Formula tests pass under several time zones |
| **P1 Issue and bind** | Customer create, Draft → Payment pending (quote, revise), Stripe Checkout (card and ACH), webhooks with event dedupe, bind on success, initial ledger charges, statuses | 1.6, 2, 3 | A new policy can be issued, a declined card shows Failed, ACH shows Processing, and success binds the policy |
| **P2 Endorse** | Add coverage mid-term with preview, AP charge, amount due, pay | 4 | Statement shows the AP line with its formula; paying it clears the balance |
| **P3 Correct (the scenario)** | Correction with reverse and rebook, confirmations, automatic refund for later dates, coverage-line versions | 7 | The K9 seed scenario gives $6.72 due, and a later date triggers a Stripe refund |
| **P4 Cancel** | Pro-rata per line, fee kept, netting, newest-first refund routing, refund states and retry | 5 | The worked example's $1,285.48 return matches, and refunds appear in Stripe |
| **P5 Trace** | Statement with drill-down, history timeline, summary cards, reconciliation panel, integration log | 6, I8 | Every amount opens its "how was this calculated" panel; reconciliation is green |
| **P6 Notify and ship** | Resend emails, declarations page, README (live vs simulated), deploy, seed with real Stripe test payments, video, evidence | I7, P8, K9, K10 | All five submission items ready |
| **Stretch** | Void a coverage added in error; QuickBooks journal sync | B4, I7 | Only after P0–P6 |

Note: P5's drill-down and ledger fields are built along the way in P1–P4. P5 is the phase where they get polished into the final screens.
