import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBroker } from "@/server/auth";
import { policyView, type PolicyView } from "@/server/view";
import { previewCancellation, previewCorrection } from "@/server/core";
import { addCoverageAction, cancelAction, correctAction, retryRefundAction } from "@/app/actions";
import { coverage } from "@/domain/catalog";
import { describeProration, formatUSD } from "@/domain/money";
import { formatCalDate } from "@/domain/dates";
import { ADDONS, CoverageTab, HistoryTab, PaymentsTab, PolicyHeader, Reconciliation, StatementTab, Tabs } from "@/components/PolicyDetail";
import { ErrorBanner, Money, Shell, btn, btn2, card, input, label } from "@/components/ui";

export const dynamic = "force-dynamic";
type SP = { tab?: string; panel?: string; line?: string; date?: string; error?: string };

export default async function BrokerPolicy({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const s = await requireBroker();
  const { id } = await params;
  const sp = await searchParams;
  const v = await policyView(id);
  if (!v) notFound();
  const base = `/broker/policies/${id}`;
  const tab = sp.tab ?? "coverage";
  const bound = v.p.status === "BOUND";
  return (
    <Shell role="Broker" name={s.name}>
      <ErrorBanner error={sp.error} />
      <Link href="/broker" className="mb-3 inline-block text-sm text-muted hover:text-ink">← All policies</Link>
      <PolicyHeader v={v} role="broker" actions={<>
        {bound ? <Link className={btn2} href={`${base}?panel=add`}>+ Add coverage</Link> : null}
        {bound ? <Link className={btn2} href={`${base}?panel=cancel`}>Cancel policy</Link> : null}
        {v.refunds.some((r) => r.status === "FAILED") ? <form action={retryRefundAction}><input type="hidden" name="policyId" value={id} /><button className={btn}>Retry failed refund</button></form> : null}
      </>} />
      {v.p.status === "PAYMENT_PENDING" ? <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Waiting for the policyholder to pay {formatUSD(v.due)} in their portal. They sign in as {v.p.customer_email}.</div> : null}
      {sp.panel === "add" && bound ? <AddPanel v={v} sp={sp} /> : null}
      {sp.panel === "correct" && bound && sp.line ? <CorrectPanel v={v} sp={sp} /> : null}
      {sp.panel === "cancel" && bound ? <CancelPanel v={v} sp={sp} /> : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div>
          <Tabs base={base} tab={tab} />
          {tab === "coverage" ? <CoverageTab v={v} role="broker" base={base} /> : null}
          {tab === "statement" ? <StatementTab v={v} role="broker" /> : null}
          {tab === "history" ? <HistoryTab v={v} role="broker" /> : null}
          {tab === "payments" ? <PaymentsTab v={v} role="broker" /> : null}
        </div>
        <Reconciliation v={v} />
      </div>
    </Shell>
  );
}

function AddPanel({ v, sp }: { v: PolicyView; sp: SP }) {
  const have = new Set(v.lines.filter((l) => l.state === "ACTIVE").map((l) => l.coverage_code));
  const avail = ADDONS.filter((a) => !have.has(a.code));
  return (
    <form action={addCoverageAction} className={`${card} mb-4 space-y-3 text-sm`}>
      <div className="text-lg font-semibold tracking-tight">Add coverage</div><p className="-mt-2 text-xs text-muted">A mid-term endorsement, prorated from its effective date.</p>
      <input type="hidden" name="policyId" value={v.p.id} />
      <input type="hidden" name="requestId" value={crypto.randomUUID()} />
      <div className="grid gap-2 sm:grid-cols-2">{avail.map((a) => <label key={a.code} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40"><input type="checkbox" name="codes" value={a.code} className="mt-0.5 accent-[#ff6a1a]" /><span><span className="block font-medium">{a.name}</span><span className="text-xs text-muted"><Money cents={a.annualRateCents} /> a year</span></span></label>)}</div>
      {!avail.length ? <div className="text-muted">All add-ons are already on the policy.</div> : null}
      <label className={`${label} max-w-xs`}>Effective date<input type="date" name="effective" defaultValue={sp.date ?? v.today} className={input} /></label>
      <label className="flex gap-2"><input type="checkbox" name="noKnownLoss" /> If the date is in the past: I confirm no known losses since that date.</label>
      <p className="text-xs text-muted">Additional premium = annual rate × days from effective date to {formatCalDate(v.p.end_date)} ÷ {v.p.term_days}.</p>
      <button className={btn}>Add coverage</button>
    </form>
  );
}

async function CorrectPanel({ v, sp }: { v: PolicyView; sp: SP }) {
  const line = v.lines.find((l) => l.id === sp.line);
  if (!line) return null;
  let preview: Awaited<ReturnType<typeof previewCorrection>> | null = null;
  let err: string | null = null;
  if (sp.date) {
    try { preview = await previewCorrection(v.p.id, line.id, sp.date); } catch (e) { err = (e as Error).message; }
  }
  const charge = v.entries.find((e) => e.coverage_line_id === line.id && e.type === "CHARGE");
  return (
    <div className={`${card} mb-4 space-y-3 text-sm`}>
      <div className="text-lg font-semibold tracking-tight">Correct the effective date</div><p className="-mt-2 text-xs text-muted">{coverage(line.coverage_code).name}. The original charge is reversed and rebooked, so both stay on the statement.</p>
      <div className="flex flex-wrap gap-2"><span className="rounded-full bg-soft px-3 py-1 text-xs">Recorded date: <b className="font-medium">{formatCalDate(line.effective_date)}</b></span><span className="rounded-full bg-soft px-3 py-1 text-xs">Current charge: <b className="font-medium">{formatUSD(Number(charge?.amount_cents ?? 0))}</b></span></div>
      <form className="flex items-end gap-2">
        <input type="hidden" name="panel" value="correct" /><input type="hidden" name="line" value={line.id} />
        <label className={label}>Correct date<input type="date" name="date" defaultValue={sp.date} className={input} /></label>
        <button className={btn2}>Preview</button>
      </form>
      {err ? <ErrorBanner error={err} /> : null}
      {preview ? (
        <form action={correctAction} className="space-y-3 rounded-xl bg-soft p-4">
          <table className="w-full">
            <tbody>
              <tr><td>Reversal of original charge</td><td className="text-right"><Money cents={preview.plan.reversalCents} /></td></tr>
              <tr><td>New charge: <code className="text-xs">{describeProration(preview.plan.newCharge)}</code></td><td className="text-right"><Money cents={preview.plan.newCharge.rounded} /></td></tr>
              <tr className="border-t border-line text-base font-semibold"><td className="pt-2">Net effect ({preview.plan.direction === "EARLIER" ? "more coverage → amount due" : "less coverage → refunded"})</td><td className="pt-2 text-right"><Money cents={preview.plan.deltaCents} /></td></tr>
            </tbody>
          </table>
          <input type="hidden" name="policyId" value={v.p.id} /><input type="hidden" name="lineId" value={line.id} /><input type="hidden" name="newDate" value={sp.date} />
          <input type="hidden" name="expectedDelta" value={preview.plan.deltaCents} /><input type="hidden" name="requestId" value={crypto.randomUUID()} />
          <label className={label}>Reason (internal)<input name="reason" className={input} required placeholder="Insured confirmed the feature went live a week earlier" /></label>
          <label className="flex gap-2 rounded-xl bg-amber-50 p-3 text-amber-900"><input type="checkbox" name="confirmed" />
            {preview.plan.direction === "EARLIER" ? `Moving earlier adds coverage for past days: I confirm no known losses since ${formatCalDate(sp.date!)}.` : "Moving later removes coverage for past days: I confirm the insured agrees and there are no claims in the removed period."}
          </label>
          <button className={btn}>Confirm correction</button>
        </form>
      ) : null}
    </div>
  );
}

async function CancelPanel({ v, sp }: { v: PolicyView; sp: SP }) {
  const date = sp.date ?? v.today;
  let pv: Awaited<ReturnType<typeof previewCancellation>> | null = null;
  try { pv = await previewCancellation(v.p.id, date); } catch { pv = null; }
  return (
    <div className={`${card} mb-4 space-y-3 text-sm`}>
      <div className="text-lg font-semibold tracking-tight">Cancel policy</div><p className="-mt-2 text-xs text-muted">Pro-rata by day. The $50 policy fee is kept.</p>
      <form className="flex items-end gap-2">
        <input type="hidden" name="panel" value="cancel" />
        <label className={label}>Cancellation date<input type="date" name="date" defaultValue={date} className={input} /></label>
        <button className={btn2}>Preview</button>
      </form>
      {pv ? (
        <form action={cancelAction} className="space-y-3 rounded-xl bg-soft p-4">
          <table className="w-full text-xs">
            <thead className="text-left text-muted"><tr><th>Coverage</th><th className="text-right">Charged</th><th>Earned</th><th className="text-right">Returned</th></tr></thead>
            <tbody>
              {pv.returns.map((r) => (
                <tr key={r.lineId} className="border-t"><td>{coverage(r.code).name}</td><td className="text-right"><Money cents={r.charged} /></td><td><code>{describeProration(r.earned)}</code></td><td className="text-right"><Money cents={r.returned} /></td></tr>
              ))}
              <tr className="border-t"><td>Policy fee (fully earned)</td><td className="text-right"><Money cents={pv.feeCents} /></td><td /><td className="text-right"><Money cents={0} /></td></tr>
              <tr className="border-t font-semibold"><td colSpan={3}>Total return premium</td><td className="text-right"><Money cents={pv.totalReturn} /></td></tr>
              <tr className="font-semibold"><td colSpan={3}>Refund after netting against any unpaid balance (newest payment first)</td><td className="text-right"><Money cents={pv.refund} /></td></tr>
            </tbody>
          </table>
          <input type="hidden" name="policyId" value={v.p.id} /><input type="hidden" name="cancelDate" value={date} />
          <input type="hidden" name="expectedReturn" value={pv.totalReturn} /><input type="hidden" name="requestId" value={crypto.randomUUID()} />
          <label className={`${label} max-w-xs`}>Reason<select name="reason" className={input}><option value="INSURED_REQUEST">Insured request</option><option value="REPLACED">Replaced by another policy</option><option value="UNDERWRITING">Underwriting decision</option><option value="ISSUED_IN_ERROR">Issued in error</option></select></label>
          <button className={btn}>Confirm cancellation</button>
        </form>
      ) : <ErrorBanner error="Choose a date within the policy term." />}
    </div>
  );
}
