// Use cases (TECH_SPEC T4). Pattern: lock policy row → guard → pure domain plan → insert → commit → external calls.
import "server-only";
import { sql, type Tx } from "@/db/client";
import { coverage } from "@/domain/catalog";
import { daysBetween, STATE_TZ, todayIn } from "@/domain/dates";
import { formatUSD, prorate, type Proration } from "@/domain/money";
import { additionalPremium, currentRate, quote } from "@/domain/pricing";
import { allocateRefund, cancellationReturns, planCorrection, refundToIssue } from "@/domain/rules";
import { logIntegration, stripe } from "@/integrations/stripe";
import { queueEmail } from "@/integrations/email";

export class UserError extends Error {}
type Actor = { type: "USER" | "STRIPE" | "SYSTEM"; userId: string | null };

async function lockPolicy(tx: Tx, id: string) {
  const [p] = await tx`SELECT * FROM policies WHERE id = ${id} FOR UPDATE`;
  if (!p) throw new UserError("Policy not found");
  return p;
}
async function nextSeq(tx: Tx, policyId: string): Promise<number> {
  const [r] = await tx`SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM policy_transactions WHERE policy_id = ${policyId}`;
  return Number(r.n);
}
async function balanceOf(tx: Tx, policyId: string): Promise<number> {
  const [r] = await tx`SELECT COALESCE(SUM(amount_cents), 0)::bigint AS b FROM ledger_entries WHERE policy_id = ${policyId}`;
  return Number(r.b);
}
async function paymentProcessing(tx: Tx, policyId: string) {
  const [r] = await tx`SELECT 1 FROM payments WHERE policy_id = ${policyId} AND status = 'PROCESSING'`;
  return !!r;
}
async function alreadyDone(tx: Tx, requestId: string | undefined) {
  if (!requestId) return false;
  const [r] = await tx`SELECT 1 FROM policy_transactions WHERE request_id = ${requestId}`;
  return !!r;
}
export function policyToday(p: Record<string, unknown>, now = new Date()) {
  return todayIn(String(p.timezone), now);
}
async function insertTxn(
  tx: Tx,
  t: { policyId: string; type: string; effective?: string | null; details?: object; reasonCode?: string | null; reasonText?: string | null; label: string; attestation?: string; correctsTxnId?: string | null; actor: Actor; requestId?: string },
) {
  const seq = await nextSeq(tx, t.policyId);
  const [r] = await tx`INSERT INTO policy_transactions (policy_id, seq, type, effective_date, corrects_txn_id, details, reason_code, reason_text, customer_label, attestation, actor_type, actor_user_id, request_id)
    VALUES (${t.policyId}, ${seq}, ${t.type}, ${t.effective ?? null}, ${t.correctsTxnId ?? null}, ${sql.json((t.details ?? {}) as never)}, ${t.reasonCode ?? null}, ${t.reasonText ?? null}, ${t.label}, ${t.attestation ?? "NONE"}, ${t.actor.type}, ${t.actor.userId}, ${t.requestId ?? null})
    RETURNING id, seq`;
  return { id: r.id as string, seq: Number(r.seq) };
}
async function insertEntry(
  tx: Tx,
  e: { policyId: string; type: string; amount: number; txnId?: string | null; lineId?: string | null; paymentId?: string | null; refundId?: string | null; reverses?: string | null; kind: string; description: string; periodStart?: string | null; periodEnd?: string | null; calc?: Proration | null; actor: Actor },
) {
  await tx`INSERT INTO ledger_entries (policy_id, type, amount_cents, txn_id, coverage_line_id, payment_id, refund_id, reverses_entry_id, kind, description, period_start, period_end, calc, actor_type, actor_user_id)
    VALUES (${e.policyId}, ${e.type}, ${e.amount}, ${e.txnId ?? null}, ${e.lineId ?? null}, ${e.paymentId ?? null}, ${e.refundId ?? null}, ${e.reverses ?? null}, ${e.kind}, ${e.description}, ${e.periodStart ?? null}, ${e.periodEnd ?? null}, ${e.calc ? sql.json(e.calc as never) : null}, ${e.actor.type}, ${e.actor.userId})`;
}

