import Link from "next/link";
import { formatCalDate, tzAbbrev } from "@/domain/dates";
import { formatUSD } from "@/domain/money";
import { logoutAction } from "@/app/actions";

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`tabular-nums ${cents < 0 ? "text-emerald-700" : ""} ${className}`}>{formatUSD(cents)}</span>;
}

export function PolicyDate({ d, tz }: { d: string | null; tz?: string }) {
  if (!d) return <span>—</span>;
  return (
    <span className="whitespace-nowrap">
      {formatCalDate(d)}
      {tz ? <span className="text-xs text-zinc-500"> 12:01 AM {tzAbbrev(tz)}</span> : null}
    </span>
  );
}

export function Instant({ at }: { at: Date | string }) {
  const d = new Date(at);
  return <span className="whitespace-nowrap text-zinc-600" title={d.toISOString()}>{d.toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC</span>;
}

const TONES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  zinc: "bg-zinc-100 text-zinc-700 ring-zinc-200",
};
export function Badge({ children, tone = "zinc" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>{children}</span>;
}
export function statusTone(label: string) {
  return label === "Active" || label === "Issued" ? "green" : label === "Payment pending" ? "amber" : label === "Cancelled" ? "red" : "zinc";
}

export function Shell({ role, name, children }: { role: "Broker" | "Policyholder"; name: string; children: React.ReactNode }) {
  const home = role === "Broker" ? "/broker" : "/portal";
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
          <Link href={home} className="font-semibold">🛡️ Cyber Policy Admin</Link>
          {role === "Broker" ? (
            <nav className="flex gap-4 text-sm text-zinc-600">
              <Link href="/broker">Policies</Link>
              <Link href="/broker/customers/new">New customer</Link>
              <Link href="/broker/integrations">Integration log</Link>
            </nav>
          ) : null}
          <div className="ml-auto flex items-center gap-3 text-sm">
            <Badge tone={role === "Broker" ? "blue" : "green"}>{role}</Badge>
            <span>{name}</span>
            <form action={logoutAction}><button className="text-zinc-500 underline">Log out</button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-6">{children}</main>
    </div>
  );
}

export function ErrorBanner({ error }: { error?: string }) {
  if (!error) return null;
  return <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{error}</div>;
}

export const card = "rounded-lg border bg-white p-5 shadow-sm";
export const btn = "rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40";
export const btn2 = "rounded-md border bg-white px-3 py-1.5 text-sm font-medium hover:bg-zinc-50";
export const input = "rounded-md border px-2 py-1.5 text-sm w-full";
