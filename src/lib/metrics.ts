/** Pure calculations on rows already fetched by the data module. */
import type { DailyRow, DealsDailyRow } from '../data/types';
import { DateRange, DateStr, isWorkingDay, startOfWeek, workingDaysIn } from './time';

export interface Totals {
  dials: number;
  connects: number;
  mails_sent: number;
  voicemails: number;
  no_answers: number;
  not_interested: number;
  follow_ups: number;
  leads_worked: number;
  talk_seconds: number;
  /** Deal rows (not sales). */
  deals: number;
  /** Products sold, quantities counted. */
  sales: number;
  value_eur: number;
  commission_eur: number;
}

export const ZERO: Totals = {
  dials: 0,
  connects: 0,
  mails_sent: 0,
  voicemails: 0,
  no_answers: 0,
  not_interested: 0,
  follow_ups: 0,
  leads_worked: 0,
  talk_seconds: 0,
  deals: 0,
  sales: 0,
  value_eur: 0,
  commission_eur: 0,
};

const DAILY_KEYS = [
  'dials',
  'connects',
  'mails_sent',
  'voicemails',
  'no_answers',
  'not_interested',
  'follow_ups',
  'leads_worked',
  'talk_seconds',
] as const;

const inRange = (day: DateStr, r: DateRange) => day >= r.from && day <= r.to;

export function totals(
  daily: DailyRow[],
  deals: DealsDailyRow[],
  range: DateRange,
  dayFilter: (d: DateStr) => boolean = () => true,
): Totals {
  const t = { ...ZERO };
  for (const r of daily) {
    if (!inRange(r.day, range) || !dayFilter(r.day)) continue;
    for (const k of DAILY_KEYS) t[k] += Number(r[k] ?? 0);
  }
  for (const r of deals) {
    if (!inRange(r.day, range) || !dayFilter(r.day)) continue;
    t.deals += Number(r.deals ?? 0);
    t.sales += Number(r.sales ?? 0);
    t.value_eur += Number(r.value_eur ?? 0);
    t.commission_eur += Number(r.commission_eur ?? 0);
  }
  return t;
}

export interface Averages {
  /** False until there are at least 5 working days with data in the window. */
  ready: boolean;
  perDay: Totals;
}

/**
 * Average per working day over `window`. Counts working days from the first day
 * with data, so a new user is not averaged against weeks before they started.
 */
export function workingDayAverages(daily: DailyRow[], deals: DealsDailyRow[], window: DateRange): Averages {
  const dataDays = [...new Set(daily.filter((r) => inRange(r.day, window) && isWorkingDay(r.day)).map((r) => r.day))].sort();
  if (dataDays.length < 5) return { ready: false, perDay: { ...ZERO } };
  const denom = workingDaysIn({ from: dataDays[0], to: window.to }).length;
  const sum = totals(daily, deals, window, isWorkingDay);
  const perDay = { ...ZERO };
  for (const k of Object.keys(sum) as (keyof Totals)[]) perDay[k] = sum[k] / denom;
  return { ready: true, perDay };
}

export function dailySeries(daily: DailyRow[], days: DateStr[]): { day: DateStr; dials: number; connects: number }[] {
  const map = new Map(days.map((d) => [d, { day: d, dials: 0, connects: 0 }]));
  for (const r of daily) {
    const p = map.get(r.day);
    if (!p) continue;
    p.dials += Number(r.dials ?? 0);
    p.connects += Number(r.connects ?? 0);
  }
  return days.map((d) => map.get(d)!);
}

export interface WeekOutcomes {
  week: DateStr;
  voicemail: number;
  no_answer: number;
  mails: number;
  not_interested: number;
  won: number;
}

export function weeklyOutcomes(daily: DailyRow[], deals: DealsDailyRow[], range: DateRange): WeekOutcomes[] {
  const map = new Map<DateStr, WeekOutcomes>();
  const get = (day: DateStr) => {
    const w = startOfWeek(day);
    let o = map.get(w);
    if (!o) {
      o = { week: w, voicemail: 0, no_answer: 0, mails: 0, not_interested: 0, won: 0 };
      map.set(w, o);
    }
    return o;
  };
  for (const r of daily) {
    if (!inRange(r.day, range)) continue;
    const o = get(r.day);
    o.voicemail += Number(r.voicemails ?? 0);
    o.no_answer += Number(r.no_answers ?? 0);
    o.mails += Number(r.mails_sent ?? 0);
    o.not_interested += Number(r.not_interested ?? 0);
  }
  for (const r of deals) {
    if (!inRange(r.day, range)) continue;
    get(r.day).won += Number(r.sales ?? 0);
  }
  return [...map.values()].sort((a, b) => a.week.localeCompare(b.week));
}

export type GoalStatus = 'good' | 'warn' | 'bad';

/** Compares progress with where you should be by now (pro rata over working days). */
export function goalStatus(value: number, target: number, fraction: number): GoalStatus {
  const expected = target * fraction;
  if (expected <= 0) return 'good';
  const r = value / expected;
  return r >= 1 ? 'good' : r >= 0.5 ? 'warn' : 'bad';
}
