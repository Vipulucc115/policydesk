import Link from "next/link";
import { CATALOG, coverage } from "@/domain/catalog";
import { formatCalDate } from "@/domain/dates";
import { describeProration, formatUSD, type Proration } from "@/domain/money";
import type { PolicyView } from "@/server/view";
import { Badge, Instant, Money, Pill, PolicyDate, card, statusTone } from "./ui";

const cap = (x: string) => x.charAt(0) + x.slice(1).toLowerCase();

type Role = "broker" | "policyholder";
const TABS = ["coverage", "statement", "history", "payments"] as const;

export function PolicyHeader({ v, role, actions }: { v: PolicyView; role: Role; actions?: React.ReactNode }) {
  const { p } = v;
  const pending = p.status === "PAYMENT_PENDING";
  const amount = pending ? v.due : v.balance;
  return (
    <div className={`${card} mb-4 p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-sm text-muted">{p.legal_name} · Cyber liability</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-4xl font-semibold tracking-tight"><Money cents={amount} /></span>
            <span className="text-sm text-muted">{pending ? "due to activate" : amount > 0 ? "due" : amount < 0 ? "credit owed to the customer" : "balance · paid up"}</span>
          </div>
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(v.status.label)}>{v.status.label}</Badge>
        {v.status.cancelsOn ? <Badge tone="red">Cancels {formatCalDate(v.status.cancelsOn)}</Badge> : null}
        <Badge tone={v.billing.tone}>{v.billing.label}</Badge>
        <Pill>{p.policy_number}</Pill>
        <Pill><PolicyDate d={p.start_date} tz={p.timezone} />&nbsp;→&nbsp;<PolicyDate d={p.end_date} /></Pill>
        <Pill>{p.term_days}-day term</Pill>
        {role === "broker" ? <span className="text-xs text-faint">Today in the policy’s time zone: {formatCalDate(v.today)}</span> : null}
      </div>
    </div>
  );
}

export function Tabs({ base, tab }: { base: string; tab: string }) {
  return (
    <div className="mb-4 inline-flex gap-1 rounded-full bg-white p-1">
      {TABS.map((t) => (
        <Link key={t} href={`${base}?tab=${t}`} className={`rounded-full px-4 py-1.5 text-sm transition-colors ${tab === t ? "bg-ink font-medium text-white" : "text-muted hover:text-ink"}`}>
          {t === "payments" ? "Payments and refunds" : t.charAt(0).toUpperCase() + t.slice(1)}
        </Link>
      ))}
    </div>
  );
}

const compactUSD = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);

export function CoverageTab({ v, role, base }: { v: PolicyView; role: Role; base: string }) {
  return (
    <div className={card}>
      <div className="divide-y divide-line">
        {v.lines.map((l) => {
          const old = l.state === "CORRECTED" || l.state === "VOIDED";
          const replaced = v.lines.find((x) => x.replaces_line_id === l.id);
          const prev = v.lines.find((x) => x.id === l.replaces_line_id);
          const canCorrect = role === "broker" && l.state === "ACTIVE" && l.def.kind === "ADDON" && v.p.status === "BOUND";
          return (
            <div key={l.id} className={`flex flex-wrap items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0 ${old ? "opacity-50" : ""}`}>
              <div className="min-w-[220px] flex-1">
                <div className={`flex items-center gap-2 font-medium ${old ? "line-through" : ""}`}>
                  {l.def.name}
                  {l.def.kind === "BASE" ? <span className="rounded-full bg-soft px-2 py-0.5 text-[11px] font-normal text-muted">Base</span> : null}
                </div>
                <div className="mt-0.5 text-xs text-muted">{l.def.blurb}</div>
              </div>
              <div className="w-24 text-sm">
                <div className="text-xs text-muted">Limit</div>
                <div className="font-medium tabular-nums">{compactUSD(Number(l.limit_cents))}</div>
              </div>
              <div className="w-24 text-sm">
                <div className="text-xs text-muted">Per year</div>
                <div className="font-medium"><Money cents={Number(l.annual_rate_cents)} /></div>
              </div>
              <div className="w-40 text-sm">
                <div className="text-xs text-muted">Effective</div>
                <div className="font-medium"><PolicyDate d={l.effective_date} /></div>
                {prev ? <div className="text-xs text-brand-ink">Corrected from {formatCalDate(prev.effective_date)}</div> : null}
              </div>
              <div className="flex w-44 items-center justify-end gap-2">
                {l.state === "CORRECTED" ? <span className="text-xs text-muted">Replaced → {replaced ? formatCalDate(replaced.effective_date) : ""}</span>
                  : v.p.status === "CANCELLED" ? <Badge tone="red">Ended</Badge>
                  : <Badge tone={l.state === "ACTIVE" ? "green" : "amber"}>{l.state === "QUOTED" ? "Quoted" : "Active"}</Badge>}
                {canCorrect ? <Link className="whitespace-nowrap rounded-full border border-line px-3 py-1 text-xs font-medium hover:border-brand hover:text-brand" href={`${base}?panel=correct&line=${l.id}`}>Correct date</Link> : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 rounded-xl bg-soft px-4 py-3 text-xs text-muted">Policy fee <span className="font-medium text-ink"><Money cents={Number(v.p.fee_cents)} /></span>, fully earned at bind and never refunded. Coverage starts at 12:01 AM in the policy’s time zone.</div>
    </div>
  );
}

function Calc({ calc }: { calc: Proration }) {
  return <code className="text-xs">{describeProration(calc)}</code>;
}

export function StatementTab({ v, role }: { v: PolicyView; role: Role }) {
  let running = 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Charged", v.totals.charged],
          ["Credits (reversals and returns)", v.totals.credits],
          ["Payments received", v.totals.payments],
          ["Refunds sent", v.totals.refunds],
          ["Balance", v.balance],
        ].map(([k, n]) => (
          <div key={k as string} className="rounded-2xl bg-white px-4 py-3"><div className="text-xs text-muted">{k}</div><div className="mt-1 text-lg font-semibold tracking-tight"><Money cents={n as number} /></div></div>
        ))}
      </div>
      <div className={card}>
        <div className="mb-3 text-xs text-muted">Click any row to see how the amount was calculated and the record behind it.</div>
        <div className="text-sm">
          <div className="grid grid-cols-[96px_minmax(0,2.2fr)_minmax(0,1.3fr)_100px_120px_100px] gap-x-4 border-b border-line pb-2 text-xs font-medium text-muted">
            <span>Booked</span><span>Description</span><span>Coverage period</span><span className="text-right">Charges</span><span className="text-right">Payments and credits</span><span className="text-right">Balance</span>
          </div>
          {v.entries.map((e) => {
            const amt = Number(e.amount_cents);
            running += amt;
            const credit = amt < 0;
            return (
              <div key={e.id} className="border-b border-line last:border-0">
                    <details className="group">
                      <summary className="grid grid-cols-[96px_minmax(0,2.2fr)_minmax(0,1.3fr)_100px_120px_100px] gap-x-4 -mx-2 cursor-pointer items-center rounded-xl px-2 py-3 hover:bg-soft">
                        <span className="text-xs leading-tight text-muted">{new Date(e.booked_at).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}<br /><span className="text-faint">{new Date(e.booked_at).toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" })} UTC</span></span>
                        <span>
                          {e.type === "REVERSAL" ? <span className="line-through decoration-faint">{e.description}</span> : e.description}
                          {e.reversed_by ? <> <Badge tone="zinc">Reversed</Badge></> : null}
                          <div className="text-xs text-muted">{e.customer_label ?? (e.type === "PAYMENT" ? "Payment" : "Refund")}{e.txn_seq ? ` · #${e.txn_seq}` : ""}{e.actor_name ? ` · by ${e.actor_name}${role === "policyholder" ? ", your broker" : ""}` : e.actor_type === "STRIPE" ? " · via Stripe" : ""}</div>
                        </span>
                        <span className="text-xs text-muted">{e.period_start ? `${formatCalDate(e.period_start)} → ${formatCalDate(e.period_end)}` : ""}</span>
                        <span className="text-right">{!credit ? <Money cents={amt} /> : ""}</span>
                        <span className="text-right">{credit ? <Money cents={amt} /> : ""}</span>
                        <span className="text-right font-medium"><Money cents={running} /></span>
                      </summary>
                      <div className="mb-3 space-y-1 rounded-xl bg-brand-soft/50 p-4 text-xs">
                        <div className="font-medium">How was this calculated?</div>
                        {e.calc ? <div>Formula: <Calc calc={e.calc as Proration} /></div> : null}
                        {e.kind === "FEE" ? <div>Flat policy fee, fully earned at bind (BUSINESS_SPEC §2 P2).</div> : null}
                        {e.type === "REVERSAL" ? <div>Exactly reverses the earlier charge of {formatUSD(-amt)}; the original stays on the statement.</div> : null}
                        {e.type === "RETURN_PREMIUM" && e.calc ? <div>Earned = formula above; returned = charged − earned.</div> : null}
                        {e.period_start ? <div>Coverage period: {formatCalDate(e.period_start)} → {formatCalDate(e.period_end)} (12:01 AM, policy time zone)</div> : null}
                        <div>Booked <Instant at={e.booked_at} />{e.actor_name ? ` by ${e.actor_name}` : e.actor_type === "STRIPE" ? " from a Stripe webhook" : ""}</div>
                        {e.method_label ? <div>Paid with {e.method_label}</div> : null}
                        {e.refund_method ? <div>Refunded to {e.refund_method}</div> : null}
                        {role === "broker" ? (
                          <div className="text-muted">
                            Entry {e.id}
                            {e.stripe_payment_intent_id ? ` · Stripe PaymentIntent ${e.stripe_payment_intent_id}` : ""}
                            {e.stripe_refund_id ? ` · Stripe refund ${e.stripe_refund_id}` : ""}
                            {e.reason_text ? ` · Reason: ${e.reason_text}` : ""}
                          </div>
                        ) : null}
                      </div>
                    </details>
              </div>
            );
          })}
        </div>
        {!v.entries.length ? <div className="py-6 text-center text-sm text-muted">No money has moved yet. Charges are posted when the first payment succeeds (pay to bind).</div> : null}
      </div>
      <div className={card}>
        <div className="mb-3 font-medium">Net premium by coverage</div>
        <div className="flex flex-wrap gap-4 text-sm">
          {v.netByCoverage.map(([code, n]) => <div key={code}>{coverage(code).name}: <Money cents={n} /></div>)}
        </div>
      </div>
    </div>
  );
}

