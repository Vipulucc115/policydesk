// Integer cents only. No floats anywhere in money math (TECH_SPEC T3 F2).
export type Cents = number;

export function assertCents(n: number): Cents {
  if (!Number.isSafeInteger(n)) throw new Error(`Not an integer cent amount: ${n}`);
  return n;
}

export type Proration = {
  annual_rate_cents: number;
  days: number;
  term_days: number;
  numerator: number; // annual * days, before dividing
  rounded: number; // cents after half-up rounding
};

/** annual × days ÷ termDays, rounded half-up to the cent using integers only. */
export function prorate(annualCents: number, days: number, termDays: number): Proration {
  assertCents(annualCents);
  if (days < 0 || termDays <= 0) throw new Error("Invalid proration days");
  const numerator = annualCents * days;
  const rounded = Math.floor((2 * numerator + termDays) / (2 * termDays));
  return { annual_rate_cents: annualCents, days, term_days: termDays, numerator, rounded };
}

export function formatUSD(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, "0")}`;
}

/** "$350.00 × 292 ÷ 365 = $279.999… → $280.00" */
export function describeProration(p: Proration): string {
  const exact = p.numerator / p.term_days / 100;
  return `${formatUSD(p.annual_rate_cents)}/yr × ${p.days} ÷ ${p.term_days} days = $${exact.toFixed(4)} → ${formatUSD(p.rounded)}`;
}
