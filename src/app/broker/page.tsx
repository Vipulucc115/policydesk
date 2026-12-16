import Link from "next/link";
import { requireBroker } from "@/server/auth";
import { policyList } from "@/server/view";
import { sql } from "@/db/client";
import { todayIn } from "@/domain/dates";
import { displayStatus } from "@/domain/status";
import { Badge, Money, PageTitle, PolicyDate, Shell, btn, card, th } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function BrokerHome() {
  const s = await requireBroker();
  const rows = await policyList();
  const customers = await sql`SELECT c.id, c.legal_name, c.contact_name, c.email, c.state, (SELECT COUNT(*) FROM policies p WHERE p.customer_id = c.id)::int AS n FROM customers c ORDER BY c.created_at`;
  const statuses = rows.map((r) => displayStatus({ status: r.status, startDate: r.start_date, endDate: r.end_date, cancelEffectiveDate: r.cancel_effective_date }, todayIn(r.timezone, new Date())));
  const owed = rows.reduce((a, r) => a + Math.max(0, Number(r.balance)), 0);
  const credit = rows.reduce((a, r) => a + Math.min(0, Number(r.balance)), 0);
  const stats: [string, React.ReactNode][] = [
    ["Active policies", statuses.filter((x) => x.label === "Active").length],
    ["Awaiting payment", statuses.filter((x) => x.label === "Payment pending").length],
    ["Customers owe", <Money key="o" cents={owed} />],
    ["We owe customers", <Money key="c" cents={-credit} />],
  ];
  return (
    <Shell role="Broker" name={s.name}>
      <PageTitle title={`Good to see you, ${s.name.split(" ")[0]}`} sub="Your book of cyber policies at a glance." action={<Link href="/broker/customers/new" className={btn}>+ New customer</Link>} />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-white px-5 py-4">
            <div className="text-xs text-muted">{k}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight">{v}</div>
          </div>
        ))}
      </div>

      <div className={card}>
        <div className="mb-3 font-medium">Policies</div>
        <table className="w-full text-sm">
          <thead>
            <tr><th className={th}>Policy</th><th className={th}>Customer</th><th className={th}>Status</th><th className={th}>Term</th><th className={`${th} text-right`}>Balance</th><th className={`${th} text-right`}>Last payment</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-t border-line">
                <td className="py-3"><Link className="font-medium hover:text-brand" href={`/broker/policies/${r.id}`}>{r.policy_number}</Link></td>
                <td>{r.legal_name}</td>
                <td><Badge tone={statuses[i].label === "Active" ? "green" : statuses[i].label === "Payment pending" ? "amber" : statuses[i].label === "Cancelled" ? "red" : "zinc"}>{statuses[i].label}</Badge></td>
                <td className="text-xs text-muted"><PolicyDate d={r.start_date} /> → <PolicyDate d={r.end_date} /></td>
                <td className="text-right font-medium"><Money cents={Number(r.balance)} /></td>
                <td className="text-right text-xs text-muted">{r.last_payment ? r.last_payment.charAt(0) + r.last_payment.slice(1).toLowerCase() : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <div className="py-10 text-center">
            <div className="font-medium">Issue your first policy</div>
            <p className="mt-1 text-sm text-muted">Pick a customer below and choose New policy.</p>
          </div>
        ) : null}
      </div>

      <div className="mb-3 mt-8 flex items-end justify-between">
        <h2 className="text-lg font-semibold tracking-tight">Customers</h2>
        <Link href="/broker/customers/new" className="text-sm text-muted hover:text-brand">+ Add customer</Link>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {customers.map((c) => (
          <div key={c.id} className="flex flex-col rounded-2xl bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="font-medium">{c.legal_name}</div>
              <span className="rounded-full bg-soft px-2 py-0.5 text-xs text-muted">{c.state}</span>
            </div>
            <div className="mt-1 text-sm text-muted">{c.contact_name}</div>
            <div className="text-xs text-faint">{c.email}</div>
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-sm">
              <span className="text-muted">{c.n ? `${c.n} ${c.n === 1 ? "policy" : "policies"}` : "No policy yet"}</span>
              <Link className="font-medium text-brand hover:text-brand-dark" href={`/broker/policies/new?customer=${c.id}`}>New policy →</Link>
            </div>
          </div>
        ))}
      </div>
    </Shell>
  );
}
