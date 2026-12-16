import Link from "next/link";
import { formatCalDate, tzAbbrev } from "@/domain/dates";
import { formatUSD } from "@/domain/money";
import { logoutAction } from "@/app/actions";
import { NavLinks } from "./NavLinks";

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`tabular-nums ${cents < 0 ? "text-emerald-700" : ""} ${className}`}>{formatUSD(cents)}</span>;
}

export function PolicyDate({ d, tz }: { d: string | null; tz?: string }) {
  if (!d) return <span>—</span>;
  return (
    <span className="whitespace-nowrap">
      {formatCalDate(d)}
      {tz ? <span className="text-xs text-faint"> 12:01 AM {tzAbbrev(tz)}</span> : null}
    </span>
  );
}

export function Instant({ at }: { at: Date | string }) {
  const d = new Date(at);
  return <span className="whitespace-nowrap text-muted" title={d.toISOString()}>{d.toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC</span>;
}

const TONES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-800",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-red-50 text-red-700",
  blue: "bg-sky-50 text-sky-800",
  brand: "bg-brand-soft text-brand-ink",
  zinc: "bg-soft text-muted",
};
const DOTS: Record<string, string> = { green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500", blue: "bg-sky-500", brand: "bg-brand", zinc: "bg-faint" };

export function Badge({ children, tone = "zinc" }: { children: React.ReactNode; tone?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone] ?? TONES.zinc}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone] ?? DOTS.zinc}`} />
      {children}
    </span>
  );
}
/** A quiet grey pill for facts (term, policy number) rather than states. */
export function Pill({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center whitespace-nowrap rounded-full bg-soft px-3 py-1 text-xs text-ink">{children}</span>;
}
export function statusTone(label: string) {
  return label === "Active" || label === "Issued" ? "green" : label === "Payment pending" ? "amber" : label === "Cancelled" ? "red" : "zinc";
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand text-white">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" />
        </svg>
      </span>
      PolicyDesk
    </span>
  );
}

export function Shell({ role, name, children }: { role: "Broker" | "Policyholder"; name: string; children: React.ReactNode }) {
  const home = role === "Broker" ? "/broker" : "/portal";
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="min-h-screen bg-page">
      <header className="sticky top-0 z-10 bg-page/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-4">
          <Link href={home}><Logo /></Link>
          {role === "Broker" ? <NavLinks /> : null}
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-xs text-muted sm:inline">{role === "Broker" ? "Broker" : "Policyholder"}</span>
            <span className="flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[10px] font-medium text-white">{initials}</span>
              <span className="font-medium">{name}</span>
            </span>
            <form action={logoutAction}><button className="text-muted hover:text-ink">Log out</button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-16 pt-2">{children}</main>
    </div>
  );
}

export function PageTitle({ title, sub, action }: { title: string; sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="mt-1 text-sm text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ErrorBanner({ error }: { error?: string }) {
  if (!error) return null;
  return <div className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>;
}

export const card = "rounded-2xl bg-white p-5";
export const btn = "inline-flex items-center justify-center gap-1.5 rounded-2xl bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-dark disabled:opacity-40";
export const btn2 = "inline-flex items-center justify-center gap-1.5 rounded-2xl border border-line bg-white px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-faint";
export const input = "mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft";
export const label = "block text-xs font-medium text-muted";
export const th = "pb-2 text-left text-xs font-medium text-muted";
