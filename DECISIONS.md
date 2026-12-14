# Decision log

Dated, short entries for decisions that shaped the build. Assumptions are marked **Assumption**.

## 2026-12-14

- **Track: Track 1 · Policy administration.** I've spent two years working with insurance companies, so the domain (endorsements, pro-rata premium, cancellation refunds) is familiar. It's also Corgi's core business. My time goes into getting the money right, not into learning the domain.
- **Product: Cyber Liability for tech startups, one base coverage plus 4 optional add-ons.** I chose it over General Liability because cyber add-ons (ransomware, business interruption, social engineering, regulatory) are real coverages priced annually, so prorating them by day is correct. GL's contract endorsements (additional insured, waiver of subrogation) are usually flat-charge and fully earned, which would conflict with the brief's "calculate from the date the coverage takes effect." Cyber is also in every Corgi package.
- **Dates: instants vs calendar dates.** Timestamps are UTC and converted for display. Effective dates are `YYYY-MM-DD` strings with no time zone conversion, and day math uses epoch-day integers. Converting effective dates per region would move them by a day for US viewers and change prorated amounts. Each policy has a time zone from the insured's state, used only for "today." This matches the pattern in the insurance codebase I worked on before.
- **Pay to bind for new business, bill afterwards for mid-term changes.** Corgi's self-serve flow binds only after payment, so a new policy stays Payment pending until the first payment succeeds. Endorsement and correction premium can't be collected in advance (a backdated correction is discovered after the fact), so it becomes an amount due and doesn't suspend coverage.
- **Six policy statuses** (Draft, Payment pending, Issued, Active, Cancelled, Expired). Draft, Payment pending and Cancelled are stored; Issued, Active and Expired are calculated from dates so they can't go stale. A "Withdrawn" status was considered and left out on purpose: abandoned quotes stay Payment pending.
- **Pricing: flat annual premium per coverage, plus a $50 fully earned policy fee, paid in full.** No taxes or installments. The fee is included on purpose so cancellation has a non-refundable line, which shows earned vs unearned money. Initial charges are posted at bind (not at issue), so the ledger never holds a receivable for coverage that never existed. Charges are posted one line per coverage, so later corrections and refunds trace to a specific coverage.
- **Integrations: Stripe test mode (Checkout, card and ACH, webhooks, refunds) plus Resend (policyholder notices).** ACH is included so "pending" is a real Stripe state, not a fake. Only signed webhooks change payment status, deduplicated by event ID. Resend was chosen over QuickBooks for speed and reliability; QuickBooks journal sync is a stretch goal. A broker-only integration log page doubles as submission evidence.
- **Cancellation: pro-rata per coverage line, $50 fee kept, refund netted against unpaid balance and routed newest payment first.** One day-count formula for the whole app, so every amount is explainable in the debrief. Earned is rounded first and return = charged − earned, so cents always reconcile. Short-rate and minimum earned premium are documented as real-world extensions, not built.
- **Append-only ledger with five entry types (charge, reversal, return premium, payment, refund)**, each storing its actor, transaction, payment record and formula inputs. Every amount on screen opens a "how was this calculated" panel, and a reconciliation panel proves the ledger and Stripe agree.
- **Corrections reverse and rebook instead of posting a net adjustment**, so the original charge stays visible as the brief requires. The net change is the difference of the two rounded lines (it can differ by 1¢ from "rate × moved days"), so net premium per coverage always equals the rounded formula for its current date. Moving a date earlier needs a no-known-loss confirmation; moving it later needs an "insured agrees" confirmation.
- **Seed data uses real past dates and real Stripe test payments**, so reviewers can run the correction scenario immediately and the reconciliation panel stays green.
- **Business spec complete.** Out-of-scope list and build phases P0–P6 are recorded in BUSINESS_SPEC.md §8–9.

## 2026-12-15

- **Stack: Next.js + TypeScript on Vercel, Postgres on Neon, Drizzle.** Drizzle was chosen over Prisma because Prisma maps `DATE` to a JS `Date` at UTC midnight (the time zone bug); Drizzle keeps `"YYYY-MM-DD"` strings. Auth and the date module are hand-written because they're small and the libraries would cost more time than they save.
- **Database-enforced integrity:** append-only ledger trigger, sign CHECK constraints, unique reversal, unique cash entry per Stripe payment or refund, partial unique index for one payment in flight, Stripe event ID as primary key for webhook dedupe.
- **Assumption: a policy starting Feb 29 ends Mar 1 the next year (366 days).** term_days is always the actual count.
- **One refund rule:** refund = max(0, −balance − pending refunds), run after posting credits. Netting against unpaid amounts and overpayment refunds come out of the same code path.
- **Write to the DB first, then call Stripe or Resend.** Every external effect has a committed PENDING record and a stable idempotency key, so retries are safe.
- **Integrations detail:** ACH test account `000000000009` (stays processing) is used to show "pending" reliably, because test-mode ACH otherwise settles instantly. Customer emails are fictional, so Resend sends are live but redirected to Resend's test inbox, with the intended recipient stored. Seed payments are real Stripe test PaymentIntents run through the production bind path.
- **Money actions are preview-then-confirm.** Confirm sends the previewed net amount, and the server rejects it if the recalculated amount under the lock differs.
- **Seed runs with `asOf = 2026-12-15`**, so the scenario numbers stay fixed whenever the seed runs; live actions use the real date.
- **Testing:** domain unit and property tests plus a 4-time-zone matrix, DB integration tests on Dockerized Postgres with faked providers, and a manual demo checklist against the deployed app. No browser end-to-end tests (time). Deploy in P0, not at the end.
- **Tech spec drafted (T7 awaiting review).** Build schedule and cut order are in TECH_SPEC.md T7 Q6.


