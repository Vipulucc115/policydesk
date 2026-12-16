import { notFound } from "next/navigation";
import { assertPolicyAccess, requirePolicyholder } from "@/server/auth";
import { policyView } from "@/server/view";
import { payAction } from "@/app/actions";
import { formatUSD } from "@/domain/money";
import { CoverageTab, HistoryTab, PaymentsTab, PolicyHeader, StatementTab, Tabs } from "@/components/PolicyDetail";
import { ErrorBanner, Shell, btn } from "@/components/ui";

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
      {(() => {
        const due = v.due > 0 && !processing;
        const msg = processing ? ["Your payment is processing", "Bank payments can take a few days to clear. Coverage updates as soon as it does."]
          : v.p.status === "PAYMENT_PENDING" ? [`Pay ${formatUSD(v.due)} to activate your coverage`, "Your policy starts as soon as the payment goes through."]
          : pendingRefund > 0 ? [`A refund of ${formatUSD(pendingRefund)} is on its way`, "It goes back to the card or account you paid with."]
          : v.due > 0 ? [`${formatUSD(v.due)} is due`, "Your broker updated your coverage. Pay by card or bank account."]
          : v.balance < 0 ? [`You have a credit of ${formatUSD(-v.balance)}`, "We'll refund it to your original payment method."]
          : ["You're all paid up", "Nothing is due. We'll email you if anything changes."];
        return (
          <div className={`mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 ${due ? "bg-brand-soft" : "bg-white"}`}>
            <div>
              <div className={`font-medium ${due ? "text-brand-ink" : ""}`}>{msg[0]}</div>
              <div className="mt-0.5 text-sm text-muted">{msg[1]}</div>
            </div>
            {due ? <form action={payAction}><input type="hidden" name="policyId" value={id} /><button className={`${btn} px-6 py-2.5`}>Pay {formatUSD(v.due)}</button></form> : null}
          </div>
        );
      })()}
      <Tabs base={base} tab={tab} />
      {tab === "coverage" ? <CoverageTab v={v} role="policyholder" base={base} /> : null}
      {tab === "statement" ? <StatementTab v={v} role="policyholder" /> : null}
      {tab === "history" ? <HistoryTab v={v} role="policyholder" /> : null}
      {tab === "payments" ? <PaymentsTab v={v} role="policyholder" /> : null}
    </Shell>
  );
}
