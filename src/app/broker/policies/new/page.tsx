import { requireBroker } from "@/server/auth";
import { issueQuoteAction } from "@/app/actions";
import { sql } from "@/db/client";
import { CATALOG } from "@/domain/catalog";
import { STATE_TZ, todayIn } from "@/domain/dates";
import { quote } from "@/domain/pricing";
import { ErrorBanner, Money, Shell, btn, btn2, card, input } from "@/components/ui";

export default async function NewPolicy({ searchParams }: { searchParams: Promise<{ customer?: string; error?: string; start?: string; addons?: string | string[]; created?: string }> }) {
  const s = await requireBroker();
  const sp = await searchParams;
  const [c] = await sql`SELECT * FROM customers WHERE id = ${sp.customer ?? "00000000-0000-0000-0000-000000000000"}`;
  if (!c) return <Shell role="Broker" name={s.name}>Choose a customer from the policy list.</Shell>;
  const today = todayIn(STATE_TZ[c.state], new Date());
  const start = sp.start ?? today;
  const addons = ([] as string[]).concat(sp.addons ?? []);
  const q = quote(addons, start);
  return (
    <Shell role="Broker" name={s.name}>
      <h1 className="mb-1 text-xl font-semibold">New policy — {c.legal_name}</h1>
      {sp.created ? <p className="mb-3 text-sm text-emerald-700">Customer created. Policyholder login: {c.email} (demo password).</p> : null}
      <ErrorBanner error={sp.error} />
      <div className="grid gap-4 md:grid-cols-2">
        <form className={`${card} space-y-3 text-sm`}>
          <input type="hidden" name="customer" value={c.id} />
          <label className="block">Start date (end = +1 year; today in {STATE_TZ[c.state]}: {today})<input type="date" name="start" defaultValue={start} className={input} /></label>
          <div className="space-y-1">
            {CATALOG.map((cv) => (
              <label key={cv.code} className="flex items-start gap-2">
                <input type="checkbox" name="addons" value={cv.code} defaultChecked={cv.kind === "BASE" || addons.includes(cv.code)} disabled={cv.kind === "BASE"} />
                <span>{cv.name} <span className="text-zinc-500">· <Money cents={cv.annualRateCents} />/yr · limit <Money cents={cv.limitCents} /></span></span>
              </label>
            ))}
          </div>
          <button className={btn2}>Update price</button>
        </form>
        <form action={issueQuoteAction} className={`${card} space-y-3 text-sm`}>
          <input type="hidden" name="customerId" value={c.id} />
          <input type="hidden" name="start" value={start} />
          {q.lines.filter((l) => l.code !== "BASE").map((l) => <input key={l.code} type="hidden" name="addons" value={l.code} />)}
          <div className="font-medium">Price breakdown</div>
          <div className="text-xs text-zinc-500">Term {q.start} → {q.end} ({q.termDays} days). Full term, so each coverage = its annual rate.</div>
          <table className="w-full">
            <tbody>
              {q.lines.map((l) => <tr key={l.code}><td>{CATALOG.find((x) => x.code === l.code)!.name}</td><td className="text-right"><Money cents={l.calc.rounded} /></td></tr>)}
              <tr><td>Policy fee (fully earned)</td><td className="text-right"><Money cents={q.feeCents} /></td></tr>
              <tr className="border-t font-semibold"><td>Total due to activate</td><td className="text-right"><Money cents={q.totalCents} /></td></tr>
            </tbody>
          </table>
          {start < today ? (
            <label className="flex gap-2 rounded-md bg-amber-50 p-2"><input type="checkbox" name="noKnownLoss" /> Start date is in the past: I confirm the insured has reported no known losses since {start}.</label>
          ) : null}
          <button className={btn}>Issue quote (payment pending)</button>
          <p className="text-xs text-zinc-500">Pay to bind: coverage starts only after the policyholder&apos;s first payment succeeds.</p>
        </form>
      </div>
    </Shell>
  );
}