// ---------- customers ----------
export async function createCustomer(input: { legalName: string; contactName: string; email: string; phone?: string; street: string; city: string; state: string; zip: string; industry: string }, password: string) {
  const bcrypt = (await import("bcryptjs")).default;
  if (!STATE_TZ[input.state]) throw new UserError("Unknown state");
  return sql.begin(async (tx) => {
    const [c] = await tx`INSERT INTO customers (legal_name, contact_name, email, phone, street, city, state, zip, industry)
      VALUES (${input.legalName}, ${input.contactName}, ${input.email.toLowerCase()}, ${input.phone ?? null}, ${input.street}, ${input.city}, ${input.state}, ${input.zip}, ${input.industry}) RETURNING id`;
    await tx`INSERT INTO users (email, name, role, customer_id, password_hash) VALUES (${input.email.toLowerCase()}, ${input.contactName}, 'POLICYHOLDER', ${c.id}, ${await bcrypt.hash(password, 10)})`;
    return c.id as string;
  });
}

// ---------- issue (quote locked, payment pending) ----------
export async function issueQuote(input: { customerId: string; start: string; addons: string[]; noKnownLoss: boolean; actor: Actor; now?: Date }) {
  return sql.begin(async (tx) => {
    const [c] = await tx`SELECT state FROM customers WHERE id = ${input.customerId}`;
    if (!c) throw new UserError("Customer not found");
    const tz = STATE_TZ[c.state];
    const today = todayIn(tz, input.now ?? new Date());
    const ahead = daysBetween(today, input.start);
    if (ahead < -60 || ahead > 90) throw new UserError("Start date must be within 60 days in the past and 90 days in the future.");
    if (ahead < 0 && !input.noKnownLoss) throw new UserError("A past start date needs the no-known-loss confirmation.");
    const q = quote(input.addons, input.start);
    const [n] = await tx`SELECT nextval('policy_number_seq') AS n`;
    const number = `CYB-${input.start.slice(0, 4)}-${String(n.n).padStart(5, "0")}`;
    const [p] = await tx`INSERT INTO policies (policy_number, customer_id, status, start_date, end_date, term_days, timezone, fee_cents, no_known_loss_at_issue, created_by)
      VALUES (${number}, ${input.customerId}, 'PAYMENT_PENDING', ${q.start}, ${q.end}, ${q.termDays}, ${tz}, ${q.feeCents}, ${input.noKnownLoss}, ${input.actor.userId}) RETURNING id`;
    for (const l of q.lines)
      await tx`INSERT INTO coverage_lines (policy_id, coverage_code, limit_cents, annual_rate_cents, effective_date, end_date, state)
        VALUES (${p.id}, ${l.code}, ${l.limitCents}, ${l.rateCents}, ${q.start}, ${q.end}, 'QUOTED')`;
    await insertTxn(tx, { policyId: p.id, type: "ISSUE", effective: q.start, details: { coverages: q.lines.map((l) => l.code), total_cents: q.totalCents }, label: "Quote issued", attestation: ahead < 0 ? "NO_KNOWN_LOSS" : "NONE", actor: input.actor });
    return p.id as string;
  });
}

export async function quoteTotal(tx: Tx | typeof sql, policyId: string) {
  const [r] = await tx`SELECT p.fee_cents + COALESCE(SUM(l.annual_rate_cents), 0) AS t FROM policies p
    LEFT JOIN coverage_lines l ON l.policy_id = p.id AND l.state = 'QUOTED' WHERE p.id = ${policyId} GROUP BY p.fee_cents`;
  return Number(r.t);
}

