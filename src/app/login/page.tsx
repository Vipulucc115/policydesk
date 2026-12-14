import { loginAction } from "../actions";
import { ErrorBanner, btn, card, input } from "@/components/ui";

const DEMO = [
  { role: "Broker", name: "Alex Rivera", email: "alex@broker.test" },
  { role: "Broker", name: "Sam Chen", email: "sam@broker.test" },
  { role: "Policyholder", name: "Richard Hendricks · Pied Piper (paid policy, scenario ready)", email: "richard@piedpiper.example" },
  { role: "Policyholder", name: "Gavin Belson · Hooli (no policy yet)", email: "gavin@hooli.example" },
];

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const pw = process.env.SEED_DEMO_PASSWORD || "PolicyDeskDemo!2026";
  return (
    <div className="mx-auto mt-16 max-w-lg space-y-4 px-4">
      <h1 className="text-2xl font-semibold">🛡️ PolicyDesk</h1>
      <p className="text-sm text-zinc-600">Cyber cover for startups: quote, bind and service policies. Sandbox mode: fictional companies, Stripe test payments, no real money.</p>
      <ErrorBanner error={error} />
      <form action={loginAction} className={`${card} space-y-3`}>
        <input name="email" type="email" placeholder="Email" className={input} required />
        <input name="password" type="password" placeholder="Password" className={input} required />
        <button className={btn}>Log in</button>
      </form>
      <div className={card}>
        <div className="mb-2 text-sm font-medium">Demo accounts (one click)</div>
        <div className="space-y-2">
          {DEMO.map((d) => (
            <form key={d.email} action={loginAction} className="flex items-center justify-between gap-2 text-sm">
              <input type="hidden" name="email" value={d.email} />
              <input type="hidden" name="password" value={pw} />
              <span><span className="font-medium">{d.role}</span> — {d.name}<br /><span className="text-xs text-zinc-500">{d.email}</span></span>
              <button className="rounded-md border px-2 py-1 text-xs">Log in</button>
            </form>
          ))}
        </div>
        <div className="mt-2 text-xs text-zinc-500">Password for all demo accounts: <code>{pw}</code></div>
      </div>
    </div>
  );
}
