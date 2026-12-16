# Sandbox integration evidence

PolicyDesk uses two sandbox integrations:
- **Stripe (test mode):** Checkout payments, refunds and signed webhooks.
- **Resend:** customer emails. Every email goes to Resend's test inbox `delivered@resend.dev`; the log records the customer it was meant for.

Everything below comes from the **live deployment** on Dec 16, 2026, during the walkthrough recording. Production was reset to the demo seed at 15:20 UTC, so these are the only records in it.

**See it live:** sign in at https://policydesk-app.vercel.app/login as the broker (`alex@broker.test` / `PolicyDeskDemo!2026`, or click **Alex Rivera**), then open **Integration log** in the top bar. Each policy's **Payments and refunds** tab shows the same Stripe IDs, plus a reconciliation check against Stripe.

## Integration log (live, 19 entries, 0 errors)

![Integration log](docs/evidence/integration-log.png)

## What each entry shows

Times are UTC on Dec 16, 2026. *Out* = PolicyDesk called the service. *In* = a signed Stripe webhook arrived.

### Pied Piper, Inc. · CYB-2026-00042 (mid-term corrections)

| Time | Dir | Operation | Stripe / Resend ID | What it is |
|---|---|---|---|---|
| 15:20:56 | Out | paymentIntents.create (seed) | `pi_3UnK0hJysK0ChOm80Z1ergzG` | Initial premium, $2,250.00, test card •••4242 |
| 15:21:12 | Out | paymentIntents.create (seed) | `pi_3UnK0yJysK0ChOm80mFxqzxE` | Social Engineering add-on, $328.90 |
| 15:30:45 | Out | refunds.create | `re_3UnK0yJysK0ChOm80ZlJiWiq` | Correction to a later date: $36.43 refunded to the newest payment |
| 15:30:46 | In | webhook refund.created | `evt_3UnK0yJysK0ChOm80blYkAND` | Stripe confirms the refund was created |
| 15:30:46 | In | webhook refund.updated | `evt_3UnK0yJysK0ChOm809NLEIJw` | Refund status settles to succeeded |
| 15:30:45 | Out | emails.send ×5 | `01a27f7a-…` | Receipts for both payments, coverage change, correction and refund notices |
| 15:32:11 | Out | emails.send | `01a27f7b-86ae-…` | Notice of a second correction |
| 15:32:29 | Out | checkout.sessions.create | `cs_test_a0XLq5OzaMnlbSsj58znfvZBLupSgy3tjHFYBQbM1b77Dw9QVwHKqmz3UN` | Checkout for the $28.76 balance due |
| 15:33:03 | In | webhook checkout.session.completed | `evt_1UnKCRJysK0ChOm8yOwEuhrB` | Payment confirmed; only the webhook marks it paid (`pi_3UnKCQJysK0ChOm804PQXerr`) |
| 15:33:03 | Out | emails.send | `01a27f7c-531e-…` | Payment receipt |

After these steps the balance is $0.00, and reconciliation shows payments ($2,607.66) and refunds ($36.43) matching Stripe exactly:

![Pied Piper payments and reconciliation](docs/evidence/pied-piper-payments.png)

### Hooli, Inc. · CYB-2026-00043 (new business, binds only after payment)

| Time | Dir | Operation | Stripe / Resend ID | What it is |
|---|---|---|---|---|
| 15:36:15 | Out | checkout.sessions.create | `cs_test_a0uHaIvBsy8wfiVJKVpzQr8stjfCJPq84aAHCTTZQmY6RYqRERaufQXH5x` | Checkout for the $3,400.00 premium |
| 15:36:42 | In | webhook payment_intent.payment_failed | `evt_3UnKFxJysK0ChOm812RLN0UX` | A declined test card (`pi_3UnKFxJysK0ChOm81f8nCxzm`); the policy stays unbound |
| 15:36:42 | Out | emails.send | `01a27f7f-a8ae-…` | Payment-failed email |
| 15:36:53 | In | webhook checkout.session.completed | `evt_1UnKG8JysK0ChOm8Y0DBW9kK` | The retry succeeds, and the policy binds |
| 15:36:53 | Out | emails.send | `01a27f7f-d3e3-…` | Payment receipt |

![Hooli payments](docs/evidence/hooli-payments.png)

## How it's wired

- Webhooks are signature-verified, and duplicates are deduplicated by Stripe event ID.
- Every Stripe write (checkout, refund) carries an idempotency key.
- Refunds run under a row lock, so overlapping webhook deliveries cannot create a second refund. [DECISIONS.md](DECISIONS.md) describes the race found in testing.
- Webhook endpoint: `https://policydesk-app.vercel.app/api/stripe/webhook`.
