"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/broker", label: "Policies", match: (p: string) => p === "/broker" || p.startsWith("/broker/policies") },
  { href: "/broker/customers/new", label: "New customer", match: (p: string) => p.startsWith("/broker/customers") },
  { href: "/broker/integrations", label: "Integration log", match: (p: string) => p.startsWith("/broker/integrations") },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-1 text-sm">
      {LINKS.map((l) => {
        const on = l.match(path);
        return (
          <Link key={l.href} href={l.href} className={`rounded-full px-3.5 py-1.5 transition-colors ${on ? "bg-white font-medium text-ink" : "text-muted hover:text-ink"}`}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