export function HistoryTab({ v, role }: { v: PolicyView; role: Role }) {
  const failed = v.payments.filter((x) => x.status === "FAILED" || x.status === "EXPIRED");
  return (
    <div className={card}>
      <ol className="space-y-3 text-sm">
        {v.txns.map((t) => (
          <li key={t.id} className="border-l-2 border-brand pl-4">
            <div className="font-medium">#{t.seq} {t.customer_label}</div>
            <div className="text-xs text-muted">
              {t.actor_name ? `by ${t.actor_name}` : "by Stripe"} · booked <Instant at={t.booked_at} />
              {t.effective_date ? <> · effective {formatCalDate(t.effective_date)}</> : null}
              {t.attestation !== "NONE" ? ` · ${t.attestation === "NO_KNOWN_LOSS" ? "no-known-loss confirmed" : "insured agreed, no claims in removed period"}` : ""}
            </div>
            {t.type === "CORRECTION" && t.details.old_date ? <div className="text-xs">{coverage(t.details.coverage_code).name}: {formatCalDate(t.details.old_date)} → {formatCalDate(t.details.new_date)} · net {formatUSD(t.details.delta_cents)}</div> : null}
            {role === "broker" && t.reason_text ? <div className="text-xs text-muted">Reason: {t.reason_text}</div> : null}
          </li>
        ))}
        {failed.map((x) => (
          <li key={x.id} className="border-l-2 border-red-300 pl-4">
            <div className="font-medium">Payment attempt {x.status.toLowerCase()} — <Money cents={Number(x.amount_cents)} /></div>
            <div className="text-xs text-muted"><Instant at={x.updated_at} />{x.failure_reason ? ` · ${x.failure_reason}` : ""}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PaymentsTab({ v, role }: { v: PolicyView; role: Role }) {
  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-3 font-medium">Payment attempts</div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs font-medium text-muted"><tr><th className="py-1">Created</th><th>Purpose</th><th>Method</th><th>Status</th><th className="text-right">Amount</th>{role === "broker" ? <th>Stripe</th> : null}</tr></thead>
          <tbody>
            {v.payments.map((x) => (
              <tr key={x.id} className="border-t">
                <td className="py-1"><Instant at={x.created_at} /></td>
                <td>{x.purpose === "BIND" ? "Initial premium" : "Amount due"}{x.source === "SEED" ? " (seed)" : ""}</td>
                <td>{x.method_label ?? "—"}</td>
                <td><Badge tone={x.status === "SUCCEEDED" ? "green" : x.status === "FAILED" ? "red" : x.status === "PROCESSING" ? "amber" : "zinc"}>{cap(x.status)}</Badge>{x.failure_reason ? <span className="text-xs text-muted"> {x.failure_reason}</span> : null}</td>
                <td className="text-right"><Money cents={Number(x.amount_cents)} /></td>
                {role === "broker" ? <td className="text-xs text-muted">{x.stripe_payment_intent_id ?? x.stripe_checkout_session_id ?? "—"}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={card}>
        <div className="mb-3 font-medium">Refunds</div>
        {!v.refunds.length ? <div className="text-sm text-muted">None</div> : (
          <table className="w-full text-sm">
            <tbody>
              {v.refunds.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-1"><Instant at={r.created_at} /></td>
                  <td>to {r.method_label ?? "original payment"}</td>
                  <td><Badge tone={r.status === "SUCCEEDED" ? "green" : r.status === "FAILED" ? "red" : "amber"}>{cap(r.status)}</Badge></td>
                  <td className="text-right"><Money cents={Number(r.amount_cents)} /></td>
                  {role === "broker" ? <td className="text-xs text-muted">{r.stripe_refund_id ?? "—"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function Reconciliation({ v }: { v: PolicyView }) {
  const ok = v.recon.paymentsOk && v.recon.refundsOk;
  return (
    <div className={`${card} text-sm`}>
      <div className="mb-3 flex items-center justify-between font-medium">Reconciliation <Badge tone={ok ? "green" : "red"}>{ok ? "Matches Stripe" : "Mismatch"}</Badge></div>
      <ul className="space-y-2 text-xs text-muted">
        <li>Balance = sum of {v.entries.length} ledger entries = {formatUSD(v.balance)} <span className="text-emerald-600">✓</span></li>
        <li>Ledger payments {formatUSD(-v.totals.payments)} = succeeded payment records {formatUSD(v.recon.paidStripe)} <span className={v.recon.paymentsOk ? "text-emerald-600" : "text-red-600"}>{v.recon.paymentsOk ? "✓" : "✗"}</span></li>
        <li>Ledger refunds {formatUSD(v.totals.refunds)} = succeeded refund records {formatUSD(v.recon.refundedStripe)} <span className={v.recon.refundsOk ? "text-emerald-600" : "text-red-600"}>{v.recon.refundsOk ? "✓" : "✗"}</span></li>
        {v.lines.filter((l) => l.state === "ACTIVE").map((l) => (
          <li key={l.id} className="border-t border-line pt-2">{l.def.name}: net {formatUSD(v.netByCoverage.find(([c]) => c === l.coverage_code)?.[1] ?? 0)}</li>
        ))}
      </ul>
    </div>
  );
}

export const ADDONS = CATALOG.filter((c) => c.kind === "ADDON");
