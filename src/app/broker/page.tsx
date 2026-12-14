import Link from "next/link";
import { requireBroker } from "@/server/auth";
import { policyList } from "@/server/view";
import { sql } from "@/db/client";
import { todayIn } from "@/domain/dates";
import { displayStatus } from "@/domain/status";
import { Badge, Money, PolicyDate, Shell, btn, card, statusTone } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function BrokerHome() {
  const s = await requireBroker();
  const rows = await policyList();
  const customers = await sql`SELECT c.id, c.legal_name, c.contact_name, c.email, c.state, (SELECT COUNT(*) FROM policies p WHERE p.customer_id = c.id)::int AS n FROM customers c ORDER BY c.created_at`;
  return (
    <Shell role="Broker" name={s.name}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Policies</h1>
        <Link href="/broker/customers/new" className={btn}>New customer</Link>
      </div>
      <div className={card}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-zinc-500">
            <tr><th className="py-2">Policy</th><th>Customer</th><th>Status</th><th>Term</th><th className="text-right">Balance</th><th>Last payment</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const st = displayStatus({ status: r.status, startDate: r.start_date, endDate: r.end_date, cancelEffectiveDate: r.cancel_effective_date }, todayIn(r.timezone, new Date()));
              return (
                <tr key={r.id} className="border-t hover:bg-zinc-50">
                  <td className="py-2"><Link className="font-medium underline" href={`/broker/policies/${r.id}`}>{r.policy_number}</Link></td>
                  <td>{r.legal_name}</td>
                  <td><Badge tone={statusTone(st.label)}>{st.label}</Badge></td>
                  <td className="text-xs"><PolicyDate d={r.start_date} /> → <PolicyDate d={r.end_date} /></td>
                  <td className="text-right"><Money cents={Number(r.balance)} /></td>
                  <td className="text-xs">{r.last_payment ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? <div className="py-6 text-center text-sm text-zinc-500">No policies yet.</div> : null}
      </div>
      <h2 className="mb-2 mt-8 text-lg font-semibold">Customers</h2>
      <div className={card}>
        <table className="w-full text-sm">
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-t first:border-0">
                <td className="py-2 font-medium">{c.legal_name}</td>
                <td>{c.contact_name} · <span className="text-zinc-500">{c.email}</span></td>
                <td>{c.state}</td>
                <td>{c.n} {c.n === 1 ? "policy" : "policies"}</td>
                <td className="text-right"><Link className="underline" href={`/broker/policies/new?customer=${c.id}`}>New policy</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
