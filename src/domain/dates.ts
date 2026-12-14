// Calendar-date math with NO JS Date objects (TECH_SPEC T3, BUSINESS_SPEC 1.2).
// Effective dates are "YYYY-MM-DD" strings; day math uses epoch-day integers,
// so the server's time zone can never change an amount.

export type CalDate = string & { readonly __brand: "CalDate" };

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function split(d: string): [number, number, number] {
  const m = RE.exec(d);
  if (!m) throw new Error(`Invalid date "${d}" (expected YYYY-MM-DD)`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

// Howard Hinnant's days_from_civil: integer-only, proleptic Gregorian.
function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z: number): [number, number, number] {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [y + (m <= 2 ? 1 : 0), m, d];
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function parseCalDate(s: string): CalDate {
  const [y, m, d] = split(s);
  const back = fromEpochDay(daysFromCivil(y, m, d));
  if (back !== s) throw new Error(`Invalid calendar date "${s}"`);
  return s as CalDate;
}

export function toEpochDay(d: CalDate | string): number {
  const [y, m, day] = split(d);
  return daysFromCivil(y, m, day);
}

export function fromEpochDay(n: number): CalDate {
  const [y, m, d] = civilFromDays(n);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}` as CalDate;
}

/** Days covered from a (inclusive, 12:01 AM) to b (exclusive). */
export function daysBetween(a: CalDate | string, b: CalDate | string): number {
  return toEpochDay(b) - toEpochDay(a);
}

export function addDays(d: CalDate | string, n: number): CalDate {
  return fromEpochDay(toEpochDay(d) + n);
}

/** Same month/day next year; Feb 29 -> Mar 1 (DECISIONS 2026-12-15). */
export function addOneYear(d: CalDate | string): CalDate {
  const [y, m, day] = split(d);
  if (m === 2 && day === 29) return `${pad(y + 1, 4)}-03-01` as CalDate;
  return `${pad(y + 1, 4)}-${pad(m)}-${pad(day)}` as CalDate;
}

/** The only function that reads an instant; `now` is injected. */
export function todayIn(tz: string, now: Date): CalDate {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return s as CalDate;
}

export function formatCalDate(d: CalDate | string): string {
  const [y, m, day] = split(d);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${day}, ${y}`;
}

// Primary IANA zone per state (BUSINESS_SPEC 1.5 C2).
export const STATE_TZ: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles",
  CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis",
  IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago",
  OH: "America/New_York", OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver",
  VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York", WI: "America/Chicago",
  WY: "America/Denver",
};

export function tzAbbrev(tz: string): string {
  const map: Record<string, string> = {
    "America/Los_Angeles": "PT", "America/Denver": "MT", "America/Phoenix": "MT", "America/Boise": "MT", "America/Chicago": "CT",
    "America/New_York": "ET", "America/Detroit": "ET", "America/Indiana/Indianapolis": "ET", "America/Anchorage": "AKT", "Pacific/Honolulu": "HT",
  };
  return map[tz] ?? tz;
}
