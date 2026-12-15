import type { WorkHours, WorkHoursDay } from '../data/types';
import { fmtDec, fmtInt } from '../lib/format';

const FRACTION = ['', '¼', '½', '¾'];

/** Quarter hours with fractions: 8 → "8", 9.25 → "9¼", 0.5 → "½". */
export function fmtQuarter(h: number): string {
  const q = Math.round(Math.max(0, h) * 4);
  const whole = Math.floor(q / 4);
  const frac = FRACTION[q % 4];
  if (!whole && frac) return frac;
  return `${whole}${frac}`;
}

/** Totals in nl-NL decimals: 91.5 → "91,5 h". */
const hoursFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });
export function fmtHoursDec(h: number): string {
  return `${hoursFmt.format(Math.round(h * 100) / 100)} h`;
}

/** Day tile: "Hours · 9 h", "09:02 → 18:30", amber "+1 h extra"; basis in the tooltip. */
export function HoursTile({ d, loading = false }: { d: WorkHoursDay | null; loading?: boolean }) {
  const tip = d ? `${d.basis}${d.weekend ? '' : ` · span ${fmtDec(d.span_h)} h`}` : undefined;
  return (
    <div className="card kpi dp-kpi hours-tile" title={tip}>
      <h2 className="kpi-label">Hours</h2>
      <div className="kpi-value num">{loading ? '…' : d ? `${fmtQuarter(d.hours)} h` : '–'}</div>
      {d && (
        <p className="hours-span num">
          {d.first_at} → {d.last_at}
          {d.weekend && <span className="hours-weekend">Weekend</span>}
        </p>
      )}
      {d && d.extra_h > 0 && <span className="hours-extra">+{fmtQuarter(d.extra_h)} h extra</span>}
      {d && <span className="sr-only">Counted as: {d.basis}</span>}
    </div>
  );
}

/** Month summary tiles: "Hours worked · 91,5 h" and "Extra · 3,5 h over 12 days". */
export function HoursSummary({ h }: { h: WorkHours }) {
  return (
    <>
      <div className="card kpi dp-kpi">
        <h2 className="kpi-label">Hours worked</h2>
        <div className="kpi-value num">{fmtHoursDec(h.total_hours)}</div>
      </div>
      <div className="card kpi dp-kpi">
        <h2 className="kpi-label">Extra</h2>
        <div className={`kpi-value num ${h.extra_hours > 0 ? 'hours-extra-value' : ''}`}>{fmtHoursDec(h.extra_hours)}</div>
        <p className="hours-span">over {fmtInt(h.days_worked)} {h.days_worked === 1 ? 'day' : 'days'}</p>
      </div>
    </>
  );
}

/** Day table cell: "8" or "9¼ (+1¼)"; start–end on hover; weekend tag. */
export function HoursCell({ d }: { d: WorkHoursDay | undefined }) {
  if (!d) return <span className="muted">–</span>;
  return (
    <span className="hours-cell" title={`${d.first_at} – ${d.last_at} · ${d.basis}`}>
      <span className="num">{fmtQuarter(d.hours)}</span>
      {d.extra_h > 0 && <span className="hours-cell-extra num"> (+{fmtQuarter(d.extra_h)})</span>}
      {d.weekend && <span className="hours-weekend">Weekend</span>}
      <span className="sr-only">
        {' '}
        hours, {d.first_at} to {d.last_at}
      </span>
    </span>
  );
}
