# Tech Spec — Track 1 · Policy Administration

Implements [BUSINESS_SPEC.md](BUSINESS_SPEC.md). Section references like "§5 X3" point to it.

Status key: ✅ agreed · 🟡 proposed, awaiting review · ⬜ not started

---

## T1. Stack, hosting, repo layout ✅ (agreed 2026-12-15)

| Concern | Choice | Reason |
|---|---|---|
| App | **Next.js (App Router) + TypeScript**, one app: server actions plus one webhook route handler | Matches Corgi's stack; one deploy |
| DB | **PostgreSQL on Neon** (free; Vercel integration) | `DATE`, row locks, unique constraints for idempotency |
| ORM | **Drizzle**, with `date` columns in `mode: 'string'` | Prisma turns `DATE` into a JS `Date` at UTC midnight (the time zone trap); Drizzle keeps `"YYYY-MM-DD"` strings and has readable SQL migrations |
| Validation | zod | Shared by forms and actions |
| UI | Tailwind + shadcn/ui | Fast, clean |
| Dates | Own module: epoch-day integers, `Intl` for "today in time zone" | No `Date` traps; the code reviewers read |
| Money | Integer cents, integer-only rounding | No floats |
| Auth | Own: bcrypt + signed HTTP-only cookie (`jose`) | Two roles plus an invite link; Auth.js costs more than it saves |
| Payments / email | `stripe`, `resend` SDKs | |
| Tests | Vitest | |
| Hosting | **Vercel** (Hobby), Node runtime, `TZ=UTC` | Public HTTPS URL for webhooks and submission. The README notes AWS (ECS/RDS) for production |
| Local | Next dev + Neon dev branch + **Stripe CLI** `listen --forward-to` (and event replay) | |
| Package manager | pnpm via corepack | |

**Layers** (one app, separated by code):
```
src/domain/        pure functions, no I/O: dates, money, pricing, cancellation, correction, statuses
src/server/        use cases (issuePolicy, bindOnPayment, addCoverage, correctEffectiveDate, cancelPolicy),
                   DB transactions, integration calls
src/integrations/  stripe.ts, resend.ts, webhook handler
src/db/            drizzle schema, SQL migrations, seed
src/app/           routes: /broker/*, /portal/*, /api/stripe/webhook
src/components/    UI
```
**Rule:** all money math lives in `domain/` as pure, unit-tested functions. `server/` only orders the steps and saves the results.

**Accounts (the user creates them, free and in test mode):** GitHub, Vercel, Neon, Stripe, Resend. Keys go in `.env.local` and Vercel env vars; `.env.example` is committed.

## T2. Data model and schema ✅ (agreed 2026-12-15)

Conventions:
- `id uuid default gen_random_uuid()`.
- Money is `bigint` cents.
- Calendar dates are `date` (Drizzle string mode).
- Instants are `timestamptz`.
- Actor columns appear on every money or policy record: `actor_type ('USER'|'STRIPE'|'SYSTEM')`, `actor_user_id uuid null`.

### Catalog (code, not DB)
`src/domain/catalog.ts` holds the 5 coverages from §1.1 (code, name, kind, limit, annual rate) and `POLICY_FEE_CENTS = 5000`. It's versioned with the code. Rates are **copied onto coverage lines** at quote or endorsement time (§2 P6), so changing the catalog never changes an issued policy.

### Tables

**users**
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| email | text unique | stored lowercase |
| name | text | |
| role | enum `BROKER`/`POLICYHOLDER` | |
| customer_id | uuid FK null | required if and only if POLICYHOLDER (CHECK) |
| password_hash | text null | null until the invite is accepted |
| invite_token_hash | text null | SHA-256 of the one-time token |
| invite_expires_at | timestamptz null | 7 days |
| created_at | timestamptz | |

**customers**
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| legal_name, contact_name, email, phone? | text | |
| street, city, zip | text | |
| state | char(2) | locked once any policy is bound (enforced in `server/`) |
| industry | enum | SAAS, FINTECH, HEALTHTECH, AI_ML, ECOMMERCE, OTHER |
| stripe_customer_id | text null unique | created lazily on first checkout |
| created_by, created_at, updated_at | | |

**policies**
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_number | text unique null | `CYB-YYYY-NNNNN` from a Postgres sequence, assigned at issue |
| customer_id | uuid FK | |
| status | enum `DRAFT`/`PAYMENT_PENDING`/`BOUND`/`CANCELLED` | the stored lifecycle; the six displayed statuses are calculated (§1.6) |
| start_date, end_date | date | CHECK end > start; end = start + 1 year |
| term_days | int | 365 or 366, stored for transparency |
| timezone | text | IANA zone from the customer's state, copied at issue |
| fee_cents | bigint | 5000, copied at issue |
| no_known_loss_at_issue | bool | required true when start < today |
| bound_at | timestamptz null | |
| cancel_effective_date | date null | |
| cancel_reason | enum null | INSURED_REQUEST, REPLACED, UNDERWRITING, ISSUED_IN_ERROR |
| cancelled_at | timestamptz null | booked time |
| created_by, created_at | | |

**coverage_lines** (versions; never updated except `state`)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK | |
| coverage_code | text | BASE, EXTORTION, BI, SOCIAL_ENG, REGULATORY |
| limit_cents, annual_rate_cents | bigint | snapshot |
| effective_date, end_date | date | end = policy end |
| state | enum `QUOTED`/`ACTIVE`/`CORRECTED`/`VOIDED` | QUOTED before bind (deletable while Draft/revise); "Ended by cancellation" is calculated |
| replaces_line_id | uuid FK null | the version this one corrects |
| created_by_txn_id | uuid FK null | the transaction that created it (null while QUOTED) |
| — | partial unique index | one ACTIVE or QUOTED line per (policy_id, coverage_code) |

