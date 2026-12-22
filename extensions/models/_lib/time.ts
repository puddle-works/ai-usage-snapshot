/**
 * Dates, periods and how they are written.
 *
 * @module
 */

/** One hour, in milliseconds. */
export const HOUR = 3_600_000;
/** One day, in milliseconds. */
export const DAY = 24 * HOUR;

/** An allowance's period: a fixed length, or calendar months. */
export type Period = { ms: number } | { months: number };

/** Reads `5h`, `7d`, `2w`, `day`, `week` or `month`; null for anything else. */
export function parsePeriod(text: string): Period | null {
  if (text === "month") return { months: 1 };
  if (text === "week") return { ms: 7 * DAY };
  if (text === "day") return { ms: DAY };
  const m = /^([1-9]\d{0,3})([hdw])$/.exec(text);
  if (!m) return null;
  const unit = { h: HOUR, d: DAY, w: 7 * DAY }[m[2] as "h" | "d" | "w"];
  return { ms: Number(m[1]) * unit };
}

/** `date` moved by whole months, on the last day of a month too short for it. */
function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(date.getUTCDate(), last));
  return d;
}

/** How long the period that ends at `resetsAt` is, in milliseconds. */
export function periodLength(period: Period, resetsAt: string): number {
  if ("ms" in period) return period.ms;
  const end = new Date(resetsAt);
  return end.getTime() - addMonths(end, -period.months).getTime();
}

/** The first reset after `now`, whole periods before or after the date given. */
export function nextReset(anchor: string, period: Period, now: Date): string {
  return periodAt(anchor, period, now).resetsAt;
}

/** The period `now` is in: its end, and its length from the reset before it. */
export function periodAt(
  anchor: string,
  period: Period,
  now: Date,
): { resetsAt: string; lengthMs: number } {
  const start = new Date(anchor);
  const gap = now.getTime() - start.getTime();
  if ("ms" in period) {
    const steps = Math.floor(gap / period.ms) + 1;
    return {
      resetsAt: new Date(start.getTime() + steps * period.ms).toISOString(),
      lengthMs: period.ms,
    };
  }
  // Start a little early, then step from the date given, so the 31st stays so.
  let k = Math.floor(gap / (31 * DAY)) - 2;
  while (addMonths(start, k) <= now) k++;
  const end = addMonths(start, k);
  return {
    resetsAt: end.toISOString(),
    lengthMs: end.getTime() - addMonths(start, k - 1).getTime(),
  };
}

/** An ISO date or date and time as an ISO instant in UTC; null if it isn't one. */
export function isoInstant(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m =
    /^(\d{4})-(\d\d)-(\d\d)(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/
      .exec(value);
  if (!m) return null;
  // Date.parse takes 31 February as 3 March.
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (day.getUTCDate() !== Number(m[3])) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** `2026-12-26 09:00 UTC` */
export function minute(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** `3 hours`: whole units, rounded down, the largest that gives at least two. */
export function duration(ms: number): string {
  const units: [string, number][] = [
    ["day", DAY],
    ["hour", HOUR],
    ["minute", 60_000],
  ];
  for (const [name, size] of units) {
    const n = Math.floor(ms / size);
    if (n >= 2) return `${n} ${name}s`;
  }
  return ms >= 60_000 ? "1 minute" : "less than a minute";
}
