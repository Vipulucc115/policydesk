import { describe, expect, it } from "vitest";
import { addOneYear, daysBetween, fromEpochDay, parseCalDate, toEpochDay, todayIn } from "./dates";
import { prorate } from "./money";
import { additionalPremium, quote } from "./pricing";
import { allocateRefund, cancellationReturns, planCorrection, refundToIssue } from "./rules";

describe("dates", () => {
  it("round-trips epoch days", () => {
    for (const d of ["1970-01-01", "2026-11-01", "2028-02-29", "2100-03-01"]) expect(fromEpochDay(toEpochDay(d))).toBe(d);
  });
  it("rejects impossible dates", () => expect(() => parseCalDate("2027-02-30")).toThrow());
  it("terms", () => {
    expect(daysBetween("2027-01-01", "2028-01-01")).toBe(365);
    expect(daysBetween("2027-06-01", "2028-06-01")).toBe(366);
    expect(addOneYear("2028-02-29")).toBe("2029-03-01");
    expect(daysBetween("2028-02-29", addOneYear("2028-02-29"))).toBe(366);
  });
  it("today differs by zone at the same instant", () => {
    const now = new Date("2027-03-08T06:30:00Z");
    expect(todayIn("America/Los_Angeles", now)).toBe("2027-03-07");
    expect(todayIn("America/New_York", now)).toBe("2027-03-08");
  });
});

describe("money", () => {
  it("rounds half up with integers", () => {
    expect(prorate(1, 1, 2).rounded).toBe(1);
    expect(prorate(1, 1, 3).rounded).toBe(0);
    expect(prorate(180000, 365, 365).rounded).toBe(180000);
  });
});

describe("business spec worked examples", () => {
  it("quote BASE + EXTORTION", () => expect(quote(["EXTORTION"], "2027-01-01").totalCents).toBe(225000));
  it("additional premium", () => expect(additionalPremium(35000, "2027-03-15", "2028-01-01", 365).rounded).toBe(28000));
  it("correction earlier +$6.71", () => {
    const p = planCorrection({ rateCents: 35000, effective: "2027-03-15" }, 28000, "2027-03-08", { start: "2027-01-01", end: "2028-01-01", termDays: 365 });
    expect(p.newCharge.rounded).toBe(28671);
    expect(p.deltaCents).toBe(671);
    expect(p.requiredAttestation).toBe("NO_KNOWN_LOSS");
  });
  it("seed correction +$6.72 and later −$13.43", () => {
    const pol = { start: "2026-11-01", end: "2027-11-01", termDays: 365 };
    expect(additionalPremium(35000, "2026-11-23", pol.end, 365).rounded).toBe(32890);
    const a = planCorrection({ rateCents: 35000, effective: "2026-11-23" }, 32890, "2026-11-16", pol);
    expect(a.deltaCents).toBe(672);
    const b = planCorrection({ rateCents: 35000, effective: "2026-11-16" }, 33562, "2026-11-30", pol);
    expect(b.deltaCents).toBe(-1343);
    expect(b.requiredAttestation).toBe("INSURED_AGREES");
  });
  it("cancellation returns $1,285.48", () => {
    const r = cancellationReturns(
      [
        { id: "b", code: "BASE", rateCents: 180000, effective: "2027-01-01", chargedCents: 180000 },
        { id: "e", code: "EXTORTION", rateCents: 40000, effective: "2027-01-01", chargedCents: 40000 },
        { id: "s", code: "SOCIAL_ENG", rateCents: 35000, effective: "2027-03-15", chargedCents: 28000 },
      ],
      "2027-07-01",
      365,
    );
    expect(r.map((x) => x.returned)).toEqual([90740, 20164, 17644]);
    expect(r.reduce((s, x) => s + x.returned, 0)).toBe(128548);
    for (const x of r) expect(x.earned.rounded + x.returned).toBe(x.charged);
  });
  it("netting and allocation", () => {
    expect(refundToIssue(28000 - 128548, 0)).toBe(100548);
    expect(refundToIssue(500, 0)).toBe(0);
    expect(
      allocateRefund(128548, [
        { id: "jan", amountCents: 225000, refundedOrPendingCents: 0, createdAt: 1 },
        { id: "mar", amountCents: 28000, refundedOrPendingCents: 0, createdAt: 2 },
      ]),
    ).toEqual([
      { paymentId: "mar", cents: 28000 },
      { paymentId: "jan", cents: 100548 },
    ]);
  });
});
