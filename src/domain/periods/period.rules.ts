import { Period, PeriodOverride, PeriodRange } from './period.types';

/**
 * Calendar semantics (skill D9):
 * - 1M = 1st of the current calendar month (local midnight) → now.
 * - 3M/6M/9M = 1st of the month 2/5/8 months back (i.e. current month plus
 *   the previous 2/5/8 full months), local midnight → now.
 * - 1Y = trailing 12 months, NOT calendar year: `now` minus exactly 12
 *   calendar months, same day-of-month, local midnight. When `now`'s
 *   day-of-month does not exist 12 months back (only possible when `now` is
 *   a leap-year Feb 29, since month length is otherwise stable year to
 *   year), the day clamps down to the last valid day of the target month.
 *
 * All boundaries are computed with pure year/month/day arithmetic on the
 * local-time fields of `now` (`getFullYear`/`getMonth`/`getDate`) — no
 * day-counting, no epoch math, so leap years and month-length differences
 * are handled by the JS `Date` constructor's month normalization. `to` is
 * the exact `now` passed in, never re-derived. No I/O, no `Date.now()`.
 *
 * `timeZone` is accepted for forward compatibility only (the skill names it)
 * and is currently a documented no-op: this app has no timezone-selection
 * feature, `Date` in RN/JS is already local-device-timezone, and no
 * timezone utility exists elsewhere in the codebase to lean on. Implementing
 * full IANA support would require a date library nothing else uses yet.
 */
const MONTHS_PER_PERIOD: Record<Exclude<Period, '1Y'>, number> = {
  '1M': 1,
  '3M': 3,
  '6M': 6,
  '9M': 9,
};

const MONTHS_IN_YEAR = 12;

/** R4: chip order of the period selector. */
export const PERIODS: ReadonlyArray<Period> = ['1M', '3M', '6M', '9M', '1Y'];

/**
 * R4: the selected period starts here every session (store-only state —
 * never persisted, never a setting, never audited).
 */
export const DEFAULT_PERIOD: Period = '1M';

/**
 * R4: is a row's ISO timestamp inside a period range? BOTH ends are
 * inclusive: `from` (local midnight on the 1st, or 12 months back for 1Y)
 * and `to` (the screen's injected "now"). An unparseable timestamp is never
 * inside any range.
 */
export function isWithinRange(occurredAt: string, range: PeriodRange): boolean {
  const at = Date.parse(occurredAt);
  return at >= range.from.getTime() && at <= range.to.getTime();
}

export function periodRange(period: Period, now: Date, timeZone?: string): PeriodRange {
  // `timeZone` is a documented no-op placeholder (see doc comment above);
  // the `void` keeps it from tripping the unused-parameter rule.
  // eslint-disable-next-line no-void
  void timeZone;

  if (period === '1Y') {
    const year = now.getFullYear();
    const monthIndex = now.getMonth() - MONTHS_IN_YEAR;
    const daysInTargetMonth = new Date(year, monthIndex + 1, 0).getDate();
    const day = Math.min(now.getDate(), daysInTargetMonth);
    const from = new Date(year, monthIndex, day, 0, 0, 0, 0);
    return { from, to: now };
  }

  const months = MONTHS_PER_PERIOD[period];
  const from = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1, 0, 0, 0, 0);
  return { from, to: now };
}

/** Range of an override, both ends inclusive (stored ms → Dates). */
export function overrideRange(override: PeriodOverride): PeriodRange {
  return { from: new Date(override.fromMs), to: new Date(override.toMs) };
}

/** A single calendar month (local), capped at `now` so a current month ends today. */
export function monthOverride(year: number, month: number, now: Date): PeriodOverride {
  const from = new Date(year, month, 1, 0, 0, 0, 0);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);
  const to = monthEnd.getTime() > now.getTime() ? now : monthEnd;
  return { kind: 'month', fromMs: from.getTime(), toMs: to.getTime() };
}

/** A custom From/To span: `from` at local 00:00, `to` at local 23:59:59.999. */
export function customOverride(fromDate: Date, toDate: Date): PeriodOverride {
  const from = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 0, 0, 0, 0);
  const to = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59, 999);
  return { kind: 'custom', fromMs: from.getTime(), toMs: to.getTime() };
}

/** Valid = both numbers, from ≤ to. Used when restoring persisted state. */
export function isValidOverride(o: unknown): o is PeriodOverride {
  if (typeof o !== 'object' || o === null) return false;
  const v = o as Record<string, unknown>;
  return (
    (v.kind === 'month' || v.kind === 'custom') &&
    typeof v.fromMs === 'number' &&
    typeof v.toMs === 'number' &&
    Number.isFinite(v.fromMs) &&
    Number.isFinite(v.toMs) &&
    v.fromMs <= v.toMs
  );
}
