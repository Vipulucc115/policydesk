// Cancellation, correction and refund settlement (BUSINESS_SPEC 5, 7; TECH_SPEC T3).
import { daysBetween } from "./dates";
import { prorate, type Proration } from "./money";
import { additionalPremium } from "./pricing";

export type ActiveLine = { id: string; code: string; rateCents: number; effective: string; chargedCents: number };

export type LineReturn = { lineId: string; code: string; charged: number; earned: Proration; returned: number };

/** Pro-rata per line; earned rounded first so earned + returned === charged. Fee is never returned. */
export function cancellationReturns(lines: ActiveLine[], cancelDate: string, termDays: number): LineReturn[] {
  return lines.map((l) => {
    const earnedDays = Math.max(0, daysBetween(l.effective, cancelDate));
    const earned = prorate(l.rateCents, earnedDays, termDays);
    return { lineId: l.id, code: l.code, charged: l.chargedCents, earned, returned: l.chargedCents - earned.rounded };
  });
}

export type CorrectionPlan = {
  reversalCents: number; // negative
  newCharge: Proration;
  deltaCents: number;
  direction: "EARLIER" | "LATER";
  requiredAttestation: "NO_KNOWN_LOSS" | "INSURED_AGREES";
};

export function planCorrection(
  line: { rateCents: number; effective: string },
  currentChargeCents: number,
  newDate: string,
  policy: { start: string; end: string; termDays: number },
): CorrectionPlan {
  if (newDate === line.effective) throw new Error("The new date is the same as the current effective date.");
  if (daysBetween(policy.start, newDate) < 0) throw new Error("The new date is before the policy start.");
  if (daysBetween(newDate, policy.end) <= 0) throw new Error("The new date must be before the policy end.");
  const newCharge = additionalPremium(line.rateCents, newDate, policy.end, policy.termDays);
  const earlier = daysBetween(newDate, line.effective) > 0;
  return {
    reversalCents: -currentChargeCents,
    newCharge,
    deltaCents: newCharge.rounded - currentChargeCents,
    direction: earlier ? "EARLIER" : "LATER",
    requiredAttestation: earlier ? "NO_KNOWN_LOSS" : "INSURED_AGREES",
  };
}

/** One refund rule for everything (TECH_SPEC F4). */
export function refundToIssue(balanceCents: number, pendingRefundCents: number): number {
  return Math.max(0, -balanceCents - pendingRefundCents);
}

export type RefundablePayment = { id: string; amountCents: number; refundedOrPendingCents: number; createdAt: number };

/** Newest payment first, each capped at what is still refundable. */
export function allocateRefund(amount: number, payments: RefundablePayment[]): { paymentId: string; cents: number }[] {
  const out: { paymentId: string; cents: number }[] = [];
  let left = amount;
  for (const p of [...payments].sort((a, b) => b.createdAt - a.createdAt)) {
    if (left <= 0) break;
    const room = p.amountCents - p.refundedOrPendingCents;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    out.push({ paymentId: p.id, cents: take });
    left -= take;
  }
  if (left > 0) throw new Error(`Refund of ${amount} exceeds refundable payments by ${left}`);
  return out;
}
