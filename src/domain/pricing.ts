import { CATALOG, POLICY_FEE_CENTS, coverage, type CoverageCode } from "./catalog";
import { addOneYear, daysBetween, type CalDate } from "./dates";
import { prorate, type Proration } from "./money";

export type QuoteLine = { code: CoverageCode; limitCents: number; rateCents: number; calc: Proration };

export function term(start: CalDate | string) {
  const end = addOneYear(start);
  return { start, end, termDays: daysBetween(start, end) };
}

/** Premium at issue: full term, so each line = its annual rate (BUSINESS_SPEC 2 P1–P2). */
export function quote(codes: string[], start: CalDate | string) {
  const set = new Set(codes);
  set.add("BASE");
  const t = term(start);
  const lines: QuoteLine[] = CATALOG.filter((c) => set.has(c.code)).map((c) => ({
    code: c.code,
    limitCents: c.limitCents,
    rateCents: c.annualRateCents,
    calc: prorate(c.annualRateCents, t.termDays, t.termDays),
  }));
  const premium = lines.reduce((s, l) => s + l.calc.rounded, 0);
  return { ...t, lines, feeCents: POLICY_FEE_CENTS, premiumCents: premium, totalCents: premium + POLICY_FEE_CENTS };
}

/** Additional premium from the effective date to the policy end (BUSINESS_SPEC 4 E4). */
export function additionalPremium(rateCents: number, effective: string, policyEnd: string, termDays: number): Proration {
  return prorate(rateCents, daysBetween(effective, policyEnd), termDays);
}

export function currentRate(code: string) {
  return coverage(code).annualRateCents;
}
