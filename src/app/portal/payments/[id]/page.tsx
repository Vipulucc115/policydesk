import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePolicyholder } from "@/server/auth";
import { sql } from "@/db/client";
import { formatUSD } from "@/domain/money";
import { Badge, Shell, card } from "@/components/ui";

export const dynamic = "force-dynamic";

// Never trusts Stripe's redirect: it only reads what webhooks have written (BUSINESS_SPEC 3 I3).
export default async function PaymentReturn({ params }: { params: Promise<{ id: string }> }) {
  const s = await requirePolicyholder();
  const { id } = await params;
  const [pay] = await sql`SELECT x.* FROM payments x JOIN policies p ON p.id = x.policy_id WHERE x.id = ${id} AND p.customer_id = ${s.customerId}`;
  if (!pay) notFound();
  const done = pay.status === "SUCCEEDED" || pay.status === "FAILED";
  return (
    <Shell role="Policyholder" name={s.name}>
      {!done ? <meta httpEquiv="refresh" content="2" /> : null}
      <div className={`${card} max-w-lg space-y-3`}>
        <div className="text-lg font-semibold">{done ? "Payment update" : "We're confirming your payment…"}</div>
        <div>{formatUSD(Number(pay.amount_cents))} · <Badge tone={pay.status === "SUCCEEDED" ? "green" : pay.status === "FAILED" ? "red" : "amber"}>{pay.status}</Badge></div>
        {pay.status === "PROCESSING" ? <p className="text-sm text-zinc-600">Bank payments take time to clear. You can leave this page.</p> : null}
        {pay.failure_reason ? <p className="text-sm text-red-700">{pay.failure_reason}</p> : null}
        <Link className="underline" href={`/portal/policies/${pay.policy_id}`}>Back to policy</Link>
      </div>
    </Shell>
  );
}
