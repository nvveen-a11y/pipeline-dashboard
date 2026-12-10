/**
 * Calendar helpers. Everything "today / this week / this month" is Europe/Amsterdam.
 * Calendar dates are plain 'YYYY-MM-DD' strings; arithmetic on them is done in UTC
 * so it never shifts with the browser's own time zone.
 */
export const TZ = 'Europe/Amsterdam';
export type DateStr = string;

export interface DateRange {
  from: DateStr; // inclusive
  to: DateStr; // inclusive
}

const ymdFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** Calendar date in Amsterdam for an instant. */
export function amsDate(d: Date = new Date()): DateStr {
  return ymdFmt.format(d);
}

function amsParts(d: Date): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of partsFmt.formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out;
}

/** Hour of day (0-23) in Amsterdam for an instant. */
export function amsHour(d: Date): number {
  return amsParts(d).hour % 24;
}

/** Minutes since midnight in Amsterdam for an instant (14:30 → 870). */
export function amsMinutes(d: Date): number {
  const p = amsParts(d);
  return (p.hour % 24) * 60 + p.minute;
}

/** Amsterdam UTC offset (ms) at a given instant. */
function offsetMs(d: Date): number {
  const p = amsParts(d);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** The instant at which the given Amsterdam calendar day starts. */
export function startOfDayInstant(day: DateStr): Date {
  const [y, m, dd] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, dd);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t)); // second pass settles DST edges
  return new Date(t);
}

/** [start, end) instants (ISO) covering an inclusive date range in Amsterdam. */
export function rangeInstants(r: DateRange): { fromIso: string; toIso: string } {
  return {
    fromIso: startOfDayInstant(r.from).toISOString(),
    toIso: startOfDayInstant(addDays(r.to, 1)).toISOString(),
  };
}

function toUtc(day: DateStr): Date {
  return new Date(`${day}T00:00:00Z`);
}

function fromUtc(d: Date): DateStr {
  return d.toISOString().slice(0, 10);
}

export function addDays(day: DateStr, n: number): DateStr {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(day: DateStr): number {
  return (toUtc(day).getUTCDay() + 6) % 7;
}

export function isWorkingDay(day: DateStr): boolean {
  return weekday(day) < 5;
}

export function startOfWeek(day: DateStr): DateStr {
  return addDays(day, -weekday(day));
}

export function startOfMonth(day: DateStr): DateStr {
  return `${day.slice(0, 8)}01`;
}

export function endOfMonth(day: DateStr): DateStr {
  const d = toUtc(startOfMonth(day));
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return fromUtc(d);
}

export function daysIn(r: DateRange): DateStr[] {
  const out: DateStr[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function workingDaysIn(r: DateRange): DateStr[] {
  return daysIn(r).filter(isWorkingDay);
}

/** The last n working days up to and including `today` (if it is one). */
export function lastWorkingDays(today: DateStr, n: number): DateStr[] {
  const out: DateStr[] = [];
  for (let d = today; out.length < n; d = addDays(d, -1)) {
    if (isWorkingDay(d)) out.unshift(d);
  }
  return out;
}

export function minDate(...days: DateStr[]): DateStr {
  return days.reduce((a, b) => (a < b ? a : b));
}

// ---- Periods -------------------------------------------------------------

export type PeriodKey = 'today' | 'week' | 'month' | 'last30';

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last30', label: 'Last 30 days' },
];

export function periodLabel(p: PeriodKey): string {
  return PERIODS.find((x) => x.key === p)?.label ?? p;
}

export function periodRange(p: PeriodKey, today: DateStr = amsDate()): DateRange {
  switch (p) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: startOfWeek(today), to: today };
    case 'month':
      return { from: startOfMonth(today), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
  }
}

/** Which goal row applies to a period. "Last 30 days" uses the monthly goal. */
export function goalPeriodFor(p: PeriodKey): 'day' | 'week' | 'month' {
  return p === 'today' ? 'day' : p === 'week' ? 'week' : 'month';
}

/**
 * Share of the period's goal you should have reached by today, counted in
 * working days (today counts as a full day). Used to judge "on target".
 */
export function expectedFraction(p: PeriodKey, today: DateStr = amsDate()): number {
  if (p === 'today' || p === 'last30') return 1;
  const full: DateRange =
    p === 'week'
      ? { from: startOfWeek(today), to: addDays(startOfWeek(today), 6) }
      : { from: startOfMonth(today), to: endOfMonth(today) };
  const total = workingDaysIn(full).length;
  const done = workingDaysIn({ from: full.from, to: today }).length;
  return total === 0 ? 1 : done / total;
}

/** The four full Monday–Sunday weeks before the current week. */
export function last4FullWeeks(today: DateStr = amsDate()): DateRange {
  const thisMonday = startOfWeek(today);
  return { from: addDays(thisMonday, -28), to: addDays(thisMonday, -1) };
}

// ---- Local Amsterdam date/time <-> instants (for form inputs) ----------------

/** "2026-12-01" + "14:30" in Amsterdam → ISO instant. */
export function amsLocalToIso(day: DateStr, time: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t).toISOString();
}

/** ISO instant → { date: 'YYYY-MM-DD', time: 'HH:MM' } in Amsterdam. */
export function isoToAmsLocal(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const p = amsParts(d);
  return { date: amsDate(d), time: `${String(p.hour % 24).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` };
}

/** 'YYYY-MM' of an Amsterdam date. */
export function monthKey(day: DateStr = amsDate()): string {
  return day.slice(0, 7);
}

export function monthRange(key: string): DateRange {
  const from = `${key}-01`;
  return { from, to: endOfMonth(from) };
}

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Whole days from today (Amsterdam) to `day`; negative when in the past. */
export function daysFromToday(day: DateStr, today: DateStr = amsDate()): number {
  return Math.round((toUtc(day).getTime() - toUtc(today).getTime()) / 86400_000);
}

/** Good morning 05:00–11:59, Good afternoon 12:00–17:59, Good evening 18:00–04:59 (Amsterdam). */
export function greetingFor(d: Date = new Date()): string {
  const h = amsHour(d);
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 18) return 'Good afternoon';
  return 'Good evening';
}
