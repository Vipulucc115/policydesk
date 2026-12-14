# PolicyDesk

Policy administration for cyber liability insurance for startups. Brokers quote and issue policies, add coverage mid-term, correct effective dates and cancel. Policyholders see what they owe and pay. Every dollar is traced in an append-only ledger and reconciled with Stripe.

**Live app:** https://policydesk-app.vercel.app
**Track:** Track 1 · Policy administration
**Decision log:** [DECISIONS.md](DECISIONS.md) · **Business spec:** [BUSINESS_SPEC.md](BUSINESS_SPEC.md) · **Tech spec:** [TECH_SPEC.md](TECH_SPEC.md)

## Logging in

The login page has one-click buttons for every demo account. To sign in by hand, use the password **`PolicyDeskDemo!2026`** with any of these:

| Role | Email | What you'll see |
|---|---|---|
| Broker | `alex@broker.test` | All policies and customers, the money actions, the integration log |
| Broker | `sam@broker.test` | Same as Alex (a second actor for the history) |
| Policyholder | `richard@piedpiper.example` | Pied Piper's paid, mid-term policy (the correction scenario) |
| Policyholder | `gavin@hooli.example` | Hooli: a customer with no policy yet (quote → pay → bind) |
| Policyholder | `pepper@stark.example` | Stark Industries, New York |

All customers and companies are fictional. All payments are Stripe **test mode**; no real money moves.

## The correction scenario (try it in about 2 minutes)

Pied Piper bought the policy on Nov 1, 2026 ($1,800 base cover + $400 ransomware add-on + $50 policy fee) and added **Social Engineering** ($350/yr) from Nov 23, all paid.

1. **Broker → Pied Piper's policy → Social Engineering → Correct date → Nov 16.**
   The preview reverses the original $328.90 charge and rebooks $350 × 350/365 = **$335.62**, so **$6.72 is due**. Confirm.
2. **Log in as Richard → Pay $6.72** with card `4242 4242 4242 4242` (any future date, any CVC). The payment page updates when Stripe's webhook arrives.
3. **Broker → correct the same coverage to Nov 30.** The customer is now owed **$13.43**. PolicyDesk issues real Stripe refunds, newest payment first: $6.72 on the $6.72 payment and $6.71 on the $328.90 payment.
4. Open the **Statement** (click any row for "How was this calculated?"), **History**, **Payments & refunds** and the **Reconciliation** panel. The balance is $0.00, ledger payments and refunds equal Stripe's records, and Social Engineering nets to $322.19 (= $350 × 336/365).

Other things to try: add coverage, cancel a policy (pro-rata refund, the $50 fee is kept), issue a quote to Hooli and pay it by bank account (ACH).

## How the money works

- **Pricing:** annual premium per coverage, prorated by day: `annual × days covered ÷ days in term`, rounded half-up to the cent. Each coverage is its own charge line. The $50 policy fee is fully earned at bind and never refunded.
  - Base: Network Security & Privacy Liability + Breach Response, $1,800/yr
  - Add-ons: Cyber Extortion $400, Business Interruption $500, Social Engineering $350, Regulatory $300
- **Dates** are calendar dates in the policy's time zone (stored as `YYYY-MM-DD`, never as JS `Date`), so a policy never shifts a day with the server's or viewer's time zone. Tests run in 4 time zones, from UTC−8 to UTC+14.
- **Ledger:** append-only (a database trigger blocks updates and deletes). Five entry types: charge, reversal, return premium, payment, refund. Balance = sum of entries; positive means the customer owes.
- **Corrections reverse and rebook** rather than post a net adjustment, so the original charge stays visible. Moving a date earlier requires a "no known losses" confirmation; moving it later requires "insured agrees".
- **Refunds** go automatically when the balance is negative, split across payments newest first, each with an idempotency key.
- **Confirm = preview:** the server recalculates under a row lock and rejects the action if the amount changed since the preview.

## Integrations

| Service | Mode | Used for |
|---|---|---|
| **Stripe** | Live sandbox (test keys) | Hosted Checkout (card + US bank account/ACH), signed webhooks, refunds. Seed payments are real test PaymentIntents. |
| **Resend** | Live (test sender) | Notices to policyholders: payment receipt, coverage change, correction, refund. Customer addresses are fictional, so sends go to Resend's test inbox `delivered@resend.dev`; the intended recipient is stored and shown. |

Nothing is simulated. The broker's **Integration log** page lists every outgoing call and incoming webhook with its Stripe or Resend ID.

**Stripe test values**

| Case | Value |
|---|---|
| Card succeeds | `4242 4242 4242 4242` |
| Card declined | `4000 0000 0000 0002` |
| ACH succeeds | routing `110000000`, account `000123456789` |
| ACH fails | routing `110000000`, account `000222222227` |
| ACH stays processing | routing `110000000`, account `000000000009` |

**Webhook safety:** the signature is verified; the event ID is the primary key of `stripe_events`, so a redelivered event is ignored; the event is applied in the same transaction as the dedupe insert; only webhooks (never the browser redirect) mark a payment as succeeded. Local and production share one Stripe sandbox, so each environment acknowledges and ignores events for policies it doesn't hold.

## Running locally

Requires Node 22+ and Docker.

```bash
cp .env.example .env.local        # add your Stripe test key and Resend key
docker compose up -d              # Postgres 16 on port 5433
npm install
npm run db:reset                  # migrate + seed (local database only)
npm run dev                       # http://localhost:3000
```

To receive Stripe webhooks locally, run the Stripe CLI and put the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET`:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,payment_intent.payment_failed,refund.created,refund.updated,refund.failed
```

## Tests

```bash
npm test                    # domain tests: proration, rounding, dates, refund allocation, cancellation
npm run test:tz             # the same suite in 4 time zones
npm run check:refund-race   # five overlapping refund runs must call Stripe once (local database)
```

## Project layout

```
src/domain/       pure money and date logic (pricing, rules, refund allocation), unit tested
src/server/       use cases (core.ts), read models (view.ts), auth and sessions
src/integrations/ Stripe and Resend clients, integration log, email outbox
src/db/           client, SQL migration (constraints + append-only trigger), seed, reset
src/app/          Next.js pages, server actions, the Stripe webhook route
```

## Deployment

Vercel (Next.js) + Neon Postgres (pooled connection for the app, direct connection for migrations). Environment variables are the ones in `.env.example`; the production Stripe webhook points at `/api/stripe/webhook`.