// ---------- payments ----------
export async function startCheckout(policyId: string, actor: Actor): Promise<string> {
  const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const [open] = await sql`SELECT id, stripe_checkout_session_id FROM payments WHERE policy_id = ${policyId} AND status = 'CREATED'`;
  if (open?.stripe_checkout_session_id) {
    try {
      await stripe().checkout.sessions.expire(open.stripe_checkout_session_id);
    } catch {
      throw new UserError("A payment is already being completed. Refresh in a moment.");
    }
  }
  const pay = await sql.begin(async (tx) => {
    const p = await lockPolicy(tx, policyId);
    if (await paymentProcessing(tx, policyId)) throw new UserError("A payment is already processing.");
    if (open) await tx`UPDATE payments SET status = 'EXPIRED', updated_at = now() WHERE id = ${open.id} AND status = 'CREATED'`;
    const purpose = p.status === "PAYMENT_PENDING" ? "BIND" : "BALANCE";
    const amount = purpose === "BIND" ? await quoteTotal(tx, policyId) : await balanceOf(tx, policyId);
    if (amount <= 0) throw new UserError("Nothing is due.");
    const [r] = await tx`INSERT INTO payments (policy_id, purpose, amount_cents, created_by_user_id) VALUES (${policyId}, ${purpose}, ${amount}, ${actor.userId}) RETURNING id`;
    const [c] = await tx`SELECT c.* FROM customers c JOIN policies p ON p.customer_id = c.id WHERE p.id = ${policyId}`;
    return { id: r.id as string, amount, purpose, number: p.policy_number as string, customer: c };
  });
  try {
    let customerId = pay.customer.stripe_customer_id as string | null;
    if (!customerId) {
      const sc = await stripe().customers.create({ email: pay.customer.email, name: pay.customer.legal_name, metadata: { customer_id: pay.customer.id } }, { idempotencyKey: `cust-${pay.customer.id}` });
      customerId = sc.id;
      await sql`UPDATE customers SET stripe_customer_id = ${customerId} WHERE id = ${pay.customer.id}`;
    }
    const meta = { payment_id: pay.id, policy_id: policyId };
    const session = await stripe().checkout.sessions.create(
      {
        mode: "payment",
        ...({ allowed_payment_method_types: ["card", "us_bank_account"], adaptive_pricing: { enabled: false } } as object),
        customer: customerId,
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: pay.amount, product_data: { name: pay.purpose === "BIND" ? `Policy ${pay.number} — annual premium + fee` : `Policy ${pay.number} — amount due` } } }],
        metadata: meta,
        payment_intent_data: { metadata: meta },
        success_url: `${base}/portal/payments/${pay.id}`,
        cancel_url: `${base}/portal/policies/${policyId}`,
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      },
      { idempotencyKey: pay.id },
    );
    await sql`UPDATE payments SET stripe_checkout_session_id = ${session.id}, updated_at = now() WHERE id = ${pay.id}`;
    await logIntegration({ direction: "OUT", provider: "STRIPE", operation: "checkout.sessions.create", externalId: session.id, policyId, outcome: "OK", summary: { amount_cents: pay.amount, purpose: pay.purpose } });
    return session.url!;
  } catch (e) {
    await sql`UPDATE payments SET status = 'FAILED', failure_reason = 'Could not start checkout', updated_at = now() WHERE id = ${pay.id}`;
    await logIntegration({ direction: "OUT", provider: "STRIPE", operation: "checkout.sessions.create", policyId, outcome: "ERROR", summary: { error: String(e) } });
    throw e;
  }
}

