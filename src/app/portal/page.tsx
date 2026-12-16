import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePolicyholder } from "@/server/auth";
import { policyList } from "@/server/view";
import { Money, PageTitle, Shell, card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Portal() {
  const s = await requirePolicyholder();
  const rows = await policyList(s.customerId);
  if (rows.length === 1) redirect(`/portal/policies/${rows[0].id}`);
  return (
    <Shell role="Policyholder" name={s.name}>
      <PageTitle title="Your policies" />
      {rows.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <Link key={r.id} href={`/portal/policies/${r.id}`} className={`${card} transition hover:ring-2 hover:ring-brand-soft`}>
              <div className="text-sm text-muted">Cyber liability · {r.policy_number}</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight"><Money cents={Number(r.balance)} /></div>
            </Link>
          ))}
        </div>
      ) : (
        <div className={`${card} max-w-lg p-8`}>
          <div className="grid h-10 w-10 place-items-center rounded-full bg-brand-soft text-brand-ink" aria-hidden="true">✦</div>
          <div className="mt-4 text-lg font-semibold tracking-tight">Your quote is on its way</div>
          <p className="mt-1 text-sm text-muted">Your broker is preparing a cyber liability quote. You’ll see it here, ready to pay, as soon as it’s issued.</p>
        </div>
      )}
    </Shell>
  );
}