**policy_transactions** (business events; insert-only)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK | |
| seq | int | per-policy display number; unique (policy_id, seq) |
| type | enum | `ISSUE`, `BIND`, `ENDORSEMENT`, `CORRECTION`, `CANCELLATION`, `VOID`, `REVISE` |
| effective_date | date null | |
| corrects_txn_id | uuid FK null | for CORRECTION or VOID |
| details | jsonb | e.g. `{coverage_code, old_date, new_date}` or `{added: [...]}` |
| reason_code / reason_text | text null | reason_text is broker-only |
| customer_label | text | the fixed plain-language label (§1.5 C6) |
| attestation | enum `NONE`/`NO_KNOWN_LOSS`/`INSURED_AGREES` | |
| actor_type, actor_user_id | | |
| booked_at | timestamptz | |

**ledger_entries** (append-only, enforced by a DB trigger that rejects UPDATE and DELETE)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK | |
| type | enum `CHARGE`/`REVERSAL`/`RETURN_PREMIUM`/`PAYMENT`/`REFUND` | |
| amount_cents | bigint | signed. CHECK: CHARGE, REFUND > 0; REVERSAL, RETURN_PREMIUM, PAYMENT < 0 |
| txn_id | uuid FK null | the policy transaction that caused it |
| coverage_line_id | uuid FK null | null for fee, payment, refund |
| payment_id | uuid FK null | for PAYMENT |
| refund_id | uuid FK null | for REFUND |
| reverses_entry_id | uuid FK null **unique** | an entry can be reversed at most once |
| kind | text | `PREMIUM`, `FEE`, `ADDITIONAL_PREMIUM`, … (display key) |
| period_start, period_end | date null | coverage period this amount pays for |
| calc | jsonb null | `{annual_rate_cents, days, term_days, numerator, rounded}`; the drill-down reads this |
| actor_type, actor_user_id, booked_at | | |
| — | CHECK | at least one of txn_id, payment_id, refund_id is set |

**payments** (one row per checkout attempt)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK | |
| purpose | enum `BIND`/`BALANCE` | |
| amount_cents | bigint | locked at creation |
| status | enum `CREATED`/`PROCESSING`/`SUCCEEDED`/`FAILED`/`EXPIRED` | |
| method | text null | `card` / `us_bank_account`, from Stripe |
| method_label | text null | e.g. "Visa •••4242", "Bank •••6789" |
| stripe_checkout_session_id | text unique | |
| stripe_payment_intent_id | text unique null | |
| failure_reason | text null | |
| created_by_user_id, created_at, updated_at | | |
| — | **partial unique index** on policy_id where status in (CREATED, PROCESSING) | the DB enforces one attempt in flight (§3 I5) |

**refunds**
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id, payment_id | uuid FK | |
| txn_id | uuid FK | the cancellation or correction that caused it |
| amount_cents | bigint | ≤ the payment's remaining refundable amount (checked in `server/`) |
| status | enum `PENDING`/`SUCCEEDED`/`FAILED` | |
| stripe_refund_id | text unique null | |
| idempotency_key | text unique | sent to Stripe |
| failure_reason | text null | |
| created_at, updated_at | | |

**stripe_events** (webhook inbox)
| column | type | notes |
|---|---|---|
| id | text PK | Stripe `evt_…`; the PK makes duplicates impossible |
| type | text | |
| payload | jsonb | |
| received_at, processed_at | timestamptz | |
| error | text null | |

**integration_log** (the evidence page, §3 I8)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| direction | enum `IN`/`OUT` | |
| provider | enum `STRIPE`/`RESEND` | |
| operation | text | e.g. `webhook checkout.session.completed`, `checkout.sessions.create`, `refunds.create`, `emails.send` |
| external_id | text null | evt_/cs_/re_/email id |
| policy_id | uuid null | |
| outcome | enum `OK`/`DUPLICATE_IGNORED`/`ERROR` | |
| summary | jsonb | small, no secrets |
| at | timestamptz | |

**notifications** (email outbox)
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK null | |
| template | text | INVITE, PAYMENT_RECEIPT, PAYMENT_FAILED, COVERAGE_CHANGED, CORRECTION, CANCELLED, REFUND |
| to_email | text | |
| payload | jsonb | |
| status | enum `PENDING`/`SENT`/`FAILED` | |
| resend_id | text null | |
| attempts | int | |
| created_at, sent_at | | |

**audit_events** (non-financial edits, §1.5 C4)
`id, entity ('customer'), entity_id, actor_user_id, changes jsonb {field: [old, new]}, at`

### Calculated, never stored
- **Displayed policy status** (Draft / Payment pending / Issued / Active / Cancelled / Expired) comes from `status`, dates, `cancel_effective_date` and today in `timezone`.
- **Balance** = `SUM(amount_cents)` from ledger_entries.
- **Billing status** comes from balance + payments in flight + pending or failed refunds.
- **Net premium per coverage** = sum of CHARGE + REVERSAL + RETURN_PREMIUM grouped by `coverage_code`, through coverage_lines.

### Entity map
```
customers 1─* policies 1─* coverage_lines (versions, replaces_line_id ↺)
users *─1 customers (policyholder)      policies 1─* policy_transactions (corrects_txn_id ↺)
policies 1─* ledger_entries *─1 policy_transactions | payments | refunds | coverage_lines
payments 1─* refunds        stripe_events → (processing) → payments/refunds/ledger
```
## T3. Domain core: dates, money, pricing, ledger ✅ (agreed 2026-12-15)

Everything in `src/domain/` is **pure**: no DB, no I/O, no `new Date()` (except `todayIn`, which takes `now` as a parameter). Every function here has table-driven tests built from the business spec's worked examples.

### `dates.ts`
```ts
type CalDate = string & { __brand: 'CalDate' }        // "YYYY-MM-DD"
parseCalDate(s: string): CalDate                     // regex plus a real-date check (rejects 2027-02-30)
toEpochDay(d: CalDate): number                       // days since 1970-01-01, pure integer arithmetic
fromEpochDay(n: number): CalDate                     // (Howard Hinnant's civil-date algorithm, no Date object)
daysBetween(a: CalDate, b: CalDate): number          // toEpochDay(b) - toEpochDay(a); start counts, end doesn't
addOneYear(d: CalDate): CalDate                      // same month and day next year; Feb 29 → Mar 1
todayIn(tz: string, now: Date): CalDate              // Intl.DateTimeFormat('en-CA', {timeZone: tz})
STATE_TZ: Record<UsState, string>                    // 50 states + DC → primary IANA zone (§1.5 C2)
```
- **Why no `Date`:** with no JS `Date` in the day math, the server's `TZ` cannot affect amounts, so the UTC-midnight bug can't happen.
- **Feb 29 rule:**
  - A policy starting **2028-02-29** ends **2029-03-01**.
  - `term_days` is always the actual `daysBetween(start, end)`, here 366. Every other start gives 365, or 366 when the term crosses a Feb 29.
  - **Assumption** logged: the anniversary of Feb 29 is Mar 1.