/** Called inside the webhook transaction (or seed). Idempotent. Binds on the first payment. */
export async function paymentSucceeded(tx: Tx, paymentId: string, info: { paymentIntentId: string | null; method: string | null; label: string | null }) {
  const [pay] = await tx`SELECT * FROM payments WHERE id = ${paymentId}`;
  if (!pay) throw new Error(`Unknown payment ${paymentId}`);
  const p = await lockPolicy(tx, pay.policy_id);
  if (pay.status === "SUCCEEDED") return;
  await tx`UPDATE payments SET status = 'SUCCEEDED', stripe_payment_intent_id = COALESCE(${info.paymentIntentId}, stripe_payment_intent_id), method = ${info.method}, method_label = ${info.label}, failure_reason = NULL, updated_at = now() WHERE id = ${paymentId}`;
  const actor: Actor = { type: "STRIPE", userId: null };
  if (pay.purpose === "BIND" && p.status === "PAYMENT_PENDING") {
    const t = await insertTxn(tx, { policyId: p.id, type: "BIND", effective: p.start_date, label: "Coverage bound (first payment received)", actor, details: { payment_id: paymentId } });
    await tx`UPDATE policies SET status = 'BOUND', bound_at = now() WHERE id = ${p.id}`;
    const lines = await tx`UPDATE coverage_lines SET state = 'ACTIVE', created_by_txn_id = ${t.id} WHERE policy_id = ${p.id} AND state = 'QUOTED' RETURNING *`;
    for (const l of lines) {
      const calc = prorate(Number(l.annual_rate_cents), p.term_days, p.term_days);
      await insertEntry(tx, { policyId: p.id, type: "CHARGE", amount: calc.rounded, txnId: t.id, lineId: l.id, kind: "PREMIUM", description: `Premium — ${coverage(l.coverage_code).name}`, periodStart: l.effective_date, periodEnd: l.end_date, calc, actor });
    }
    await insertEntry(tx, { policyId: p.id, type: "CHARGE", amount: Number(p.fee_cents), txnId: t.id, kind: "FEE", description: "Policy fee (fully earned)", actor });
  }
  await insertEntry(tx, { policyId: p.id, type: "PAYMENT", amount: -Number(pay.amount_cents), paymentId, kind: "PAYMENT", description: `Payment received${info.label ? ` — ${info.label}` : ""}`, actor });
  await settle(tx, p.id, null, actor); // overpayment safety net
  const [c] = await tx`SELECT email FROM customers WHERE id = ${p.customer_id}`;
  await queueEmail(tx, { policyId: p.id, template: "PAYMENT_RECEIPT", to: c.email, payload: { amount: formatUSD(Number(pay.amount_cents)), policy: p.policy_number, bound: pay.purpose === "BIND" } });
}

export async function paymentStatus(tx: Tx, paymentId: string, status: "PROCESSING" | "FAILED" | "EXPIRED", reason?: string | null) {
  const allowed = status === "EXPIRED" ? ["CREATED", "FAILED"] : status === "PROCESSING" ? ["CREATED", "FAILED"] : ["CREATED", "PROCESSING"];
  const r = await tx`UPDATE payments SET status = ${status}, failure_reason = ${reason ?? null}, updated_at = now() WHERE id = ${paymentId} AND status = ANY(${allowed}) RETURNING policy_id`;
  if (status === "FAILED" && r[0]) {
    const [c] = await tx`SELECT c.email, p.policy_number FROM customers c JOIN policies p ON p.customer_id = c.id WHERE p.id = ${r[0].policy_id}`;
    await queueEmail(tx, { policyId: r[0].policy_id, template: "PAYMENT_FAILED", to: c.email, payload: { reason: reason ?? "Payment failed", policy: c.policy_number } });
  }
}

// ---------- refunds (one rule, TECH_SPEC F4) ----------
async function settle(tx: Tx, policyId: string, txnId: string | null, actor: Actor) {
  const bal = await balanceOf(tx, policyId);
  const [pend] = await tx`SELECT COALESCE(SUM(amount_cents), 0)::bigint AS s FROM refunds WHERE policy_id = ${policyId} AND status = 'PENDING'`;
  const amount = refundToIssue(bal, Number(pend.s));
  if (amount <= 0) return;
  const pays = await tx`SELECT p.id, p.amount_cents, extract(epoch from p.created_at) AS t,
      COALESCE((SELECT SUM(r.amount_cents) FROM refunds r WHERE r.payment_id = p.id AND r.status <> 'FAILED'), 0)::bigint AS used
    FROM payments p WHERE p.policy_id = ${policyId} AND p.status = 'SUCCEEDED'`;
  const alloc = allocateRefund(amount, pays.map((x) => ({ id: x.id, amountCents: Number(x.amount_cents), refundedOrPendingCents: Number(x.used), createdAt: Number(x.t) })));
  let tid = txnId;
  if (!tid) tid = (await insertTxn(tx, { policyId, type: "CORRECTION", label: "Overpayment refunded", actor, details: { overpayment_cents: amount } })).id;
  for (const a of alloc)
    await tx`INSERT INTO refunds (policy_id, payment_id, txn_id, amount_cents, idempotency_key) VALUES (${policyId}, ${a.paymentId}, ${tid}, ${a.cents}, ${crypto.randomUUID()})`;
}

