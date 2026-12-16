import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePolicyholder } from "@/server/auth";
import { sql } from "@/db/client";
import { formatUSD } from "@/domain/money";
import { Shell, btn2, card } from "@/components/ui";

export const dynamic = "force-dynamic";

// Never trusts Stripe's redirect: it only reads what webhooks have written (BUSINESS_SPEC 3 I3).
export default async function PaymentReturn({ params }: { params: Promise<{ id: string }> }) {
  const s = await requirePolicyholder();
  const { id } = await params;
  const [pay] = await sql`SELECT x.* FROM payments x JOIN policies p ON p.id = x.policy_id WHERE x.id = ${id} AND p.customer_id = ${s.customerId}`;
  if (!pay) notFound();
  const done = pay.status === "SUCCEEDED" || pay.status === "FAILED";
  const view =
    pay.status === "SUCCEEDED" ? { icon: "✓", ring: "bg-emerald-50 text-emerald-700", title: "Payment received", body: "Thanks. Your coverage is up to date and a receipt is on its way to your inbox." }
    : pay.status === "FAILED" ? { icon: "!", ring: "bg-red-50 text-red-700", title: "Payment didn't go through", body: pay.failure_reason ?? "Your bank declined it. Nothing was charged; you can try again from your policy." }
    : pay.status === "PROCESSING" ? { icon: "…", ring: "bg-amber-50 text-amber-700", title: "Payment processing", body: "Bank payments take a few days to clear. You can leave this page." }
    : { icon: "…", ring: "bg-brand-soft text-brand-ink", title: "Confirming your payment", body: "This usually takes a few seconds." };
  return (
    <Shell role="Policyholder" name={s.name}>
      {!done ? <meta httpEquiv="refresh" content="2" /> : null}
      <div className={`${card} mx-auto mt-8 max-w-md p-8 text-center`}>
        <div className={`mx-auto grid h-14 w-14 place-items-center rounded-full text-2xl font-semibold ${view.ring} ${!done ? "animate-pulse" : ""}`}>{view.icon}</div>
        <div className="mt-5 text-3xl font-semibold tracking-tight">{formatUSD(Number(pay.amount_cents))}</div>
        <div className="mt-2 text-lg font-medium">{view.title}</div>
        <p className="mt-1 text-sm text-muted">{view.body}</p>
        <Link className={`${btn2} mt-6`} href={`/portal/policies/${pay.policy_id}`}>Back to your policy</Link>
      </div>
    </Shell>
  );
}
