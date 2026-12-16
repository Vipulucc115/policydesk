import { loginAction } from "../actions";
import { ErrorBanner, Logo, btn, card, input, label } from "@/components/ui";

const DEMO = [
  { role: "Broker", name: "Alex Rivera", note: "Manage every policy and customer", email: "alex@broker.test" },
  { role: "Broker", name: "Sam Chen", note: "A second broker, for the audit trail", email: "sam@broker.test" },
  { role: "Policyholder", name: "Richard Hendricks", note: "Pied Piper · paid policy, ready for the correction", email: "richard@piedpiper.example" },
  { role: "Policyholder", name: "Gavin Belson", note: "Hooli · no policy yet", email: "gavin@hooli.example" },
];

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const pw = process.env.SEED_DEMO_PASSWORD || "PolicyDeskDemo!2026";
  return (
    <div className="min-h-screen bg-page">
      <div className="mx-auto max-w-6xl px-6 py-5"><Logo /></div>
      <div className="mx-auto grid max-w-6xl gap-10 px-6 pb-16 pt-6 lg:grid-cols-[1fr_440px] lg:pt-16">
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" /> Sandbox · fictional companies · Stripe test payments
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Cyber insurance admin, <span className="text-brand">without the spreadsheets.</span>
          </h1>
          <p className="mt-4 text-lg text-muted">
            Quote, bind and service cyber policies for startups. Every charge, correction and refund is traced to the cent and reconciled with Stripe.
          </p>
          <ul className="mt-8 grid gap-3 text-sm sm:grid-cols-3">
            {[
              ["Prorated to the day", "Add or correct coverage mid-term"],
              ["Nothing overwritten", "Original charges stay on the statement"],
              ["Refunds go out automatically", "Split across payments, newest first"],
            ].map(([t, s]) => (
              <li key={t} className="rounded-2xl bg-white p-4">
                <div className="font-medium">{t}</div>
                <div className="mt-1 text-xs text-muted">{s}</div>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-4">
          <ErrorBanner error={error} />
          <div className={card}>
            <div className="mb-1 font-medium">Try a demo account</div>
            <p className="mb-4 text-xs text-muted">One click signs you in.</p>
            <div className="space-y-2">
              {DEMO.map((d) => (
                <form key={d.email} action={loginAction}>
                  <input type="hidden" name="email" value={d.email} />
                  <input type="hidden" name="password" value={pw} />
                  <button className="group flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition hover:border-brand hover:bg-brand-soft/40">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-medium ${d.role === "Broker" ? "bg-ink text-white" : "bg-brand-soft text-brand-ink"}`}>
                      {d.name.split(" ").map((w) => w[0]).join("")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">{d.name}<span className="rounded-full bg-soft px-2 py-0.5 text-[11px] font-normal text-muted">{d.role}</span></span>
                      <span className="block truncate text-xs text-muted">{d.note}</span>
                    </span>
                    <span className="text-muted transition group-hover:translate-x-0.5 group-hover:text-brand" aria-hidden="true">→</span>
                  </button>
                </form>
              ))}
            </div>
          </div>
          <details className={`${card} group`}>
            <summary className="flex cursor-pointer items-center justify-between text-sm font-medium">
              Sign in with email
              <span className="text-muted transition group-open:rotate-180" aria-hidden="true">⌄</span>
            </summary>
            <form action={loginAction} className="mt-4 space-y-3">
              <label className={label}>Email<input name="email" type="email" placeholder="alex@broker.test" className={input} required /></label>
              <label className={label}>Password<input name="password" type="password" className={input} required /></label>
              <button className={`${btn} w-full`}>Log in</button>
              <p className="text-xs text-muted">Every demo account uses the password <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-ink">{pw}</code></p>
            </form>
          </details>
        </div>
      </div>
    </div>
  );
}