### `money.ts`
```ts
type Cents = number                                   // asserted Number.isSafeInteger
prorate(annualCents, days, termDays): { cents, numerator, termDays }
  // numerator = annualCents * days
  // cents = floor((2 * numerator + termDays) / (2 * termDays))   ← half-up, integers only, no floats
formatUSD(cents): string                              // "$1,285.48", "−$6.71"
```
- `prorate(r, term, term) === r` exactly, so a full-term charge always equals the annual rate.
- Safe range: annualCents ≤ about 10⁹ × days 366 is far below 2⁵³.

### `catalog.ts`
The 5 coverages (code, name, kind BASE/ADDON, limit_cents, annual_rate_cents) and `POLICY_FEE_CENTS = 5000`.

### `pricing.ts`
```ts
quote(codes, start): { end, termDays, lines: [{code, limit, rate, cents}], feeCents, totalCents }
  // BASE required; full term, so line cents = rate; total = sum + fee      (§2 P1–P2)
additionalPremium(rate, effective, policyEnd, termDays) = prorate(rate, daysBetween(effective, policyEnd), termDays)   (§4 E4)
```

### `cancellation.ts`
```ts
cancellationReturns(policy, activeLines, cancelDate): [{lineId, charged, earnedDays, earned, returned}]
  // per ACTIVE line (current version):
  //   earnedDays = max(0, daysBetween(line.effective, cancelDate))
  //   earned     = prorate(line.rate, earnedDays, termDays).cents
  //   returned   = charged − earned      (charged = that version's CHARGE amount)
  //   → earned + returned = charged exactly; line effective ≥ cancelDate → returns all
  // fee: returned 0 (fully earned)                                            (§5 X1, X3)
```

### `correction.ts`
```ts
planCorrection(line, currentChargeCents, newDate, policy):
  { reversalCents: −currentChargeCents,
    newChargeCents: additionalPremium(line.rate, newDate, policy.end, termDays),
    deltaCents, direction: 'EARLIER' | 'LATER', requiredAttestation: 'NO_KNOWN_LOSS' | 'INSURED_AGREES' }
  // rejects: newDate == current, < start, ≥ end                              (§7 K1–K6)
```

### `settlement.ts` — one rule for every refund
```ts
refundToIssue(balanceCents, pendingRefundCents) = max(0, −balanceCents − pendingRefundCents)
allocateRefund(amount, payments[{id, amount, refundedOrPending, createdAt}]): [{paymentId, cents}]
  // newest payment first, each capped at amount − refundedOrPending           (§5 X5)
```
- **Netting falls out automatically:** return premium and reversal entries are posted first. If the balance is still positive, nothing is refunded (the customer still owes). If it's negative, exactly that credit is refunded.
- The same function runs after cancellations and after "later" corrections, so there's one refund code path.

### `status.ts`
```ts
displayStatus(policy, today): 'Draft'|'Payment pending'|'Issued'|'Active'|'Cancelled'|'Expired' (+ cancelsOn?)
billingStatus(balance, payments, refunds): {label, amountCents}   // precedence §1.6 S3
```

### `ledger.ts`
- **Entry builders:** `chargeEntry`, `reversalEntry(of)`, `returnPremiumEntry`, `paymentEntry`, `refundEntry`. They enforce the sign and attach `calc` (`{annual_rate_cents, days, term_days, numerator, rounded}`) and `period_start` / `period_end`.
- **Read helpers:** `balance(entries)`, `netPremiumByCoverage(entries, lines)`.
- **Invariants**, used by tests and by the reconciliation panel (§6 H7):
  1. `balance == Σ amount_cents`.
  2. For each coverage: `net == prorate(rate, days(currentEffective → (cancelDate ?? end)), termDays)`, the K5 invariant. After cancellation, net = earned.
  3. `Σ PAYMENT == −Σ succeeded Stripe amounts` and `Σ REFUND == Σ succeeded Stripe refunds`.

### Tests required (`src/domain/*.test.ts`)
| Case | Expected |
|---|---|
| Quote BASE + EXTORTION | lines 180000 + 40000, fee 5000, total **225000** |
| AP SOCIAL_ENG eff 2027-03-15, term 2027-01-01 | 292 days → **28000** |
| Correction → 2027-03-08 | new 28671, delta **+671** |
| Seed correction 2026-11-23 → 11-16 (term 2026-11-01) | 32890 → 33562, delta **+672** (K6 rounding case) |
| Correction later → 2026-11-30 | 32219, delta **−671** → refund 671 to the endorsement's payment |
| Cancellation 2027-07-01 (§5 example) | returns 90740 / 20164 / 17644, total **128548**; fee 0 |
| Cancellation with $280 unpaid | refund **100548** |
| Flat cancel on start | return all premium, fee kept |
| Refund allocation 128548 over payments [225000 (Jan 1), 28000 (Mar 14)] | 28000 → Mar 14, 100548 → Jan 1 |
| Half-up | prorate(1, 1, 2) = 1; prorate(1, 1, 3) = 0 |
| Feb 29 start 2028-02-29 | end 2029-03-01, term 366 |
| Term crossing 2028-02-29 (start 2027-06-01) | term 366 |
| `todayIn` near midnight | same `now` gives different dates in LA vs NY |
| **Property tests** (fast-check) | earned + returned = charged; K5 invariant holds after random correction sequences; refund allocation never exceeds any payment |
| **Time zone matrix** | the suite runs under `TZ=UTC`, `America/Los_Angeles`, `Asia/Kolkata` and `Pacific/Kiritimati` with identical results (CI script) |
## T4. Workflows, DB transactions, concurrency, idempotency ✅ (agreed 2026-12-15)

