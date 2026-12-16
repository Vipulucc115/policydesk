import { requireBroker } from "@/server/auth";
import { createCustomerAction } from "@/app/actions";
import { STATE_TZ } from "@/domain/dates";
import { ErrorBanner, PageTitle, Shell, btn, card, input, label } from "@/components/ui";

const INDUSTRIES: [string, string][] = [["SAAS", "SaaS"], ["FINTECH", "Fintech"], ["HEALTHTECH", "Healthtech"], ["AI_ML", "AI / ML"], ["ECOMMERCE", "E-commerce"], ["OTHER", "Other"]];

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const s = await requireBroker();
  const { error } = await searchParams;
  return (
    <Shell role="Broker" name={s.name}>
      <PageTitle title="New customer" sub="Add the startup first, then quote a policy for it." />
      <ErrorBanner error={error} />
      <form action={createCustomerAction} className={`${card} max-w-2xl space-y-6 p-6`}>
        <section className="space-y-3">
          <div className="font-medium">Business</div>
          <label className={label}>Legal business name<input name="legalName" className={input} placeholder="Pied Piper, Inc." required /></label>
          <label className={`${label} max-w-xs`}>Industry<select name="industry" className={input}>{INDUSTRIES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        </section>
        <section className="grid grid-cols-2 gap-3 border-t border-line pt-6">
          <div className="col-span-2 font-medium">Main contact</div>
          <label className={label}>Contact name<input name="contactName" className={input} placeholder="Richard Hendricks" required /></label>
          <label className={label}>Email<input name="email" type="email" className={input} placeholder="richard@piedpiper.example" required /></label>
          <p className="col-span-2 -mt-1 text-xs text-muted">This email becomes their portal login, with the demo password.</p>
        </section>
        <section className="grid grid-cols-6 gap-3 border-t border-line pt-6">
          <div className="col-span-6 font-medium">Address</div>
          <label className={`${label} col-span-6`}>Street<input name="street" className={input} placeholder="5230 Newell Road" required /></label>
          <label className={`${label} col-span-3`}>City<input name="city" className={input} placeholder="Palo Alto" required /></label>
          <label className={`${label} col-span-1`}>State<select name="state" className={input}>{Object.keys(STATE_TZ).sort().map((s) => <option key={s}>{s}</option>)}</select></label>
          <label className={`${label} col-span-2`}>ZIP<input name="zip" className={input} placeholder="94301" required pattern="\d{5}" /></label>
          <p className="col-span-6 -mt-1 text-xs text-muted">The state sets the policy’s time zone, so coverage starts at 12:01 AM local time.</p>
        </section>
        <div className="border-t border-line pt-6"><button className={btn}>Create customer</button></div>
      </form>
    </Shell>
  );
}
