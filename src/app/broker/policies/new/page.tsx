import Link from "next/link";
import { requireBroker } from "@/server/auth";
import { issueQuoteAction } from "@/app/actions";
import { sql } from "@/db/client";
import { CATALOG } from "@/domain/catalog";
import { STATE_TZ, formatCalDate, todayIn } from "@/domain/dates";
import { quote } from "@/domain/pricing";
import { ErrorBanner, Money, PageTitle, Shell, btn, btn2, card, input, label } from "@/components/ui";

const compactUSD = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);

export default async function NewPolicy({ searchParams }: { searchParams: Promise<{ customer?: string; error?: string; start?: string; addons?: string | string[]; created?: string }> }) {
  const s = await requireBroker();
  const sp = await searchParams;
  const [c] = await sql`SELECT * FROM customers WHERE id = ${sp.customer ?? "00000000-0000-0000-0000-000000000000"}`;
  if (!c) return <Shell role="Broker" name={s.name}><div className={card}>Choose a customer from the <Link className="font-medium text-brand" href="/broker">policy list</Link>.</div></Shell>;
  const today = todayIn(STATE_TZ[c.state], new Date());
  const start = sp.start ?? today;
  const addons = ([] as string[]).concat(sp.addons ?? []);
  const q = quote(addons, start);
  return (
    <Shell role="Broker" name={s.name}>
      <Link href="/broker" className="mb-3 inline-block text-sm text-muted hover:text-ink">← All policies</Link>
      <PageTitle title={`New policy for ${c.legal_name}`} sub="Pick a start date and coverages, then issue the quote. Coverage starts once the first payment succeeds." />
      {sp.created ? <div className="mb-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Customer created. Their portal login is {c.email}, with the demo password.</div> : null}
      <ErrorBanner error={sp.error} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <form className={`${card} space-y-5 p-6`}>
          <input type="hidden" name="customer" value={c.id} />
          <label className={`${label} max-w-xs`}>Start date<input type="date" name="start" defaultValue={start} className={input} /></label>
          <p className="-mt-3 text-xs text-muted">Runs one year from the start date. Today in {c.state} is {formatCalDate(today)}.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {CATALOG.map((cv) => (
              <label key={cv.code} className={`flex items-start gap-3 rounded-xl border border-line p-4 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40 ${cv.kind === "BASE" ? "sm:col-span-2" : "cursor-pointer"}`}>
                <input type="checkbox" name="addons" value={cv.code} defaultChecked={cv.kind === "BASE" || addons.includes(cv.code)} disabled={cv.kind === "BASE"} className="mt-0.5 accent-[#ff6a1a]" />
                <span className="flex-1">
                  <span className="flex items-center gap-2 font-medium">{cv.name}{cv.kind === "BASE" ? <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-normal text-muted">Always included</span> : null}</span>
                  <span className="mt-0.5 block text-xs text-muted">{cv.blurb}</span>
                  <span className="mt-2 block text-xs"><Money cents={cv.annualRateCents} /> a year · {compactUSD(cv.limitCents)} limit</span>
                </span>
              </label>
            ))}
          </div>
          <button className={btn2}>Update price</button>
        </form>
        <form action={issueQuoteAction} className={`${card} space-y-4 p-6 lg:sticky lg:top-20`}>
          <input type="hidden" name="customerId" value={c.id} />
          <input type="hidden" name="start" value={start} />
          {q.lines.filter((l) => l.code !== "BASE").map((l) => <input key={l.code} type="hidden" name="addons" value={l.code} />)}
          <div>
            <div className="text-sm text-muted">Due to activate</div>
            <div className="text-4xl font-semibold tracking-tight"><Money cents={q.totalCents} /></div>
            <div className="mt-1 text-xs text-muted">{formatCalDate(q.start)} → {formatCalDate(q.end)} · {q.termDays} days</div>
          </div>
          <div className="space-y-2 border-t border-line pt-4 text-sm">
            {q.lines.map((l) => <div key={l.code} className="flex justify-between gap-3"><span className="text-muted">{CATALOG.find((x) => x.code === l.code)!.name}</span><Money cents={l.calc.rounded} /></div>)}
            <div className="flex justify-between gap-3"><span className="text-muted">Policy fee (fully earned)</span><Money cents={q.feeCents} /></div>
          </div>
          {start < today ? (
            <label className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><input type="checkbox" name="noKnownLoss" /> The start date is in the past. I confirm the insured has reported no known losses since {formatCalDate(start)}.</label>
          ) : null}
          <button className={`${btn} w-full`}>Issue quote</button>
          <p className="text-xs text-muted">The policyholder pays in their portal. The policy binds when Stripe confirms the payment.</p>
        </form>
      </div>
    </Shell>
  );
}