### Schema amendments from this section (apply to T2)
- `ledger_entries`: **unique (payment_id) where type = PAYMENT** and **unique (refund_id) where type = REFUND**. One cash entry per Stripe money movement, even if its webhook is processed twice.
- `policy_transactions.request_id uuid unique`: a client-generated ID per form submit, so a double-click returns the first result instead of acting twice.
- Allowed payment transitions: `CREATED → PROCESSING | SUCCEEDED | FAILED | EXPIRED`, `PROCESSING → SUCCEEDED | FAILED`, `FAILED → SUCCEEDED` (the customer retried a different card in the same Checkout session). SUCCEEDED and EXPIRED are final, except that a success event always wins (see W4).

### W1. The shape of every broker or policyholder action
```
1. requireRole(...)                      session → user, role, customer scope
2. zod.parse(input)                      includes request_id
3. BEGIN
4.   SELECT * FROM policies WHERE id = $1 FOR UPDATE      ← serializes ALL changes to one policy
5.   if exists(policy_transactions.request_id) → return the earlier result (double-submit)
6.   load the current lines, Σ ledger, payments in flight, refunds pending
7.   assertAllowed(action, policyState)  ← one guard table (below)
8.   plan = domain.fn(...)               ← pure: amounts, entries, attestation required
9.   INSERT policy_transactions, coverage_lines, ledger_entries, refunds(PENDING), notifications(PENDING)
10. COMMIT
11. after commit: executeRefunds(...) and drainOutbox(policyId)   ← external calls, retry-safe
```
- **Write to the DB first, then call the outside world.** No Stripe refund or email ever happens without a committed record behind it.
- If the external call fails, the record stays PENDING and can be retried with the **same idempotency key**.

### W2. Guard table (`assertAllowed`)
| Action | Draft | Payment pending | Bound (Issued/Active) | Cancelled | Expired | Extra conditions |
|---|---|---|---|---|---|---|
| Edit draft / issue quote | ✅ | — | — | — | — | issue: start within −60/+90 days of today; past start requires NO_KNOWN_LOSS |
| Revise quote (→ Draft) | — | ✅ | — | — | — | blocked if a payment is PROCESSING; expires any open Checkout session first |
| Start checkout | — | ✅ (amount = quote total) | ✅ if balance > 0 | ✅ if balance > 0 | ✅ if balance > 0 | no payment PROCESSING |
| Add coverage | — | — | ✅ | — | — | §4 E1–E3 |
| Correct effective date | — | — | ✅ | — | — | §7 K4, K7; no payment PROCESSING |
| Cancel | — | — | ✅ | — | — | §5 X2, X7; no payment PROCESSING |
| Retry refund | — | — | ✅ | ✅ | ✅ | a refund exists that is FAILED or PENDING without a Stripe ID |
| Edit customer | ✅ (state locked once any policy is BOUND) | | | | | |

### W3. Use cases (`src/server/`)
| Use case | Writes (one DB transaction) | After commit |
|---|---|---|
| `createCustomer` | customers, users(POLICYHOLDER, invite token hash), audit | returns the invite link |
| `editCustomer` | customers, audit_events | — |
| `saveDraft` | policies(DRAFT), coverage_lines(QUOTED) replaced freely | — |
| `issueQuote` | policy → PAYMENT_PENDING, policy_number, timezone, fee, term; ISSUE txn | — |
| `reviseQuote` | policy → DRAFT; REVISE txn; open payment → EXPIRED | Stripe `sessions.expire` is called **before** the transaction (W4) |
| `startCheckout` | payments(CREATED, amount locked) | Stripe `checkout.sessions.create` (idempotency key = payment.id) → save session ID → redirect |
| `addCoverage` | ENDORSEMENT txn, coverage_lines(ACTIVE), CHARGE per line, notification | drain outbox |
| `correctEffectiveDate` | CORRECTION txn, old line → CORRECTED, new line ACTIVE, REVERSAL + CHARGE, refunds via settlement, notification | executeRefunds, drain |
| `cancelPolicy` | policy → CANCELLED (+date, reason), CANCELLATION txn, RETURN_PREMIUM per line, refunds via settlement, notification | executeRefunds, drain |
| `retryRefund` | — | Stripe `refunds.create` with the same idempotency key |
| `acceptInvite`, `login` | users.password_hash | set session cookie |

### W4. Checkout, step by step (`startCheckout`)
1. If the policy has an attempt in **CREATED**, call `stripe.checkout.sessions.expire(old)` **outside** any DB lock.
   - If Stripe says it's already complete, **stop**: "A payment is already being processed." The webhook will settle it.
2. BEGIN → lock policy → re-check guards → mark the old attempt EXPIRED → insert a new `payments(CREATED, amount)` → COMMIT.
   - The partial unique index (T2 D5) guarantees only one attempt in flight.
3. Call `checkout.sessions.create` with:
   - `mode: payment`, `payment_method_types: ['card', 'us_bank_account']`
   - `customer` (Stripe customer created lazily)
   - one line item "Policy CYB-… premium" or "Amount due"
   - `metadata: {payment_id, policy_id}`
   - `expires_at` = now + 30 minutes
   - **idempotency key = payment.id**
4. Save the session ID and redirect. If step 3 fails, mark the attempt FAILED ("Could not start checkout").
- **Safety net:** if a race still lets two payments succeed, the second creates a negative balance, and settlement **refunds the overpayment automatically** (same refund path, F4).

