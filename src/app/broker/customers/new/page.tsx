import { requireBroker } from "@/server/auth";
import { createCustomerAction } from "@/app/actions";
import { STATE_TZ } from "@/domain/dates";
import { ErrorBanner, Shell, btn, card, input } from "@/components/ui";

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const s = await requireBroker();
  const { error } = await searchParams;
  return (
    <Shell role="Broker" name={s.name}>
      <h1 className="mb-4 text-xl font-semibold">New customer</h1>
      <ErrorBanner error={error} />
      <form action={createCustomerAction} className={`${card} grid max-w-2xl grid-cols-2 gap-3 text-sm`}>
        <label className="col-span-2">Legal business name<input name="legalName" className={input} required /></label>
        <label>Contact name<input name="contactName" className={input} required /></label>
        <label>Contact email (policyholder login)<input name="email" type="email" className={input} required /></label>
        <label className="col-span-2">Street<input name="street" className={input} required /></label>
        <label>City<input name="city" className={input} required /></label>
        <div className="grid grid-cols-2 gap-2">
          <label>State<select name="state" className={input}>{Object.keys(STATE_TZ).sort().map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>ZIP<input name="zip" className={input} required pattern="\d{5}" /></label>
        </div>
        <label>Industry<select name="industry" className={input}>{["SAAS", "FINTECH", "HEALTHTECH", "AI_ML", "ECOMMERCE", "OTHER"].map((i) => <option key={i}>{i}</option>)}</select></label>
        <p className="col-span-2 text-xs text-zinc-500">The policyholder login is created with the demo password (invite emails are a documented simplification).</p>
        <div className="col-span-2"><button className={btn}>Create customer</button></div>
      </form>
    </Shell>
  );
}
