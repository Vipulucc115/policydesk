import Link from "next/link";
import { requireBroker } from "@/server/auth";
import { sql } from "@/db/client";
import { drainOutboxAction } from "@/app/actions";
import { Badge, Instant, PageTitle, Shell, btn2, card, th } from "@/components/ui";

export const dynamic = "force-dynamic";

const OUTCOME: Record<string, [string, string]> = { OK: ["green", "OK"], DUPLICATE_IGNORED: ["amber", "Duplicate ignored"], ERROR: ["red", "Error"] };

export default async function Integrations() {
  const s = await requireBroker();
  const rows = await sql`SELECT l.*, p.policy_number FROM integration_log l LEFT JOIN policies p ON p.id = l.policy_id ORDER BY l.at DESC LIMIT 200`;
  const [pend] = await sql`SELECT COUNT(*)::int AS n FROM notifications WHERE status <> 'SENT'`;
  const count = (prov: string) => rows.filter((r) => r.provider === prov).length;
  return (
    <Shell role="Broker" name={s.name}>
      <PageTitle
        title="Integration log"
        sub="Every call to Stripe and Resend, and every webhook received. Both run in sandbox mode."
        action={<form action={drainOutboxAction}><button className={btn2}>Send pending emails ({pend.n})</button></form>}
      />
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-white px-3 py-1">Stripe <b className="font-medium">{count("STRIPE")}</b></span>
        <span className="rounded-full bg-white px-3 py-1">Resend <b className="font-medium">{count("RESEND")}</b></span>
        <span className="rounded-full bg-white px-3 py-1">Errors <b className="font-medium">{rows.filter((r) => r.outcome === "ERROR").length}</b></span>
      </div>
      <div className={card}>
        <table className="w-full table-fixed text-sm">
          <thead><tr>
            <th className={`${th} w-48`}>When</th><th className={`${th} w-28`}>Service</th><th className={th}>Operation</th><th className={`${th} w-56`}>External ID</th><th className={`${th} w-36`}>Policy</th><th className={`${th} w-36`}>Outcome</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="py-3 text-xs"><Instant at={r.at} /></td>
                <td className="py-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <span className={`grid h-5 w-5 place-items-center rounded-full text-[10px] ${r.direction === "IN" ? "bg-sky-50 text-sky-700" : "bg-brand-soft text-brand-ink"}`} title={r.direction === "IN" ? "Incoming webhook" : "Outgoing call"}>{r.direction === "IN" ? "↓" : "↑"}</span>
                    {r.provider === "STRIPE" ? "Stripe" : "Resend"}
                  </span>
                </td>
                <td className="py-3">
                  <div className="font-medium">{r.operation}</div>
                  <code className="mt-0.5 block truncate font-mono text-[11px] text-muted" title={JSON.stringify(r.summary)}>{JSON.stringify(r.summary)}</code>
                </td>
                <td className="truncate py-3 font-mono text-[11px] text-muted" title={r.external_id ?? ""}>{r.external_id ?? "—"}</td>
                <td className="py-3">{r.policy_id ? <Link className="font-medium text-brand hover:text-brand-dark" href={`/broker/policies/${r.policy_id}`}>{r.policy_number}</Link> : <span className="text-faint">—</span>}</td>
                <td className="py-3"><Badge tone={(OUTCOME[r.outcome] ?? ["red"])[0]}>{(OUTCOME[r.outcome] ?? ["", r.outcome])[1]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <div className="py-10 text-center text-sm text-muted">Nothing yet. Calls appear here as soon as a payment, refund or email happens.</div> : null}
      </div>
    </Shell>
  );
}
