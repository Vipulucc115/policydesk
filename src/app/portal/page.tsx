import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePolicyholder } from "@/server/auth";
import { policyList } from "@/server/view";
import { Shell, card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Portal() {
  const s = await requirePolicyholder();
  const rows = await policyList(s.customerId);
  if (rows.length === 1) redirect(`/portal/policies/${rows[0].id}`);
  return (
    <Shell role="Policyholder" name={s.name}>
      <h1 className="mb-4 text-xl font-semibold">My policies</h1>
      <div className={card}>
        {rows.length ? rows.map((r) => <div key={r.id}><Link className="underline" href={`/portal/policies/${r.id}`}>{r.policy_number}</Link></div>) : <p className="text-sm text-zinc-500">No policies yet. Your broker will issue one.</p>}
      </div>
    </Shell>
  );
}
