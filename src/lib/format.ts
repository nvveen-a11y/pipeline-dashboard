import { TZ } from './time';

const intFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 });
const decFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });
const eurFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0, minimumFractionDigits: 0 });
const eurFmt2 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function fmtInt(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? '–' : intFmt.format(n);
}

export function fmtDec(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? '–' : decFmt.format(n);
}

/** "€ 1.234" (whole euros) or with cents when `precise`. */
export function fmtEur(n: number | null | undefined, precise = false): string {
  if (n == null || Number.isNaN(n)) return '–';
  return `€ ${(precise ? eurFmt2 : eurFmt).format(n)}`;
}

/** Ratio 0.125 → "12,5 %". */
export function fmtPct(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return '–';
  return `${decFmt.format(ratio * 100)} %`;
}

const dtParts = new Intl.DateTimeFormat('nl-NL', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const yearFmt = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, year: 'numeric' });

function parts(d: Date) {
  const o: Record<string, string> = {};
  for (const p of dtParts.formatToParts(d)) o[p.type] = p.value.replace(/\.$/, '');
  return o;
}

/** "ma 1 dec 14:00" (year added when not the current year). */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const p = parts(d);
  const y = yearFmt.format(d) !== yearFmt.format(new Date()) ? ` ${yearFmt.format(d)}` : '';
  return `${p.weekday} ${p.day} ${p.month}${y} ${p.hour}:${p.minute}`;
}

/** "ma 1 dec" for an ISO timestamp or a 'YYYY-MM-DD' date. */
export function fmtDate(value: string | null | undefined): string {
  if (!value) return '–';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  const p = parts(d);
  const y = yearFmt.format(d) !== yearFmt.format(new Date()) ? ` ${yearFmt.format(d)}` : '';
  return `${p.weekday} ${p.day} ${p.month}${y}`;
}

/** Short day label for chart axes: "1 dec". */
export function fmtDayShort(day: string): string {
  const p = parts(new Date(`${day}T12:00:00Z`));
  return `${p.day} ${p.month}`;
}

/** 204 → "3:24", 3720 → "1 u 2 min". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds == null) return '–';
  const s = Math.max(0, Math.round(seconds));
  if (s >= 3600) return `${Math.floor(s / 3600)} u ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Accepts "1.234,50", "1234,5" or "1234.5". Returns null when not a number. */
export function parseNumber(input: string): number | null {
  const t = input.trim().replace(/[€\s]/g, '');
  if (!t) return null;
  const normalised = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const n = Number(normalised);
  return Number.isFinite(n) ? n : null;
}

/** Number shown in an editable input, nl-style decimal comma, no thousands dots. */
export function toInputNumber(n: number | null | undefined): string {
  if (n == null) return '';
  return String(n).replace('.', ',');
}

const monthFmt = new Intl.DateTimeFormat('nl-NL', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** '2026-12' → "december 2026". */
export function fmtMonth(key: string): string {
  return monthFmt.format(new Date(`${key}-15T12:00:00Z`));
}

/** Plain nl number for CSV: no thousands separator, decimal comma. */
export function csvNumber(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '';
  return String(Math.round(n * 100) / 100).replace('.', ',');
}
