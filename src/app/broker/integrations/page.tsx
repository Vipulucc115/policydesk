import Link from "next/link";
import { requireBroker } from "@/server/auth";
import { sql } from "@/db/client";
import { drainOutboxAction } from "@/app/actions";
import { Badge, Instant, Shell, btn2, card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Integrations() {
  const s = await requireBroker();
  const rows = await sql`SELECT l.*, p.policy_number FROM integration_log l LEFT JOIN policies p ON p.id = l.policy_id ORDER BY l.at DESC LIMIT 200`;
  const [pend] = await sql`SELECT COUNT(*)::int AS n FROM notifications WHERE status <> 'SENT'`;
  return (
    <Shell role="Broker" name={s.name}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Integration log (Stripe + Resend, sandbox)</h1>
        <form action={drainOutboxAction}><button className={btn2}>Send pending emails ({pend.n})</button></form>
      </div>
      <div className={card}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="py-2">When</th><th>Dir</th><th>Provider</th><th>Operation</th><th>External ID</th><th>Policy</th><th>Outcome</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="py-1 text-xs"><Instant at={r.at} /></td>
                <td>{r.direction === "IN" ? "⬇ in" : "⬆ out"}</td>
                <td>{r.provider}</td>
                <td>{r.operation}<div className="text-xs text-zinc-500">{JSON.stringify(r.summary)}</div></td>
                <td className="font-mono text-xs">{r.external_id ?? "—"}</td>
                <td>{r.policy_id ? <Link className="underline" href={`/broker/policies/${r.policy_id}`}>{r.policy_number}</Link> : "—"}</td>
                <td><Badge tone={r.outcome === "OK" ? "green" : r.outcome === "DUPLICATE_IGNORED" ? "amber" : "red"}>{r.outcome}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
