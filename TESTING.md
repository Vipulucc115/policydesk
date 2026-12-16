# End-to-end test guide

Run against **http://localhost:3000** (local database, Stripe test mode). Start from a clean seed (`npm run db:reset`) so the amounts below match exactly. The same steps work on https://policydesk-app.vercel.app; reset production afterwards.

**Logins:** the login page has one-click buttons. Password for every account: `PolicyDeskDemo!2026`.

**Stripe test values** (any future expiry, any CVC, any name; postcode if asked: 94301):

| Case | Card / account |
|---|---|
| Card succeeds | `4242 4242 4242 4242` |
| Card declined | `4000 0000 0000 0002` |
| Bank (ACH) succeeds | routing `110000000`, account `000123456789` |
| Bank (ACH) fails | routing `110000000`, account `000222222227` |

On Stripe's bank-account screen, choose **Enter bank details manually** (not the bank login).

---

## Part 1 · Sign-in and roles (2 min)

1. Open the login page. **Check:** four demo account cards and a folded "Sign in with email".
2. Expand "Sign in with email", enter `alex@broker.test` with a wrong password. **Check:** an error appears and you stay on the login page.
3. Log in as **Alex (broker)**. **Check:** dashboard with 1 active policy, Pied Piper at $0.00, three customer cards.
4. Log out, log in as **Richard (policyholder)**. **Check:** you land straight on his policy (no broker nav). Then type `/broker` in the address bar. **Check:** you're sent to the login page; policyholders can't open broker pages.

## Part 2 · The correction scenario (Pied Piper, 5 min)

Starting point: Pied Piper has base cover ($1,800) + ransomware ($400) from Nov 1, 2026, and Social Engineering ($350/yr) added from Nov 23, all paid.

1. As **Alex**, open **CYB-2026-00042**. **Check:** balance $0.00, "Paid up", reconciliation "Matches Stripe".
2. On **Social Engineering**, click **Correct date**, pick **Nov 16, 2026**, click **Preview**. **Check:**
   - Reversal of original charge **−$328.90**
   - New charge $350 × 350 ÷ 365 = **$335.62**
   - Net effect **$6.72** (amount due)
3. Click **Confirm correction** without the reason or checkbox. **Check:** the browser asks for the reason first; without the checkbox the app refuses and explains why.
4. Enter a reason, tick the "no known losses" box, confirm. **Check:** balance **$6.72** due; the Statement tab still shows the original $328.90 charge, its reversal and the new $335.62 charge; History shows the correction with your reason.
5. Log in as **Richard**. **Check:** an orange card "$6.72 is due" with a **Pay $6.72** button.
6. Click Pay. On Stripe, first try the **declined card** `4000 0000 0000 0002`. **Check:** Stripe shows the decline and you stay on Stripe.
7. Pay with `4242 4242 4242 4242`. **Check:** you return to a "Payment received" screen showing $6.72 (it may say "Confirming" for a second until Stripe's webhook arrives). Back on the policy: "You're all paid up".
8. As **Alex**, correct Social Engineering again to **Nov 30, 2026** and preview. **Check:** net effect **−$13.43** (refund). Tick "insured agrees" and confirm.
9. Open **Payments and refunds**. **Check:** two refunds, both Succeeded: **$6.72** (on the $6.72 payment, newest first) and **$6.71** (on the $328.90 payment). Balance $0.00.
10. **Check reconciliation:** Matches Stripe; Social Engineering net **$322.19**.

## Part 3 · New business: quote → pay → bind (Hooli, 5 min)

1. As **Alex**, on the Hooli card click **New policy →**.
2. Set start date **Dec 1, 2026**, tick **Cyber Extortion / Ransomware**, click **Update price**. **Check:** due to activate **$2,250.00** ($1,800 + $400 + $50 fee); term Dec 1, 2026 → Dec 1, 2027, 365 days; a "start date is in the past" confirmation appears.
3. Click **Issue quote** without ticking it. **Check:** refused. Tick it and issue. **Check:** policy shows "Payment pending" and $2,250.00 due to activate; the statement is empty (nothing is charged until payment).
4. Log in as **Gavin**. **Check:** "Pay $2,250.00 to activate your coverage". Pay with `4242…`.
5. **Check:** policy is **Active**, statement shows the three charges and the payment, balance $0.00.

## Part 4 · Add coverage and pay by bank (Hooli, 4 min)

1. As **Alex**, open Hooli's policy → **+ Add coverage**. Tick **Business Interruption**, effective **Jan 1, 2027**. **Check:** additional premium $500 × 334 ÷ 365 = **$457.53**. Confirm.
2. Log in as **Gavin** and pay **$457.53** with **US bank account** → enter details manually → routing `110000000`, account `000123456789`. **Check:** the payment shows Processing or Succeeded; once succeeded, balance $0.00. Wait for Succeeded before Part 5: a policy with a payment still processing can't be cancelled.
3. Optional: repeat on another quote with account `000222222227`. **Check:** the payment fails, the balance stays due, and History lists the failed attempt.

## Part 5 · Cancellation with refund (Hooli, 3 min)

1. As **Alex**, open Hooli's policy → **Cancel policy**, date **Jun 1, 2027**, Preview. **Check:**
   - Base returns **$902.47**, Extortion **$200.55**, Business Interruption **$250.68**
   - Policy fee $50.00 kept (returns $0.00)
   - Total return premium **$1,353.70**
2. Pick a reason and confirm. **Check:** two refunds, newest payment first: **$457.53** (the bank payment) and **$896.17** (the $2,250 payment). Status shows the cancellation date; reconciliation matches.

## Part 6 · New customer (2 min)

1. As **Alex**, **New customer**: fill in a fictional startup in **NY** (any name, email like `ada@example.test`, ZIP `10001`). **Check:** you land on its new-policy page with a "Customer created" note.
2. Log out and log in by email with that address and the demo password. **Check:** "Your quote is on its way".

## Part 7 · Evidence (3 min)

1. As **Alex**, open **Integration log**. **Check:** Stripe calls (checkout sessions, refunds) and incoming webhooks, all OK.
2. Click **Send pending emails**. **Check:** Resend rows appear with OK. In the Resend dashboard (Emails), the messages arrive at `delivered@resend.dev`.
3. In the Stripe dashboard (sandbox) → Payments: the $6.72, $2,250.00 and $457.53 payments and the four refunds are there with the same IDs as the app.

## If something looks wrong

- **Payment stuck on "Confirming":** the webhook didn't arrive. Locally, the `stripe listen` forwarder must be running.
- **Amounts differ:** the database wasn't freshly reset, or a different date was picked.
- **Start over:** `npm run db:reset` (local database only).
