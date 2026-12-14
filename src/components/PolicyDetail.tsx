import Link from "next/link";
import { CATALOG, coverage } from "@/domain/catalog";
import { formatCalDate } from "@/domain/dates";
import { describeProration, formatUSD, type Proration } from "@/domain/money";
import type { PolicyView } from "@/server/view";
import { Badge, Instant, Money, PolicyDate, card, statusTone } from "./ui";

type Role = "broker" | "policyholder";
const TABS = ["coverage", "statement", "history", "payments"] as const;

export function PolicyHeader({ v, role }: { v: PolicyView; role: Role }) {
  const { p } = v;
  return (
    <div className={`${card} mb-4`}>
      <div className="flex flex-wrap items-start gap-6">
        <div>
          <div className="text-xs uppercase text-zinc-500">Policy</div>
          <div className="text-xl font-semibold">{p.policy_number}</div>
          <div className="text-sm text-zinc-600">{p.legal_name} · Cyber Liability</div>
        </div>
        <div>
          <div className="text-xs uppercase text-zinc-500">Term</div>
          <div className="text-sm"><PolicyDate d={p.start_date} tz={p.timezone} /> → <PolicyDate d={p.end_date} /></div>
          <div className="text-xs text-zinc-500">{p.term_days} days · today in policy zone: {formatCalDate(v.today)}</div>
        </div>
        <div className="space-y-1">
          <div className="text-xs uppercase text-zinc-500">Status</div>
          <div className="flex gap-2">
            <Badge tone={statusTone(v.status.label)}>{v.status.label}</Badge>
            {v.status.cancelsOn ? <Badge tone="red">Cancels {formatCalDate(v.status.cancelsOn)}</Badge> : null}
            <Badge tone={v.billing.tone}>{v.billing.label}</Badge>
          </div>
        </div>
        <div className="ml-auto text-right">
          <div className="text-xs uppercase text-zinc-500">{p.status === "PAYMENT_PENDING" ? "Due to activate" : "Balance"}</div>
          <div className="text-2xl font-semibold"><Money cents={p.status === "PAYMENT_PENDING" ? v.due : v.balance} /></div>
          {role === "broker" ? <div className="text-xs text-zinc-500">positive = customer owes · negative = we owe</div> : null}
        </div>
      </div>
    </div>
  );
}

export function Tabs({ base, tab }: { base: string; tab: string }) {
  return (
    <div className="mb-4 flex gap-1 border-b">
      {TABS.map((t) => (
        <Link key={t} href={`${base}?tab=${t}`} className={`px-3 py-2 text-sm capitalize ${tab === t ? "border-b-2 border-zinc-900 font-medium" : "text-zinc-500"}`}>
          {t === "payments" ? "Payments & refunds" : t}
        </Link>
      ))}
    </div>
  );
}