### W5. Webhook processing (`/api/stripe/webhook`, Node runtime)
```
verify signature on the raw body (STRIPE_WEBHOOK_SECRET) → 400 if invalid
BEGIN
  INSERT INTO stripe_events(id, type, payload) ON CONFLICT (id) DO NOTHING
  if 0 rows → integration_log(IN, DUPLICATE_IGNORED) → COMMIT → 200      ← "send it twice" proof
  dispatch(event)     (locks the policy FOR UPDATE inside)
  integration_log(IN, OK); stripe_events.processed_at = now()
COMMIT → 200
on exception → ROLLBACK (the event row too) → integration_log(IN, ERROR) in a separate tx → 500 → Stripe retries
```
| Stripe event | Effect |
|---|---|
| `checkout.session.completed`, `payment_status = 'paid'` | `paymentSucceeded` |
| `checkout.session.completed`, `payment_status = 'unpaid'` (ACH) | attempt → PROCESSING ("Payment processing") |
| `checkout.session.async_payment_succeeded` | `paymentSucceeded` |
| `checkout.session.async_payment_failed` | attempt → FAILED (reason from the PaymentIntent) |
| `checkout.session.expired` | attempt → EXPIRED (if still CREATED or FAILED) |
| `payment_intent.payment_failed` | attempt → FAILED with decline reason. The session stays open, so the customer can retry another card, and a later success upgrades it (FAILED → SUCCEEDED) |
| `refund.created`, `refund.updated`, `refund.failed` | `applyRefundStatus` |

**`paymentSucceeded(payment)`**, inside the webhook transaction:
- If the payment is already SUCCEEDED → no-op (also protected by the unique PAYMENT entry index).
- Set SUCCEEDED and store method and label.
- If purpose = BIND and the policy is PAYMENT_PENDING: policy → BOUND, `bound_at`, lines QUOTED → ACTIVE, BIND txn, **CHARGE per line + FEE**, then the PAYMENT entry (§2 P4).
- Otherwise: PAYMENT entry only.
- Then settlement: if balance < 0 → refunds(PENDING) for the overpayment.
- Notification PAYMENT_RECEIPT.
- After commit: executeRefunds, drain.

**`applyRefundStatus(stripeRefund)`**:
- Find the refund by `stripe_refund_id` (or by metadata refund_id).
- On succeeded → refund SUCCEEDED + **REFUND ledger entry** (unique per refund) + notification REFUND.
- On failed → FAILED + reason (the balance stays a Credit; broker sees "Retry refund").
- **`executeRefunds`** also calls this with the synchronous API response, so the webhook and the API response share one idempotent path.

### W6. Refund execution (`executeRefunds`)
For each refund that is PENDING without a `stripe_refund_id`:
- Call `stripe.refunds.create({payment_intent, amount, metadata: {refund_id}}, {idempotencyKey: refund.idempotency_key})`.
- Save the ID, then `applyRefundStatus(response)`.
- A network failure leaves it PENDING with no ID, and **Retry** reuses the same key, so Stripe never refunds twice.

### W7. Outbox (`drainOutbox`)
- Sends PENDING notifications for the policy through Resend, with a 5-second timeout each.
- Marks them SENT (resend_id) or FAILED (attempts + 1).
- The broker can resend from the integration log.
- No cron: drained after each commit and on demand. Vercel Hobby cron is daily only, so a cron job would be no better.

### W8. Concurrency summary
| Risk | Protection |
|---|---|
| Two brokers act on the same policy | `SELECT … FOR UPDATE` on the policy row in every write path; per-policy `seq` taken under the lock |
| Double-click / form resubmit | `request_id` unique on policy_transactions |
| Two checkouts at once | Partial unique index + expire-before-create; overpayment auto-refund as the last resort |
| Webhook delivered twice / replayed | `stripe_events` PK + unique PAYMENT/REFUND ledger entries |
| Webhook arrives before the redirect / out of order | The status machine only moves forward; the redirect page just reads the DB |
| Stripe call fails after DB commit | PENDING record + same idempotency key on retry |
| Ledger tampering or bug | Append-only trigger, sign CHECK, unique `reverses_entry_id` |
## T5. Integrations: Stripe and Resend ✅ (agreed 2026-12-15)

### Environment variables (`.env.example`)
```
DATABASE_URL=            # Neon
SESSION_SECRET=          # 32+ random bytes, for signing the session cookie
APP_BASE_URL=            # http://localhost:3000 | https://<app>.vercel.app
STRIPE_SECRET_KEY=       # sk_test_... (test mode only; startup fails if it starts with sk_live_)
STRIPE_WEBHOOK_SECRET=   # whsec_... (Dashboard endpoint, or `stripe listen` locally)
RESEND_API_KEY=          # re_...
EMAIL_FROM=              # "Corgi Trial <onboarding@resend.dev>"
EMAIL_REDIRECT_TO=       # where fictional customers' emails actually go (see R2)
```

### Stripe (test mode)

**S-1 Dashboard setup (one time, by the user):** test mode on; enable **Cards** and **ACH Direct Debit** payment methods; add the webhook endpoint `https://<app>/api/stripe/webhook` with the events in S-4; copy its signing secret. Pin the API version in the SDK constructor.

**S-2 Objects we use:** Customer (one per our customer, `metadata.customer_id`) · Checkout Session · PaymentIntent (created by Checkout) · Refund. No Products or Prices: Checkout uses inline `price_data`.

**S-3 Calls (all in `src/integrations/stripe.ts`):**
| Call | When | Key params | Idempotency key |
|---|---|---|---|
| `customers.create` | first checkout for a customer | email, name, `metadata.customer_id` | `cust-<customer_id>` |
| `checkout.sessions.create` | startCheckout (W4) | `mode: payment`, `payment_method_types: ['card','us_bank_account']`, `customer`, one `price_data` line in USD cents, `metadata` + `payment_intent_data.metadata` = `{payment_id, policy_id}`, `success_url` / `cancel_url` back to the portal, `expires_at` = now + 30 minutes | `payment.id` |
| `checkout.sessions.expire` | before a new checkout or revise (W4) | session ID | — (safe to repeat) |
| `refunds.create` | executeRefunds (W6) | `payment_intent`, `amount`, `metadata.refund_id` | `refund.idempotency_key` |
| `paymentIntents.retrieve` / `refunds.list` | broker "Verify against Stripe" button (S-6) | by stored IDs | — |
| `paymentIntents.create` (confirm) | **seed only** (S-7) | `pm_card_visa`, `confirm: true`, customer, metadata | `seed-<payment_id>` |