/**
 * Sends pending refunds to Stripe. Runs after the broker's action and after every webhook, so several
 * runs can overlap. Each run claims a refund row (FOR UPDATE SKIP LOCKED) and holds it until Stripe's
 * refund id is saved: overlapping runs skip the row instead of calling Stripe again. The idempotency
 * key remains the backstop if a commit is lost after Stripe accepted the refund.
 */
export async function executeRefunds(policyId: string) {
  const pending = await sql`SELECT id FROM refunds WHERE policy_id = ${policyId} AND status = 'PENDING' AND stripe_refund_id IS NULL ORDER BY created_at`;
  for (const { id } of pending) {
    let sent: { id: string; status: string | null; failure_reason?: string | null; amount: number } | null = null;
    try {
      sent = await sql.begin(async (tx) => {
        const [r] = await tx`SELECT r.*, p.stripe_payment_intent_id FROM refunds r JOIN payments p ON p.id = r.payment_id
          WHERE r.id = ${id} AND r.status = 'PENDING' AND r.stripe_refund_id IS NULL FOR UPDATE OF r SKIP LOCKED`;
        if (!r) return null; // another run holds it or already sent it
        const re = await stripe().refunds.create(
          { payment_intent: r.stripe_payment_intent_id, amount: Number(r.amount_cents), metadata: { refund_id: r.id, policy_id: policyId } },
          { idempotencyKey: r.idempotency_key },
        );
        await tx`UPDATE refunds SET stripe_refund_id = ${re.id}, updated_at = now() WHERE id = ${r.id}`;
        return { id: re.id, status: re.status, failure_reason: re.failure_reason, amount: Number(r.amount_cents) };
      });
    } catch (e) {
      await logIntegration({ direction: "OUT", provider: "STRIPE", operation: "refunds.create", policyId, outcome: "ERROR", summary: { refund_id: id, error: String(e) } });
      continue;
    }
    if (!sent) continue;
    const re = sent;
    await logIntegration({ direction: "OUT", provider: "STRIPE", operation: "refunds.create", externalId: re.id, policyId, outcome: "OK", summary: { amount_cents: re.amount, status: re.status } });
    await sql.begin((tx) => applyRefundStatus(tx, re.id, re.status ?? "pending", re.failure_reason ?? null));
  }
}

/** Shared by the API response and refund.* webhooks; the REFUND entry is unique per refund. */
export async function applyRefundStatus(tx: Tx, stripeRefundId: string, status: string, reason: string | null) {
  const [r] = await tx`SELECT r.*, p.method_label FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.stripe_refund_id = ${stripeRefundId}`;
  if (!r || r.status !== "PENDING") return;
  await lockPolicy(tx, r.policy_id);
  if (status === "succeeded") {
    await tx`UPDATE refunds SET status = 'SUCCEEDED', updated_at = now() WHERE id = ${r.id}`;
    await insertEntry(tx, { policyId: r.policy_id, type: "REFUND", amount: Number(r.amount_cents), refundId: r.id, txnId: r.txn_id, kind: "REFUND", description: `Refund to ${r.method_label ?? "original payment method"}`, actor: { type: "STRIPE", userId: null } });
    const [c] = await tx`SELECT c.email FROM customers c JOIN policies p ON p.customer_id = c.id WHERE p.id = ${r.policy_id}`;
    await queueEmail(tx, { policyId: r.policy_id, template: "REFUND", to: c.email, payload: { amount: formatUSD(Number(r.amount_cents)), to: r.method_label ?? "your original payment method" } });
  } else if (status === "failed" || status === "canceled") {
    await tx`UPDATE refunds SET status = 'FAILED', failure_reason = ${reason}, updated_at = now() WHERE id = ${r.id}`;
  }
}

