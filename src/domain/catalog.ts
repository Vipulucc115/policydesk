// BUSINESS_SPEC 1.1 — one product: Cyber Liability for tech startups.
export type CoverageCode = "BASE" | "EXTORTION" | "BI" | "SOCIAL_ENG" | "REGULATORY";

export type CoverageDef = {
  code: CoverageCode;
  name: string;
  kind: "BASE" | "ADDON";
  limitCents: number;
  annualRateCents: number;
  blurb: string;
};

export const CATALOG: CoverageDef[] = [
  { code: "BASE", name: "Network Security & Privacy Liability + Breach Response", kind: "BASE", limitCents: 100_000_000, annualRateCents: 180_000, blurb: "Lawsuits over leaked data; forensics, notification and credit monitoring." },
  { code: "EXTORTION", name: "Cyber Extortion / Ransomware", kind: "ADDON", limitCents: 25_000_000, annualRateCents: 40_000, blurb: "Ransom payments and negotiators." },
  { code: "BI", name: "Business Interruption & Data Restoration", kind: "ADDON", limitCents: 25_000_000, annualRateCents: 50_000, blurb: "Lost income and recovery costs during a cyber outage." },
  { code: "SOCIAL_ENG", name: "Social Engineering / Funds Transfer Fraud", kind: "ADDON", limitCents: 10_000_000, annualRateCents: 35_000, blurb: "Losses when staff are tricked into sending money." },
  { code: "REGULATORY", name: "Regulatory Fines & PCI Penalties", kind: "ADDON", limitCents: 25_000_000, annualRateCents: 30_000, blurb: "Regulator fines and card-network penalties." },
];

export const POLICY_FEE_CENTS = 5_000;

export function coverage(code: string): CoverageDef {
  const c = CATALOG.find((x) => x.code === code);
  if (!c) throw new Error(`Unknown coverage ${code}`);
  return c;
}