export function CoverageTab({ v, role, base }: { v: PolicyView; role: Role; base: string }) {
  return (
    <div className={card}>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-zinc-500">
          <tr><th className="py-2">Coverage</th><th>Limit</th><th className="pr-4 text-right">Annual rate</th><th>Effective</th><th>State</th>{role === "broker" ? <th /> : null}</tr>
        </thead>
        <tbody>
          {v.lines.map((l) => {
            const old = l.state === "CORRECTED" || l.state === "VOIDED";
            const replaced = v.lines.find((x) => x.replaces_line_id === l.id);
            const prev = v.lines.find((x) => x.id === l.replaces_line_id);
            return (
              <tr key={l.id} className={`border-t ${old ? "text-zinc-400 line-through" : ""}`}>
                <td className="py-2"><div className="font-medium">{l.def.name}</div><div className="text-xs text-zinc-500 no-underline">{l.def.blurb}</div></td>
                <td><Money cents={Number(l.limit_cents)} /></td>
                <td className="pr-4 text-right"><Money cents={Number(l.annual_rate_cents)} /></td>
                <td>
                  <PolicyDate d={l.effective_date} tz={v.p.timezone} />
                  {prev ? <div className="text-xs text-zinc-500">corrected from {formatCalDate(prev.effective_date)}</div> : null}
                </td>
                <td>
                  {l.state === "CORRECTED" ? <span className="text-xs">Corrected → {replaced ? formatCalDate(replaced.effective_date) : ""}</span>
                    : v.p.status === "CANCELLED" ? <Badge tone="red">Ended by cancellation</Badge>
                    : <Badge tone={l.state === "ACTIVE" ? "green" : "amber"}>{l.state === "QUOTED" ? "Quoted" : "Active"}</Badge>}
                </td>
                {role === "broker" ? (
                  <td className="text-right">
                    {l.state === "ACTIVE" && l.def.kind === "ADDON" && v.p.status === "BOUND" ? <Link className="text-sm underline" href={`${base}?panel=correct&line=${l.id}`}>Correct date</Link> : null}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-3 text-sm text-zinc-600">Policy fee (fully earned at bind, never refunded): <Money cents={Number(v.p.fee_cents)} /></div>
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
          ["Credits (reversals + return premium)", v.totals.credits],
          ["Payments received", v.totals.payments],
          ["Refunds sent", v.totals.refunds],
          ["Balance", v.balance],
        ].map(([k, n]) => (
          <div key={k as string} className={card}><div className="text-xs text-zinc-500">{k}</div><div className="text-lg font-semibold"><Money cents={n as number} /></div></div>
        ))}
      </div>
      <div className={card}>
        <div className="mb-2 text-xs text-zinc-500">Click any row to see how the amount was calculated and the record behind it.</div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-zinc-500">
            <tr><th className="py-2">Booked</th><th>Description</th><th>Coverage period</th><th className="text-right">Charges</th><th className="text-right">Payments &amp; credits</th><th className="text-right">Balance</th></tr>
          </thead>
          {v.entries.map((e) => {
            const amt = Number(e.amount_cents);
            running += amt;
            const credit = amt < 0;
            return (
              <tbody key={e.id} className="border-t">
                <tr>
                  <td colSpan={6} className="p-0">
                    <details className="group">
                      <summary className="grid cursor-pointer grid-cols-[1.1fr_2.4fr_1.6fr_0.9fr_0.9fr_0.9fr] items-center py-2 hover:bg-zinc-50">
                        <span className="text-xs"><Instant at={e.booked_at} /></span>
                        <span>
                          {e.type === "REVERSAL" ? <span className="line-through decoration-zinc-400">{e.description}</span> : e.description}
                          {e.reversed_by ? <Badge tone="zinc">reversed</Badge> : null}
                          <div className="text-xs text-zinc-500">{e.customer_label ?? (e.type === "PAYMENT" ? "Payment" : "Refund")}{e.txn_seq ? ` · #${e.txn_seq}` : ""}{e.actor_name ? ` · by ${e.actor_name}${role === "policyholder" ? ", your broker" : ""}` : e.actor_type === "STRIPE" ? " · via Stripe" : ""}</div>
                        </span>
                        <span className="text-xs">{e.period_start ? `${formatCalDate(e.period_start)} → ${formatCalDate(e.period_end)}` : ""}</span>
                        <span className="text-right">{!credit ? <Money cents={amt} /> : ""}</span>
                        <span className="text-right">{credit ? <Money cents={amt} /> : ""}</span>
                        <span className="text-right font-medium"><Money cents={running} /></span>
                      </summary>
                      <div className="mb-2 space-y-1 rounded-md bg-zinc-50 p-3 text-xs">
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
                          <div className="text-zinc-500">
                            Entry {e.id}
                            {e.stripe_payment_intent_id ? ` · Stripe PaymentIntent ${e.stripe_payment_intent_id}` : ""}
                            {e.stripe_refund_id ? ` · Stripe refund ${e.stripe_refund_id}` : ""}
                            {e.reason_text ? ` · Reason: ${e.reason_text}` : ""}
                          </div>
                        ) : null}
                      </div>
                    </details>
                  </td>
                </tr>
              </tbody>
            );
          })}
        </table>
        {!v.entries.length ? <div className="py-6 text-center text-sm text-zinc-500">No money has moved yet. Charges are posted when the first payment succeeds (pay to bind).</div> : null}
      </div>
      <div className={card}>
        <div className="mb-2 text-sm font-medium">Net premium by coverage</div>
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
          <li key={t.id} className="border-l-2 pl-3">
            <div className="font-medium">#{t.seq} {t.customer_label}</div>
            <div className="text-xs text-zinc-500">
              {t.actor_name ? `by ${t.actor_name}` : "by Stripe"} · booked <Instant at={t.booked_at} />
              {t.effective_date ? <> · effective {formatCalDate(t.effective_date)}</> : null}
              {t.attestation !== "NONE" ? ` · ${t.attestation === "NO_KNOWN_LOSS" ? "no-known-loss confirmed" : "insured agreed, no claims in removed period"}` : ""}
            </div>
            {t.type === "CORRECTION" && t.details.old_date ? <div className="text-xs">{coverage(t.details.coverage_code).name}: {formatCalDate(t.details.old_date)} → {formatCalDate(t.details.new_date)} · net {formatUSD(t.details.delta_cents)}</div> : null}
            {role === "broker" && t.reason_text ? <div className="text-xs text-zinc-500">Reason: {t.reason_text}</div> : null}
          </li>
        ))}
        {failed.map((x) => (
          <li key={x.id} className="border-l-2 border-red-300 pl-3">
            <div className="font-medium">Payment attempt {x.status.toLowerCase()} — <Money cents={Number(x.amount_cents)} /></div>
            <div className="text-xs text-zinc-500"><Instant at={x.updated_at} />{x.failure_reason ? ` · ${x.failure_reason}` : ""}</div>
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
        <div className="mb-2 text-sm font-medium">Payment attempts</div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="py-1">Created</th><th>Purpose</th><th>Method</th><th>Status</th><th className="text-right">Amount</th>{role === "broker" ? <th>Stripe</th> : null}</tr></thead>
          <tbody>
            {v.payments.map((x) => (
              <tr key={x.id} className="border-t">
                <td className="py-1"><Instant at={x.created_at} /></td>
                <td>{x.purpose === "BIND" ? "Initial premium" : "Amount due"}{x.source === "SEED" ? " (seed)" : ""}</td>
                <td>{x.method_label ?? "—"}</td>
                <td><Badge tone={x.status === "SUCCEEDED" ? "green" : x.status === "FAILED" ? "red" : x.status === "PROCESSING" ? "amber" : "zinc"}>{x.status}</Badge>{x.failure_reason ? <span className="text-xs text-zinc-500"> {x.failure_reason}</span> : null}</td>
                <td className="text-right"><Money cents={Number(x.amount_cents)} /></td>
                {role === "broker" ? <td className="text-xs text-zinc-500">{x.stripe_payment_intent_id ?? x.stripe_checkout_session_id ?? "—"}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={card}>
        <div className="mb-2 text-sm font-medium">Refunds</div>
        {!v.refunds.length ? <div className="text-sm text-zinc-500">None</div> : (
          <table className="w-full text-sm">
            <tbody>
              {v.refunds.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-1"><Instant at={r.created_at} /></td>
                  <td>to {r.method_label ?? "original payment"}</td>
                  <td><Badge tone={r.status === "SUCCEEDED" ? "green" : r.status === "FAILED" ? "red" : "amber"}>{r.status}</Badge></td>
                  <td className="text-right"><Money cents={Number(r.amount_cents)} /></td>
                  {role === "broker" ? <td className="text-xs text-zinc-500">{r.stripe_refund_id ?? "—"}</td> : null}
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
      <div className="mb-2 font-medium">Reconciliation {ok ? "✅" : "❌"}</div>
      <ul className="space-y-1 text-xs">
        <li>Balance = sum of {v.entries.length} ledger entries = {formatUSD(v.balance)} ✅</li>
        <li>Ledger payments {formatUSD(-v.totals.payments)} = succeeded payment records {formatUSD(v.recon.paidStripe)} {v.recon.paymentsOk ? "✅" : "❌"}</li>
        <li>Ledger refunds {formatUSD(v.totals.refunds)} = succeeded refund records {formatUSD(v.recon.refundedStripe)} {v.recon.refundsOk ? "✅" : "❌"}</li>
        {v.lines.filter((l) => l.state === "ACTIVE").map((l) => (
          <li key={l.id}>{l.def.name}: net {formatUSD(v.netByCoverage.find(([c]) => c === l.coverage_code)?.[1] ?? 0)}</li>
        ))}
      </ul>
    </div>
  );
}

export const ADDONS = CATALOG.filter((c) => c.kind === "ADDON");