## 2026-12-15 (build, compressed schedule)

- **Time budget cut to ~4.5 hours total** (Dec 15 00:30–02:00, then one evening session). Scope is reduced to the core workflow and the debrief scenario. Cuts, in addition to the stretch items:
  - **No Draft step in the UI:** the broker issues the quote directly to Payment pending. The DRAFT status still exists in the schema.
  - **No Revise quote** and **no invite-link flow:** new policyholders get the demo password.
  - **No "Verify against Stripe" button:** the reconciliation panel compares the ledger with stored payment and refund records.
  - **No declarations page, no customer edit audit, no CI.** Tests are domain unit tests plus a 4-zone time zone matrix.
- **Raw SQL with postgres.js instead of Drizzle.** Same guarantee (DATE parsed as a "YYYY-MM-DD" string, never a JS Date), with no ORM layer to set up. The schema is one readable SQL migration with the constraints and the append-only trigger.
- **Plain Tailwind instead of shadcn/ui; preview-then-confirm uses URL parameters and server-rendered previews** rather than client-side dialogs. No client JavaScript is needed for the money flows.
- **Seed customers are well-known fictional companies** (Pied Piper, Hooli, Stark Industries) with their fictional CEOs, instead of real companies such as Google or Meta. The brief requires fictional customer data, and real company names with real executives on fake insurance records would break that rule. Fictional TV and film companies keep the demo just as familiar.
- **Stripe sandbox wired up and verified end to end (local, via `stripe listen`).**
  - Seed payments are real test-mode PaymentIntents.
  - Paying the $6.72 correction through hosted Checkout (card 4242) bound the payment from the `checkout.session.completed` webhook.
  - Moving the date later created a $13.43 refund split newest-payment-first: $6.72 + $6.71, two real Stripe refunds. Reconciliation matched the ledger.
- **Checkout uses `allowed_payment_method_types` (card + us_bank_account)** because Stripe API 2026-11-18 removed `payment_method_types`.
- **Adaptive Pricing is disabled on Checkout.** Otherwise Stripe offered the customer INR (₹644.06) by default; the brief requires USD.
- **The Stripe sandbox account is registered as Stripe India.** That's fine for test mode: USD charges, US card tests and ACH Direct Debit (enabled in the dashboard) all work in the sandbox.
- **A failed checkout start is kept as a FAILED payment attempt** (shown in history) rather than deleted, so the record stays complete.

## 2026-12-15 (deploy and production checks)

- **Product name: PolicyDesk.** A plain, descriptive product name for the repo and UI.
- **Hosting: Vercel + Neon Postgres.** The app uses Neon's pooled (`-pooler`) endpoint with prepared statements off; migrations and resets use the direct endpoint, because schema changes through a transaction pooler are unreliable. `channel_binding` is stripped from the URL because postgres.js doesn't support it. The reset script refuses a non-local database unless `ALLOW_REMOTE_RESET=1` is set.
- **Public URL is a Vercel production domain (`policydesk-app.vercel.app`).** Deployment and team URLs stay behind Vercel's Deployment Protection; reviewers only need the production domain.
- **`@types/node` raised to ^22** so `npm ci` on Vercel resolves vitest's peer dependency without `--legacy-peer-deps`.
- **Stripe CLI used as the official release binary (checksum verified)** instead of Homebrew, which needed a system update. It is not committed.
- **Bug found in production: overlapping refund runs.** Refunds are sent after the broker's action and again after every Stripe webhook. In the live test the first `refunds.create` triggered `refund.created`/`refund.updated` webhooks within milliseconds, and those runs read the refund row before its Stripe ID was saved, so Stripe was called three times for one $6.71 refund. **No money moved twice:** the idempotency key made Stripe return the same refund each time, and the ledger allows one REFUND entry per refund. **Fix:** each run claims the row with `SELECT … FOR UPDATE SKIP LOCKED` and holds the lock until Stripe's refund ID is saved; other runs skip it. `npm run check:refund-race` runs five overlapping executions: the old code made 5 Stripe calls, the fixed code makes 1.
- **One Stripe sandbox serves local and production,** and Stripe sends every event to every endpoint. Production returned 500 for refund events from local test runs (the policy wasn't in its database, so the log insert failed its foreign key), and Stripe kept retrying. The webhook now acknowledges events for unknown policies with 200 and logs them as ignored. Separate Stripe sandboxes per environment would be the production-grade answer.