export async function retryRefunds(policyId: string) {
  await sql`UPDATE refunds SET status = 'PENDING', stripe_refund_id = NULL, idempotency_key = gen_random_uuid()::text, failure_reason = NULL, updated_at = now() WHERE policy_id = ${policyId} AND status = 'FAILED'`;
  await executeRefunds(policyId);
}

// ---------- endorsement ----------
export async function addCoverage(input: { policyId: string; codes: string[]; effective: string; noKnownLoss: boolean; actor: Actor; requestId: string; now?: Date }) {
  await sql.begin(async (tx) => {
    if (await alreadyDone(tx, input.requestId)) return;
    const p = await lockPolicy(tx, input.policyId);
    if (p.status !== "BOUND") throw new UserError("Coverage can only be added to a bound, uncancelled policy.");
    if (!input.codes.length) throw new UserError("Choose at least one coverage.");
    if (daysBetween(p.start_date, input.effective) < 0 || daysBetween(input.effective, p.end_date) <= 0) throw new UserError("Effective date must be within the policy term.");
    const today = policyToday(p, input.now);
    const backdated = daysBetween(input.effective, today) > 0;
    if (backdated && !input.noKnownLoss) throw new UserError("A past effective date needs the no-known-loss confirmation.");
    const live = await tx`SELECT coverage_code FROM coverage_lines WHERE policy_id = ${p.id} AND state = 'ACTIVE'`;
    const t = await insertTxn(tx, { policyId: p.id, type: "ENDORSEMENT", effective: input.effective, details: { added: input.codes }, label: "Coverage added", attestation: backdated ? "NO_KNOWN_LOSS" : "NONE", actor: input.actor, requestId: input.requestId });
    for (const code of input.codes) {
      const def = coverage(code);
      if (def.kind !== "ADDON" || live.some((l) => l.coverage_code === code)) throw new UserError(`${def.name} is already on the policy.`);
      const calc = additionalPremium(currentRate(code), input.effective, p.end_date, p.term_days);
      const [l] = await tx`INSERT INTO coverage_lines (policy_id, coverage_code, limit_cents, annual_rate_cents, effective_date, end_date, state, created_by_txn_id)
        VALUES (${p.id}, ${code}, ${def.limitCents}, ${def.annualRateCents}, ${input.effective}, ${p.end_date}, 'ACTIVE', ${t.id}) RETURNING id`;
      await insertEntry(tx, { policyId: p.id, type: "CHARGE", amount: calc.rounded, txnId: t.id, lineId: l.id, kind: "ADDITIONAL_PREMIUM", description: `Coverage added — ${def.name}`, periodStart: input.effective, periodEnd: p.end_date, calc, actor: input.actor });
    }
    const [c] = await tx`SELECT email FROM customers WHERE id = ${p.customer_id}`;
    await queueEmail(tx, { policyId: p.id, template: "COVERAGE_CHANGED", to: c.email, payload: { policy: p.policy_number, due: formatUSD(await balanceOf(tx, p.id)) } });
  });
}

// ---------- correction (reverse and rebook, BUSINESS_SPEC 7) ----------
export async function previewCorrection(policyId: string, lineId: string, newDate: string) {
  const [p] = await sql`SELECT * FROM policies WHERE id = ${policyId}`;
  const [l] = await sql`SELECT * FROM coverage_lines WHERE id = ${lineId} AND policy_id = ${policyId} AND state = 'ACTIVE'`;
  if (!l) throw new UserError("Coverage line not found or not active.");
  const [ch] = await sql`SELECT amount_cents FROM ledger_entries WHERE coverage_line_id = ${lineId} AND type = 'CHARGE'`;
  return { line: l, plan: planCorrection({ rateCents: Number(l.annual_rate_cents), effective: l.effective_date }, Number(ch.amount_cents), newDate, { start: p.start_date, end: p.end_date, termDays: p.term_days }) };
}

