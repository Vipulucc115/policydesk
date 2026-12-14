import { notFound } from "next/navigation";
import { assertPolicyAccess, requirePolicyholder } from "@/server/auth";
import { policyView } from "@/server/view";
import { payAction } from "@/app/actions";
import { formatUSD } from "@/domain/money";
import { CoverageTab, HistoryTab, PaymentsTab, PolicyHeader, StatementTab, Tabs } from "@/components/PolicyDetail";
import { ErrorBanner, Shell, btn, card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function PortalPolicy({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; error?: string }> }) {
  const s = await requirePolicyholder();
  const { id } = await params;
  await assertPolicyAccess(s, id);
  const sp = await searchParams;
  const v = await policyView(id);
  if (!v) notFound();
  const base = `/portal/policies/${id}`;
  const tab = sp.tab ?? "coverage";
  const processing = v.payments.some((x) => x.status === "PROCESSING");
  const pendingRefund = v.refunds.filter((r) => r.status === "PENDING").reduce((a, r) => a + Number(r.amount_cents), 0);
  return (
    <Shell role="Policyholder" name={s.name}>
      <ErrorBanner error={sp.error} />
      <PolicyHeader v={v} role="policyholder" />
      <div className={`${card} mb-4 flex items-center justify-between`}>
        <div className="text-sm">
          {processing ? "Your payment is processing. Coverage changes once it clears."
            : v.p.status === "PAYMENT_PENDING" ? `Pay ${formatUSD(v.due)} to activate your coverage.`
            : pendingRefund > 0 ? `A refund of ${formatUSD(pendingRefund)} is on its way.`
            : v.due > 0 ? `${formatUSD(v.due)} is due.`
            : v.balance < 0 ? `You have a credit of ${formatUSD(-v.balance)}.`
            : "You're paid up. Nothing is due."}
        </div>
        {v.due > 0 && !processing ? (
          <form action={payAction}><input type="hidden" name="policyId" value={id} /><button className={btn}>Pay {formatUSD(v.due)}</button></form>
        ) : null}
      </div>
      <Tabs base={base} tab={tab} />
      {tab === "coverage" ? <CoverageTab v={v} role="policyholder" base={base} /> : null}
      {tab === "statement" ? <StatementTab v={v} role="policyholder" /> : null}
      {tab === "history" ? <HistoryTab v={v} role="policyholder" /> : null}
      {tab === "payments" ? <PaymentsTab v={v} role="policyholder" /> : null}
    </Shell>
  );
}
