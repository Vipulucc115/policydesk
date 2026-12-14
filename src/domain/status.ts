import { daysBetween } from "./dates";
import { formatUSD } from "./money";

export type StoredStatus = "DRAFT" | "PAYMENT_PENDING" | "BOUND" | "CANCELLED";
export type DisplayStatus = "Draft" | "Payment pending" | "Issued" | "Active" | "Cancelled" | "Expired";

/** BUSINESS_SPEC 1.6: three stored states, three calculated from dates in the policy time zone. */
export function displayStatus(
  p: { status: StoredStatus; startDate: string; endDate: string; cancelEffectiveDate: string | null },
  today: string,
): { label: DisplayStatus; cancelsOn?: string } {
  if (p.status === "DRAFT") return { label: "Draft" };
  if (p.status === "PAYMENT_PENDING") return { label: "Payment pending" };
  if (p.status === "CANCELLED" && p.cancelEffectiveDate) {
    if (daysBetween(today, p.cancelEffectiveDate) > 0) {
      const base = daysBetween(today, p.startDate) > 0 ? "Issued" : "Active";
      return { label: base, cancelsOn: p.cancelEffectiveDate };
    }
    return { label: "Cancelled" };
  }
  if (daysBetween(today, p.startDate) > 0) return { label: "Issued" };
  if (daysBetween(today, p.endDate) > 0) return { label: "Active" };
  return { label: "Expired" };
}

export function billingStatus(balance: number, opts: { processing: boolean; lastFailed: boolean; pendingRefundCents: number }) {
  if (opts.lastFailed && balance > 0) return { label: "Payment failed", tone: "red" as const };
  if (opts.processing) return { label: "Payment processing", tone: "amber" as const };
  if (opts.pendingRefundCents > 0) return { label: `Refund pending ${formatUSD(opts.pendingRefundCents)}`, tone: "amber" as const };
  if (balance > 0) return { label: `Amount due ${formatUSD(balance)}`, tone: "amber" as const };
  if (balance < 0) return { label: `Credit ${formatUSD(-balance)}`, tone: "blue" as const };
  return { label: "Paid up", tone: "green" as const };
}