export async function correctEffectiveDate(input: { policyId: string; lineId: string; newDate: string; confirmed: boolean; reason: string; expectedDelta: number; actor: Actor; requestId: string }) {
  await sql.begin(async (tx) => {
    if (await alreadyDone(tx, input.requestId)) return;
    const p = await lockPolicy(tx, input.policyId);
    if (p.status !== "BOUND") throw new UserError("Only bound, uncancelled policies can be corrected.");
    if (await paymentProcessing(tx, p.id)) throw new UserError("Wait for the processing payment to finish.");
    if (!input.reason.trim()) throw new UserError("A reason is required.");
    const [l] = await tx`SELECT * FROM coverage_lines WHERE id = ${input.lineId} AND policy_id = ${p.id} AND state = 'ACTIVE'`;
    if (!l) throw new UserError("Coverage line not found or not active.");
    if (coverage(l.coverage_code).kind !== "ADDON") throw new UserError("Only an add-on's effective date can be corrected.");
    const [charge] = await tx`SELECT * FROM ledger_entries WHERE coverage_line_id = ${l.id} AND type = 'CHARGE'`;
    const plan = planCorrection({ rateCents: Number(l.annual_rate_cents), effective: l.effective_date }, Number(charge.amount_cents), input.newDate, { start: p.start_date, end: p.end_date, termDays: p.term_days });
    if (plan.deltaCents !== input.expectedDelta) throw new UserError("The policy changed; review the new amounts.");
    if (!input.confirmed) throw new UserError(plan.direction === "EARLIER" ? "Confirm there are no known losses." : "Confirm the insured agrees and there are no claims in the removed period.");
    const [orig] = await tx`SELECT id, seq FROM policy_transactions WHERE id = ${l.created_by_txn_id}`;
    const name = coverage(l.coverage_code).name;
    const t = await insertTxn(tx, {
      policyId: p.id, type: "CORRECTION", effective: input.newDate, correctsTxnId: orig?.id, reasonCode: plan.direction, reasonText: input.reason,
      details: { coverage_code: l.coverage_code, old_date: l.effective_date, new_date: input.newDate, delta_cents: plan.deltaCents, corrects_seq: orig?.seq },
      label: "Effective date corrected", attestation: plan.requiredAttestation, actor: input.actor, requestId: input.requestId,
    });
    await tx`UPDATE coverage_lines SET state = 'CORRECTED' WHERE id = ${l.id}`;
    const [nl] = await tx`INSERT INTO coverage_lines (policy_id, coverage_code, limit_cents, annual_rate_cents, effective_date, end_date, state, replaces_line_id, created_by_txn_id)
      VALUES (${p.id}, ${l.coverage_code}, ${l.limit_cents}, ${l.annual_rate_cents}, ${input.newDate}, ${p.end_date}, 'ACTIVE', ${l.id}, ${t.id}) RETURNING id`;
    await insertEntry(tx, { policyId: p.id, type: "REVERSAL", amount: plan.reversalCents, txnId: t.id, lineId: l.id, reverses: charge.id, kind: "REVERSAL", description: `Reversal — ${name} from ${l.effective_date}`, periodStart: l.effective_date, periodEnd: p.end_date, calc: charge.calc, actor: input.actor });
    await insertEntry(tx, { policyId: p.id, type: "CHARGE", amount: plan.newCharge.rounded, txnId: t.id, lineId: nl.id, kind: "ADDITIONAL_PREMIUM", description: `Corrected charge — ${name} from ${input.newDate}`, periodStart: input.newDate, periodEnd: p.end_date, calc: plan.newCharge, actor: input.actor });
    await settle(tx, p.id, t.id, input.actor);
    const [c] = await tx`SELECT email FROM customers WHERE id = ${p.customer_id}`;
    await queueEmail(tx, { policyId: p.id, template: "CORRECTION", to: c.email, payload: { coverage: name, from: l.effective_date, to: input.newDate, delta: formatUSD(plan.deltaCents), policy: p.policy_number } });
  });
  await executeRefunds(input.policyId);
}

