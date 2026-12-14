// Read models for screens. Everything displayed is calculated here from stored rows.
/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { sql } from "@/db/client";
import { coverage } from "@/domain/catalog";
import { todayIn } from "@/domain/dates";
import { billingStatus, displayStatus } from "@/domain/status";
import { quoteTotal } from "./core";

export async function policyView(id: string) {
  const [p] = await sql`SELECT p.*, c.legal_name, c.contact_name, c.email AS customer_email, c.state FROM policies p JOIN customers c ON c.id = p.customer_id WHERE p.id = ${id}`;
  if (!p) return null;
  const [lines, entries, txns, payments, refunds] = await Promise.all([
    sql`SELECT * FROM coverage_lines WHERE policy_id = ${id} ORDER BY created_at`,
    sql`SELECT e.*, t.seq AS txn_seq, t.type AS txn_type, t.customer_label, t.reason_text, u.name AS actor_name,
          pay.stripe_payment_intent_id, pay.method_label, r.stripe_refund_id, rp.method_label AS refund_method,
          (SELECT x.id FROM ledger_entries x WHERE x.reverses_entry_id = e.id) AS reversed_by
        FROM ledger_entries e LEFT JOIN policy_transactions t ON t.id = e.txn_id LEFT JOIN users u ON u.id = e.actor_user_id
        LEFT JOIN payments pay ON pay.id = e.payment_id LEFT JOIN refunds r ON r.id = e.refund_id LEFT JOIN payments rp ON rp.id = r.payment_id
        WHERE e.policy_id = ${id} ORDER BY e.ord`,
    sql`SELECT t.*, u.name AS actor_name FROM policy_transactions t LEFT JOIN users u ON u.id = t.actor_user_id WHERE t.policy_id = ${id} ORDER BY t.seq`,
    sql`SELECT * FROM payments WHERE policy_id = ${id} ORDER BY created_at`,
    sql`SELECT r.*, p.method_label FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.policy_id = ${id} ORDER BY r.created_at`,
  ]);
  const balance = entries.reduce((s, e) => s + Number(e.amount_cents), 0);
  const today = todayIn(p.timezone, new Date());
  const status = displayStatus({ status: p.status, startDate: p.start_date, endDate: p.end_date, cancelEffectiveDate: p.cancel_effective_date }, today);
  const last = payments.at(-1);
  const pendingRefund = refunds.filter((r) => r.status === "PENDING").reduce((s, r) => s + Number(r.amount_cents), 0);
  const billing = billingStatus(balance, { processing: payments.some((x) => x.status === "PROCESSING"), lastFailed: last?.status === "FAILED", pendingRefundCents: pendingRefund });
  const due = p.status === "PAYMENT_PENDING" ? await quoteTotal(sql, id) : Math.max(0, balance);

  // Reconciliation (BUSINESS_SPEC 6 H7)
  const sum = (t: string) => entries.filter((e) => e.type === t).reduce((s, e) => s + Number(e.amount_cents), 0);
  const paidStripe = payments.filter((x) => x.status === "SUCCEEDED").reduce((s, x) => s + Number(x.amount_cents), 0);
  const refundedStripe = refunds.filter((r) => r.status === "SUCCEEDED").reduce((s, r) => s + Number(r.amount_cents), 0);
  const netByCoverage = new Map<string, number>();
  for (const e of entries) if (e.coverage_line_id) {
    const l = lines.find((x) => x.id === e.coverage_line_id)!;
    netByCoverage.set(l.coverage_code, (netByCoverage.get(l.coverage_code) ?? 0) + Number(e.amount_cents));
  }
  return {
    p, lines: (lines as any[]).map((l) => ({ ...l, def: coverage(l.coverage_code) }) as any), entries, txns, payments, refunds, balance, status, billing, due, today,
    totals: { charged: sum("CHARGE"), credits: sum("REVERSAL") + sum("RETURN_PREMIUM"), payments: sum("PAYMENT"), refunds: sum("REFUND") },
    recon: { ledgerOk: true, paymentsOk: -sum("PAYMENT") === paidStripe, refundsOk: sum("REFUND") === refundedStripe, paidStripe, refundedStripe },
    netByCoverage: [...netByCoverage.entries()],
  };
}
export type PolicyView = NonNullable<Awaited<ReturnType<typeof policyView>>>;

export async function policyList(customerId?: string) {
  return sql`SELECT p.id, p.policy_number, p.status, p.start_date, p.end_date, p.timezone, p.cancel_effective_date, c.legal_name,
      COALESCE((SELECT SUM(amount_cents) FROM ledger_entries e WHERE e.policy_id = p.id), 0)::bigint AS balance,
      (SELECT status FROM payments x WHERE x.policy_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_payment
    FROM policies p JOIN customers c ON c.id = p.customer_id
    WHERE ${customerId ? sql`p.customer_id = ${customerId}` : sql`TRUE`} ORDER BY p.created_at DESC`;
}