**S-4 Webhook events subscribed:**
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`
- `payment_intent.payment_failed`
- `refund.created`, `refund.updated`, `refund.failed`

How each is handled is in T4 W5.

**S-5 Test inputs: the demo matrix (goes in the README):**
| Method | Input | Result in the app |
|---|---|---|
| Card | `4242 4242 4242 4242`, any future date, any CVC | Succeeded immediately → bind or balance paid |
| Card | `4000 0000 0000 0002` | Declined → attempt **Failed** ("card declined"); retry in the same session can still succeed (W5) |
| Card | `4000 0000 0000 9995` | Declined, insufficient funds → **Failed** |
| ACH, account `000123456789`, routing `110000000` | | **Processing** briefly, then Succeeded (test mode settles instantly) |
| ACH, account `000000000009` | | **Stays Processing indefinitely**. Best for showing "pending" in the debrief |
| ACH, account `000222222227` | | Processing → **Failed** (insufficient funds), via `async_payment_failed` |
- Manually entered test bank accounts must be verified with microdeposit descriptor code **`SM11AA`** (or amounts 32 and 45). Checkout's "Test Institution" instant-verification option also works.
- Source: Stripe's ACH Direct Debit docs, test account numbers table.

**S-6 Integration evidence and checks:**
- Every Stripe call and webhook writes an `integration_log` row (T2). The webhook path also writes `stripe_events`.
- **"Verify against Stripe"** (broker, per policy) fetches the live PaymentIntents and Refunds for the stored IDs and compares amounts and statuses with our records. This is the live half of the reconciliation panel (§6 H7). Read-only.
- **Replay demo:** `stripe events resend evt_… --webhook-endpoint we_…` (Stripe CLI), or "Resend" on the event in the Dashboard → the integration log shows `DUPLICATE_IGNORED` and the balance is unchanged.

**S-7 Seed payments are real test payments:**
- The seed script creates the Northwind payments ($2,250 bind and $328.90 endorsement, §7 K9) with `paymentIntents.create({payment_method: 'pm_card_visa', confirm: true})`.
- It then runs the **same `paymentSucceeded` / bind code path** with the API response, so the seed exercises production logic.
- Schema amendment: `payments.stripe_checkout_session_id` becomes **nullable**, plus `payments.source enum('CHECKOUT','SEED')`.
- These PaymentIntents send no `checkout.session.*` events, so there's no double processing.

### Resend (email)

**R-1 Sender:** `onboarding@resend.dev` (Resend's shared sender, no domain to verify). Plain HTML templates written as functions in `src/integrations/emails.ts`, without React Email, to save time.

**R-2 Recipients (customers are fictional):**
- `notifications.to_email` stores the **intended** recipient, e.g. `ops@northwind.example`.
- The **actual** send goes to `EMAIL_REDIRECT_TO`:
  - default `delivered+<template>@resend.dev`, Resend's test inbox that simulates successful delivery and shows in the dashboard;
  - or set it to your own address to see real emails during the video.
- The intended recipient is printed at the top of the email body.
- The README states: "sending is live via Resend; recipients are redirected because customer data is fictional."

**R-3 Templates:**
| Template | Trigger | Key content |
|---|---|---|
| INVITE | createCustomer | set-password link (expires in 7 days) |
| PAYMENT_RECEIPT | payment succeeded | amount, method label, policy number; "Your coverage is active" for a bind |
| PAYMENT_FAILED | attempt failed | reason, link to retry |
| COVERAGE_CHANGED | addCoverage | coverage, effective date, formula, amount due |
| CORRECTION | correctEffectiveDate | old → new date, plain-language explanation, net amount (due or refunded) |
| CANCELLED | cancelPolicy | effective date, return premium, refund amount |
| REFUND | refund succeeded or failed | amount, destination (•••4242), or the failure |

**R-4 Evidence:** the `resend_id` is stored on the notification and the integration log; the emails show in the Resend dashboard (screenshots for submission item 5).

### Live vs simulated (copied into the README)
| Part | Status |
|---|---|
| Card and ACH payments, declines, pending ACH, webhooks, refunds | **Live, Stripe test mode** |
| Webhook replay and dedupe | **Live** (Stripe CLI or Dashboard resend) |
| Email notices | **Live, Resend**; recipients redirected to the test inbox (fictional customers) |
| Seed payments | **Live** Stripe test PaymentIntents (`pm_card_visa`), not Checkout |
| Rating, issuance, policy documents | Internal (no external rating engine or document service) |
| Taxes, chargebacks, ACH returns after success, accounting books | Not built (§8); QuickBooks is a stretch goal |
## T6. Auth, roles, screens and routes ✅ (agreed 2026-12-15)

### A1. Authentication
- **Passwords:**
  - `bcryptjs` (pure JS, no native build on Vercel), cost 10.
  - Login form at `/login`.
  - Generic error message ("email or password is incorrect").
- **Session:**
  - A JWT signed with `jose` (HS256, `SESSION_SECRET`).
  - Payload `{userId, role, customerId?}`.
  - Stored in an `HttpOnly; Secure; SameSite=Lax` cookie, valid for 8 hours.
  - No sessions table; logout clears the cookie.
- **Invite** (§1.3 W2):
  - `createCustomer` makes 32 random bytes (base64url), stores the SHA-256 hash and a 7-day expiry, and shows the broker the link `/invite/<token>`.
  - The page sets the password and clears the token (single use).
- **Demo accounts** (seeded; README and a "Demo accounts" box on `/login` with one-click fill):
  | Role | Email | Notes |
  |---|---|---|
  | Broker | `alex@broker.test` | Alex Rivera |
  | Broker | `sam@broker.test` | Sam Chen |
  | Policyholder | `ops@northwind.example` | Northwind Analytics, mid-term paid policy (scenario ready) |
  | Policyholder | `finance@ledgerline.example` | Ledgerline Payments, no policy yet (reviewers create one) |
  - Shared demo password set by `SEED_DEMO_PASSWORD` (env), printed in the README.
- **Out of scope (documented):** rate limiting, password reset, MFA.

### A2. Authorization, enforced twice
1. **`middleware.ts`** (Edge, using `jose` verify): `/broker/*` requires BROKER and `/portal/*` requires POLICYHOLDER, otherwise redirect to `/login`. `/api/stripe/webhook`, `/login` and `/invite/*` are public.
2. **Every server action and data loader** calls `requireBroker()` or `requirePolicyholder()` again. Policyholder queries **always filter by `session.customerId`**; another customer's ID returns 404, not 403. Middleware alone is never trusted.
- CSRF: Next.js server actions check the origin; the webhook is verified by its Stripe signature.

### A3. Routes
**Broker**
| Route | Screen | Actions |
|---|---|---|
| `/broker` | **Policy list** (§1.4 B6): policy #, customer, displayed status, term, premium, **balance**, billing status, last payment; status filter, search | New policy |
| `/broker/customers` · `/new` · `/[id]` | Customer list, create form, detail (fields, audit history, policies, invite link) | Create, edit, copy invite link |
| `/broker/policies/new?customer=` · `/[id]/edit` | **Draft editor**: start date, coverages (BASE locked), no-known-loss checkbox when start is in the past, **live price breakdown** | Save draft, Issue quote |
| `/broker/policies/[id]` | **Policy page**: header (number, customer, displayed status, billing status, balance) + tabs **Coverage · Statement · History · Payments & refunds** + **broker panel** (reconciliation H7, Verify against Stripe, internal IDs) | Add coverage · Correct date (on a coverage line) · Cancel · Revise quote · Copy payment link · Retry refund |
| `/broker/integrations` | **Integration log** (§3 I8): filter by provider or outcome; links to the policy | Resend email |

**Policyholder**
| Route | Screen | Actions |
|---|---|---|
| `/portal` | My policies (redirects straight to the policy if there's only one) | — |
| `/portal/policies/[id]` | **Amount-due banner** ("Pay $2,250.00 to activate coverage" / "$6.72 due" / "Refund of $6.71 on its way") + tabs **Coverage · Statement · History** | Pay |
| `/portal/payments/[paymentId]/return` | "We're confirming your payment…" Re-reads the DB every 2 seconds for up to 30 seconds and shows Succeeded / Processing / Failed. It never trusts the redirect itself (§3 I3) | Back to policy |
| `/portal/account` | Business details (read-only) | — |

**Shared:** `/policies/[id]/declarations` is the printable declarations page (§2 P8), scoped by role.

### A4. Preview, then confirm, for every money action
- Add coverage, Correct date and Cancel open a **dialog**.
- The dialog calls a read-only `preview*` server action that runs the **same domain function** as the real action and shows the result:
  - **Add coverage:** each line's formula and the amount due afterwards.
  - **Correct date:** the reversal line, the new charge line, the net (due or refunded), and the required confirmation with the direction-specific wording (§7 K4).
  - **Cancel:** the per-line earned/return table (§5 X3), the fee kept, the netting, and the refund split across payments.
- **Confirm** sends `request_id` plus `expectedNetCents`. The action recalculates **under the lock**. If the number differs (someone changed the policy meanwhile), it rejects with "The policy changed; review the new amounts." What the broker saw is what gets posted.

### A5. Shared components (`src/components/`)
| Component | Job |
|---|---|
| `Money` | Tabular numbers, right-aligned, `−$6.71` for negatives |
| `AmountLink` + `CalcSheet` | **Every amount on the statement opens the "How was this calculated?" side sheet (§6 H4)**: formula from `calc`, period with time zone, action, actor, booked time, linked payment or refund (Stripe IDs and webhook event for brokers), "reversed by" |
| `StatusBadge`, `BillingBadge` | §1.6 displayed status and billing status |
| `StatementTable` | §6 H3, with policyholder or broker wording |
| `HistoryTimeline` | §6 H6 |
| `CoverageTable` | Current lines plus superseded versions struck through, with "corrected from…" links (§7 K2) |
| `LocalTime` | Client component that formats UTC instants in the **viewer's** time zone (avoids a server/client hydration mismatch) |
| `PolicyDate` | Calendar dates with the policy time zone label: "Mar 8 2027, 12:01 AM PT" |

### A6. Wording rules
- **Policyholder text** uses the fixed `customer_label` plus the broker's name ("Corrected by Sam Chen, your broker").
- **Never shown to policyholders:** internal IDs, Stripe IDs or free-text reasons (§1.5 C6).
- Labels live in one map (`src/domain/labels.ts`), so the statement, the emails and the history use identical wording.
## T7. Testing, deployment, seed, task breakdown 🟡

### Q1. Tests: what's automated and what's manual
| Layer | Tool | Covers | Must pass before |
|---|---|---|---|
| **Domain unit** | Vitest | The T3 test table (every business-spec worked example), half-up rounding, Feb 29, term crossing a leap day, `todayIn` near midnight | any UI for that feature |
| **Property** | Vitest + fast-check | earned + returned = charged; K5 invariant after random corrections; refund allocation never exceeds a payment | P3 |
| **Time zone matrix** | `pnpm test:tz` runs the domain suite under `TZ=UTC`, `America/Los_Angeles`, `Asia/Kolkata` and `Pacific/Kiritimati` | Identical results (T1 T3) | P0 |
| **DB integration** | Vitest against **Postgres 16 in Docker** (`docker compose up db`), migrations applied fresh per run; Stripe and Resend replaced by in-memory fakes behind the `integrations/` interfaces | bind on webhook (one DB transaction); **duplicate event → DUPLICATE_IGNORED, balance unchanged**; correction posts reversal + charge; later correction → refund PENDING → applyRefundStatus → REFUND entry once; cancel netting with an unpaid endorsement; **append-only trigger rejects UPDATE/DELETE**; sign CHECK; **two parallel corrections → one wins, the other gets "policy changed"**; partial index blocks a second in-flight payment | P4 |
| **Manual end-to-end** | Demo checklist (Q5) against the deployed app with the Stripe CLI and Dashboard | Real Stripe and Resend | submission |
| **CI** | GitHub Actions: lint + typecheck + unit + TZ matrix + DB integration (Postgres service container) | — | every push |

No Playwright: the manual checklist plus the integration tests cover the risk for a 48-hour build (documented).

### Q2. Seed (`pnpm db:seed`, idempotent: it skips anything already present)
- Users and customers from T6 A1, plus customer edit history for Northwind.
- **Northwind scenario (§7 K9):**
  - Policy 2026-11-01 → 2027-11-01, BASE + EXTORTION, bound with a **real Stripe test PaymentIntent** of $2,250.
  - Endorsement #1: SOCIAL_ENG effective 2026-11-23, $328.90, paid with a second real PaymentIntent.
  - Everything goes through the production use cases (`issueQuote` → `paymentSucceeded` → `addCoverage` → `paymentSucceeded`).
- **Date validation in the seed:**
  - The use cases take `today` as an input (they're pure), so the seed passes **`asOf = 2026-12-15`**. The K9 numbers stay fixed whenever the seed runs, and the 60-day backdating rule is still enforced against that date.
  - Live actions always use the real today.
  - Logged in DECISIONS.md.
- `pnpm db:reset` (local and rehearsal only) drops, migrates and reseeds. Old Stripe test objects simply remain in the test account.

### Q3. Deployment (Vercel + Neon), done early, in P0, not at the end
1. GitHub repo, **public** (reviewers must be able to open it; no secrets in git; `.env.example` only).
2. Vercel → import repo → add the Neon integration (sets `DATABASE_URL`) → set the env vars from T5 → `TZ=UTC`.
3. Migrations and seed are run from the laptop against the prod DB (`pnpm db:migrate && pnpm db:seed`). Not in the Vercel build, so a failed build never touches the DB.
4. Stripe Dashboard → webhook endpoint `https://<app>.vercel.app/api/stripe/webhook` with the T5 S-4 events → paste `whsec_` into Vercel → redeploy.
5. Smoke test: log in as both roles, run one checkout with 4242, check that the integration log shows the webhook.
- **Production readiness notes (README, not built):** AWS ECS/RDS, secrets manager, rate limiting, structured logging and alerting, backups.

### Q4. Submission artifacts
| Item | Source |
|---|---|
| 1. Deployed app | Vercel URL |
| 2. Credentials, both roles | README "Demo accounts" + the box on the login page |
| 3. Repo with track + decision log | `README.md` (track, how to run, live vs simulated, test matrix, assumptions, out of scope), `DECISIONS.md`, `BUSINESS_SPEC.md`, `TECH_SPEC.md` |
| 4. Video, 5 minutes or less | Follows §7 K10. Recorded with the Stripe CLI and Dashboard visible for the replay |
| 5. Integration evidence | `docs/evidence/` + `EVIDENCE.md`: screenshots of the in-app integration log, Stripe Dashboard (payments, refunds, webhook deliveries including the replay), and Resend dashboard. The integration log page is broker-only, so reviewers can also see it live by logging in as a broker |

### Q5. Pre-submission demo checklist (manual)
1. Ledgerline:
   - Create a customer → invite link works.
   - Draft → issue quote.
   - Pay with `4000…0002` → **Failed**.
   - Retry with `4242` → **Bound**, statement shows 3 charges + payment.
2. ACH `000000000009` on a balance → **Processing** banner.
3. Northwind:
   - Correct SOCIAL_ENG to 2026-11-16 → **$6.72 due**.
   - Pay → paid up.
   - Correct to 2026-11-30 → refund **$13.43**, then Stripe refund succeeded. The current charge is $335.62 after the first correction; the new one is $322.19, so −$13.43.
4. Replay a webhook → **duplicate ignored**, balance unchanged.
5. Cancel Ledgerline (flat, or mid-term) → returns per line, fee kept, refunds split newest first.
6. Every amount opens its calculation panel; reconciliation green; Verify against Stripe green.
7. Emails visible in Resend.

### Q6. Task breakdown and schedule
About 46 hours remain (deadline ≈ 2026-12-16 22:35 IST). Planned work is ~27 hours, including 3 hours of buffer. **Submit by 21:30 IST on Dec 16**, an hour before the deadline.

| Phase | Tasks | Est. | Target (IST) |
|---|---|---|---|
| **P0 Foundation** | Scaffold Next + Tailwind + shadcn, Drizzle schema and SQL migrations (incl. trigger, CHECKs, partial indexes), `src/domain/*` + full unit/TZ tests, auth (login, middleware, demo-box), docker-compose Postgres, **first Vercel deploy + Neon + webhook endpoint**, CI | 4h | Dec 15 09:00–13:00 |
| **P1 Issue and bind** | Customers (create, edit with audit, invite), draft editor with live price, issue and revise quote, `startCheckout`, webhook route and dispatch, `paymentSucceeded` bind, return page, policy page skeleton with Coverage + Payments tabs, broker policy list | 6h | Dec 15 14:00–20:00 |
| **P2 Endorse** | Add-coverage dialog with preview and confirm, AP charge, amount-due banner + Pay for balances | 1.5h | Dec 15 20:00–21:30 |
| **P3 Correct** | Correction dialog (direction wording, attestation), reverse and rebook, line versions, settlement + `executeRefunds` + `applyRefundStatus`, refund webhooks, retry refund | 2.5h | Dec 15 21:30–24:00 |
| **P4 Cancel** | Cancel dialog with returns table, netting, allocation, refunds; DB integration tests | 2h | Dec 16 09:00–11:00 |
| **P5 Trace** | Statement + `CalcSheet` on every amount, history timeline, summary cards, reconciliation panel, Verify against Stripe, integration log page | 4h | Dec 16 11:00–15:00 |
| **P6 Notify and ship** | Outbox + Resend + 7 templates, declarations page, seed with real PaymentIntents, prod migrate and seed, README / EVIDENCE, Q5 checklist, screenshots, video | 4h | Dec 16 15:00–19:00 |
| **Buffer** | Fixes, polish, submit | 3h | Dec 16 19:00–21:30 |

**Cut order if behind schedule** (cut from the top first; none of these hurts the core workflow or the scenario):
1. QuickBooks stretch.
2. Void coverage (stretch).
3. Verify against Stripe button. The stored-record reconciliation stays.
4. Email templates beyond Receipt, Correction and Refund.
5. Declarations page.
6. Revise quote. Broker creates a new draft instead.
7. Customer edit audit trail. Edits stay; history goes.

**Never cut:** domain tests, webhook dedupe, reverse and rebook, calculation drill-down, README live-vs-simulated, deploy.