// ---------- cancellation (BUSINESS_SPEC 5) ----------
async function activeLinesWithCharges(tx: Tx | typeof sql, policyId: string) {
  const rows = await tx`SELECT l.id, l.coverage_code, l.annual_rate_cents, l.effective_date, e.amount_cents
    FROM coverage_lines l JOIN ledger_entries e ON e.coverage_line_id = l.id AND e.type = 'CHARGE'
    WHERE l.policy_id = ${policyId} AND l.state = 'ACTIVE' ORDER BY l.created_at`;
  return rows.map((r) => ({ id: r.id as string, code: r.coverage_code as string, rateCents: Number(r.annual_rate_cents), effective: r.effective_date as string, chargedCents: Number(r.amount_cents) }));
}

export async function previewCancellation(policyId: string, cancelDate: string) {
  const [p] = await sql`SELECT * FROM policies WHERE id = ${policyId}`;
  const returns = cancellationReturns(await activeLinesWithCharges(sql, policyId), cancelDate, p.term_days);
  const totalReturn = returns.reduce((s, r) => s + r.returned, 0);
  const [b] = await sql`SELECT COALESCE(SUM(amount_cents), 0)::bigint AS b FROM ledger_entries WHERE policy_id = ${policyId}`;
  return { returns, totalReturn, refund: refundToIssue(Number(b.b) - totalReturn, 0), feeCents: Number(p.fee_cents) };
}

export async function cancelPolicy(input: { policyId: string; cancelDate: string; reason: string; expectedReturn: number; actor: Actor; requestId: string; now?: Date }) {
  await sql.begin(async (tx) => {
    if (await alreadyDone(tx, input.requestId)) return;
    const p = await lockPolicy(tx, input.policyId);
    if (p.status !== "BOUND") throw new UserError("Only a bound, uncancelled policy can be cancelled.");
    if (await paymentProcessing(tx, p.id)) throw new UserError("Wait for the processing payment to finish.");
    if (daysBetween(p.start_date, input.cancelDate) < 0 || daysBetween(input.cancelDate, p.end_date) < 0) throw new UserError("Cancellation date must be within the policy term.");
    if (daysBetween(input.cancelDate, policyToday(p, input.now)) > 60) throw new UserError("Cancellation can be backdated at most 60 days.");
    const returns = cancellationReturns(await activeLinesWithCharges(tx, p.id), input.cancelDate, p.term_days);
    const total = returns.reduce((s, r) => s + r.returned, 0);
    if (total !== input.expectedReturn) throw new UserError("The policy changed; review the new amounts.");
    const t = await insertTxn(tx, { policyId: p.id, type: "CANCELLATION", effective: input.cancelDate, reasonCode: input.reason, details: { total_return_cents: total }, label: "Policy cancelled", actor: input.actor, requestId: input.requestId });
    await tx`UPDATE policies SET status = 'CANCELLED', cancel_effective_date = ${input.cancelDate}, cancel_reason = ${input.reason}, cancelled_at = now() WHERE id = ${p.id}`;
    for (const r of returns) {
      if (r.returned <= 0) continue;
      await insertEntry(tx, { policyId: p.id, type: "RETURN_PREMIUM", amount: -r.returned, txnId: t.id, lineId: r.lineId, kind: "RETURN_PREMIUM", description: `Return premium — ${coverage(r.code).name} (${r.earned.days} days earned)`, periodStart: input.cancelDate, periodEnd: p.end_date, calc: r.earned, actor: input.actor });
    }
    await settle(tx, p.id, t.id, input.actor);
    const [c] = await tx`SELECT email FROM customers WHERE id = ${p.customer_id}`;
    await queueEmail(tx, { policyId: p.id, template: "CANCELLED", to: c.email, payload: { policy: p.policy_number, date: input.cancelDate, returned: formatUSD(total) } });
  });
  await executeRefunds(input.policyId);
}
