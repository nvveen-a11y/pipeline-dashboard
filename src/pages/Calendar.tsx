import { GapMark } from '../lib/gaps';
import { AttentionFlag, ReminderText, RemindMenu, useAttention } from '../lib/attention';
import { ImportantBox, ImportantMark, useImportant } from '../lib/important';
import { KeyboardEvent as ReactKeyboardEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchCalendar, fetchLeadSales, hubspotUrl } from '../data/api';
import type { CalendarItem, CalendarKind, Sale } from '../data/types';
import { brandValues, CALENDAR_KIND_LABEL, CALENDAR_KINDS, NO_BRAND, OPP_STAGE_LABEL } from '../data/types';
import type { OppStage } from '../data/types';
import { DealDrawer } from '../components/DealDrawer';
import { Drawer } from '../components/Drawer';
import { LeadDrawerByKey } from '../components/LeadDrawerByKey';
import { PhoneLink } from '../components/Contact';
import { SaleEditor } from '../components/Sales';
import { ErrorBox, Loading } from '../components/ui';
import { errorMessage } from '../data/api';
import { useFilters } from '../lib/filters';
import { fmtEur as fmtEurBase, fmtInt, fmtTime } from '../lib/format';
import { atInstant, daySlots, fmtHm, fmtPlan, overlapsWith, ScheduleButton, typeMinutes, useSchedule } from '../lib/schedule';
import { ConfirmDialog } from '../components/ConfirmDialog';

const eur2 = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Whole euros stay whole ("€ 135"); anything with cents always shows two decimals ("€ 88,20"). */
function fmtEur(n: number | null | undefined, precise = false): string {
  if (n == null || Number.isNaN(n)) return '–';
  if (!precise || Number.isInteger(n)) return fmtEurBase(n);
  return `€ ${eur2.format(n)}`;
}
import { addDays, amsDate, amsMinutes, DateStr, endOfMonth, startOfMonth, startOfWeek, weekday } from '../lib/time';

// ---- Basics ------------------------------------------------------------------------------------

type View = 'month' | 'week' | 'day' | 'agenda';
const VIEWS: { key: View; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'week', label: 'Week' },
  { key: 'day', label: 'Day' },
  { key: 'agenda', label: 'Agenda' },
];
const REFRESH_MS = 120_000;
const HIDDEN_KEY = 'oe-pipeline.calendar.hidden';
const DAY_START = 8; // visible part of the week grid: 08:00–19:00, the rest scrolls
const DAY_END = 19;
const HOUR_PX = 52;

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const noon = (d: DateStr) => new Date(`${d}T12:00:00Z`);
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', ...o });
const monthTitle = f({ month: 'long', year: 'numeric' });
const dayLong = f({ weekday: 'long', day: 'numeric', month: 'long' });
const dayShort = f({ day: 'numeric', month: 'short' });
const wdShort = f({ weekday: 'short' });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtMonthTitle = (d: DateStr) => cap(monthTitle.format(noon(d)));
const fmtDayLong = (d: DateStr) => cap(dayLong.format(noon(d)));
const fmtDayShort = (d: DateStr) => dayShort.format(noon(d));
const fmtWd = (d: DateStr) => cap(wdShort.format(noon(d)).replace('.', ''));
const fmtRange = (a: DateStr, b: DateStr) => `${fmtDayShort(a)} – ${fmtDayShort(b)} ${b.slice(0, 4)}`;

/** Days shown by a view (the "visible range"). */
function rangeOf(view: View, date: DateStr): { from: DateStr; to: DateStr } {
  if (view === 'week') {
    const from = startOfWeek(date);
    return { from, to: addDays(from, 6) };
  }
  if (view === 'day') return { from: date, to: date };
  if (view === 'agenda') return { from: date, to: addDays(date, 29) };
  const from = startOfWeek(startOfMonth(date));
  const last = endOfMonth(date);
  return { from, to: addDays(startOfWeek(last), 6) };
}

function step(view: View, date: DateStr, dir: 1 | -1): DateStr {
  if (view === 'week') return addDays(date, 7 * dir);
  if (view === 'day') return addDays(date, dir);
  if (view === 'agenda') return addDays(date, 30 * dir);
  const [y, m] = date.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: DateStr, to: DateStr): DateStr[] {
  const out: DateStr[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const isMuted = (i: CalendarItem) => i.status === 'done' || i.status === 'cancelled';
const sortItems = (a: CalendarItem, b: CalendarItem) =>
  Number(b.all_day) - Number(a.all_day) || a.at.localeCompare(b.at) || a.lead_name.localeCompare(b.lead_name);
const itemKey = (i: CalendarItem) => `${i.kind}|${i.at}|${i.lead_key}|${i.sale_id ?? ''}|${i.title.slice(0, 20)}`;

function useNarrow(): boolean {
  const q = '(max-width: 700px)';
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

// ---- Icons -------------------------------------------------------------------------------------

const ICON_PATH: Record<CalendarKind, ReactNode> = {
  callback: (
    <path
      fill="currentColor"
      d="M3.6 1.2c.4-.2.9-.1 1.2.3l1.6 2.2c.3.4.3.9 0 1.3l-.8 1c.6 1.3 1.6 2.4 2.9 3l1-.8c.4-.3.9-.3 1.3 0l2.2 1.6c.4.3.5.8.3 1.2l-.6 1.3c-.3.6-.9.9-1.6.9C6.1 13.2 2.8 9.9 2.8 4.4c0-.7.3-1.3.9-1.6z"
    />
  ),
  next_step: <path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" d="M4 14V2.5M4 3h7.5l-1.8 2.8L11.5 8.6H4" />,
  close: (
    <g fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="3.2" width="12" height="10.6" rx="1.6" />
      <path d="M2 6.6h12M5.2 1.8v2.6M10.8 1.8v2.6" strokeLinecap="round" />
    </g>
  ),
  sale: <path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M12.2 4.2A4.6 4.6 0 1 0 12.2 11.8M2.6 7h6.6M2.6 9.2h6.6" />,
  reminder: <path fill="currentColor" d="M3.5 2h1.3v12H3.5zM5.2 2.5h7.3l-1.6 2.8 1.6 2.8H5.2z" />,
};

function KindIcon({ kind }: { kind: CalendarKind }) {
  return (
    <svg className="cal-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      {ICON_PATH[kind]}
    </svg>
  );
}

const Check = () => (
  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" focusable="false">
    <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---- One item ------------------------------------------------------------------------------------

function money(i: CalendarItem): string {
  if (i.kind === 'close') {
    const parts = [i.commission_eur != null ? fmtEur(i.commission_eur, true) : null, i.weighted_eur != null ? `weighted ${fmtEur(i.weighted_eur, true)}` : null];
    return parts.filter(Boolean).join(' · ');
  }
  if (i.kind === 'sale' && i.commission_eur != null) return fmtEur(i.commission_eur, true);
  return '';
}

function itemLabel(i: CalendarItem): string {
  const when = i.all_day ? 'all day' : fmtTime(i.at);
  const status = i.status === 'overdue' ? ', overdue' : i.status === 'done' ? ', done' : i.status === 'cancelled' ? ', cancelled' : '';
  return `${CALENDAR_KIND_LABEL[i.kind]}${status}, ${when}: ${i.lead_name}${i.title ? `, ${i.title}` : ''}${money(i) ? `, ${money(i)}` : ''}`;
}

/** Callbacks still to do can be dragged to another time in the week and day grids. */
const canMove = (i: CalendarItem) => i.kind === 'callback' && i.status !== 'done' && !i.all_day;

function Chip({
  item,
  onOpen,
  compact = false,
  style,
  onDragStart,
}: {
  item: CalendarItem;
  onOpen: (i: CalendarItem) => void;
  compact?: boolean;
  style?: React.CSSProperties;
  onDragStart?: (i: CalendarItem, e: React.DragEvent<HTMLButtonElement>) => void;
}) {
  const cls = `cal-item k-${item.kind} s-${item.status} ${item.all_day ? 'is-allday' : ''} ${isMuted(item) ? 'is-muted' : ''}`;
  const sub =
    item.kind === 'callback' ? null : item.kind === 'reminder' ? item.title || null : item.kind === 'next_step' ? item.title : item.kind === 'close' ? `${item.title} · ${money(item)}` : `${item.title} · ${money(item)}`;
  return (
    <button
      type="button"
      className={`${cls} ${onDragStart ? 'is-draggable' : ''}`}
      onClick={() => onOpen(item)}
      aria-label={itemLabel(item)}
      title={onDragStart ? `${itemLabel(item)} · drag to move` : itemLabel(item)}
      style={style}
      draggable={onDragStart ? true : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(item, e) : undefined}
    >
      <span className="cal-item-line">
        <KindIcon kind={item.kind} />
        {!item.all_day && <span className="cal-time">{fmtTime(item.at)}</span>}
        <GapMark leadKey={item.lead_key} />
        {item.kind !== 'reminder' && <AttentionFlag leadKey={item.lead_key} />}
        <ImportantMark leadKey={item.lead_key} inert />
        <span className="cal-lead">{item.lead_name}</span>
        {item.status === 'done' && <Check />}
      </span>
      {!compact && sub && <span className="cal-sub">{sub}</span>}
    </button>
  );
}

// ---- Views ------------------------------------------------------------------------------------

function MonthView({
  date,
  byDay,
  today,
  narrow,
  selected,
  onSelect,
  onOpen,
  onOpenDay,
}: {
  date: DateStr;
  byDay: Map<DateStr, CalendarItem[]>;
  today: DateStr;
  narrow: boolean;
  selected: DateStr;
  onSelect: (d: DateStr) => void;
  onOpen: (i: CalendarItem) => void;
  onOpenDay: (d: DateStr) => void;
}) {
  const { from, to } = rangeOf('month', date);
  const days = daysBetween(from, to);
  const month = date.slice(0, 7);
  const names = days.slice(0, 7).map(fmtWd);
  return (
    <div className="cal-month-wrap">
      <div className={`cal-month ${narrow ? 'is-narrow' : ''}`} role="grid" aria-label={fmtMonthTitle(date)}>
        <div className="cal-wdays" role="row">
          {names.map((n) => (
            <div key={n} role="columnheader" className="cal-wday">
              {n}
            </div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, w) => (
          <div key={w} className="cal-week-row" role="row">
            {days.slice(w * 7, w * 7 + 7).map((d) => {
              const items = byDay.get(d) ?? [];
              const out = d.slice(0, 7) !== month;
              const weekend = weekday(d) >= 5;
              const weighted = items.filter((i) => i.kind === 'close').reduce((s, i) => s + (i.weighted_eur ?? 0), 0);
              const sold = items.filter((i) => i.kind === 'sale' && i.status !== 'cancelled').reduce((s, i) => s + (i.commission_eur ?? 0), 0);
              const cls = `cal-day ${out ? 'is-out' : ''} ${weekend ? 'is-weekend' : ''} ${d === today ? 'is-today' : ''} ${narrow && d === selected ? 'is-selected' : ''}`;
              if (narrow) {
                const kinds = CALENDAR_KINDS.filter((k) => items.some((i) => i.kind === k));
                return (
                  <button
                    key={d}
                    type="button"
                    role="gridcell"
                    className={cls}
                    onClick={() => onSelect(d)}
                    aria-label={`${fmtDayLong(d)}: ${items.length ? `${items.length} items` : 'nothing planned'}`}
                    aria-pressed={d === selected}
                  >
                    <span className="cal-num">{Number(d.slice(8))}</span>
                    <span className="cal-dots" aria-hidden="true">
                      {kinds.map((k) => (
                        <i key={k} className={`k-${k}`} />
                      ))}
                    </span>
                  </button>
                );
              }
              const allDay = items.filter((i) => i.all_day);
              const timed = items.filter((i) => !i.all_day);
              const shown = [...allDay, ...timed].slice(0, 3);
              const more = items.length - shown.length;
              return (
                <div key={d} role="gridcell" className={cls} aria-label={fmtDayLong(d)}>
                  <div className="cal-day-head">
                    <button type="button" className="cal-num" onClick={() => onOpenDay(d)} aria-label={`Open ${fmtDayLong(d)}${items.length ? `, ${items.length} items` : ''}`}>
                      {Number(d.slice(8))}
                    </button>
                    {(weighted > 0 || sold > 0) && (
                      <span className="cal-day-sum" title="Expected-close weighted commission · sales commission">
                        {weighted > 0 && <span className="k-close-text">{fmtEur(weighted)}</span>}
                        {sold > 0 && <span className="k-sale-text">{fmtEur(sold)}</span>}
                      </span>
                    )}
                  </div>
                  <div className="cal-day-items">
                    {shown.map((i) => (
                      <Chip key={itemKey(i)} item={i} onOpen={onOpen} compact />
                    ))}
                    {more > 0 && (
                      <button type="button" className="cal-more" onClick={() => onOpenDay(d)}>
                        +{more} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {narrow && (
        <section className="cal-day-list" aria-label={fmtDayLong(selected)}>
          <h2>{fmtDayLong(selected)}</h2>
          <DayList items={byDay.get(selected) ?? []} onOpen={onOpen} empty="Nothing planned this day" />
        </section>
      )}
    </div>
  );
}

function DayList({ items, onOpen, empty }: { items: CalendarItem[]; onOpen: (i: CalendarItem) => void; empty: string }) {
  const { map } = useImportant();
  if (!items.length) return <p className="cal-empty">{empty}</p>;
  return (
    <ul className="cal-list">
      {items.map((i) => {
        const note = map.get(i.lead_key);
        return (
          <li key={itemKey(i)}>
            <Chip item={i} onOpen={onOpen} />
            {note && (
              <p className="cal-imp-note">
                <ImportantMark leadKey={i.lead_key} />
                <span>{note.note}</span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AgendaView({ from, byDay, onOpen, today }: { from: DateStr; byDay: Map<DateStr, CalendarItem[]>; onOpen: (i: CalendarItem) => void; today: DateStr }) {
  const days = daysBetween(from, addDays(from, 29)).filter((d) => (byDay.get(d) ?? []).length);
  if (!days.length) return <p className="cal-empty cal-empty-big">Nothing planned in these 30 days</p>;
  return (
    <div className="cal-agenda">
      {days.map((d) => (
        <section key={d} className={`cal-agenda-day ${d === today ? 'is-today' : ''}`}>
          <h2>
            {fmtDayLong(d)}
            {d === today && <span className="cal-today-tag">Today</span>}
          </h2>
          <DayList items={byDay.get(d) ?? []} onOpen={onOpen} empty="" />
        </section>
      ))}
    </div>
  );
}

/** Places timed items in columns so overlapping ones sit side by side. */
function layout(items: CalendarItem[]): { item: CalendarItem; top: number; col: number; cols: number }[] {
  const timed = items
    .map((item) => ({ item, start: amsMinutes(new Date(item.at)) }))
    .sort((a, b) => a.start - b.start);
  const out: { item: CalendarItem; top: number; col: number; cols: number }[] = [];
  let cluster: { item: CalendarItem; start: number; col: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) out.push({ item: c.item, top: c.start, col: c.col, cols });
    cluster = [];
  };
  for (const t of timed) {
    if (t.start >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const used = new Set(cluster.filter((c) => c.start + 30 > t.start).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ ...t, col });
    clusterEnd = Math.max(clusterEnd, t.start + 30);
  }
  flush();
  return out;
}

const slotAt = (e: { clientY: number }, col: HTMLElement, offset = 0) => {
  const r = col.getBoundingClientRect();
  const m = Math.round((((e.clientY - offset - r.top) / HOUR_PX) * 60) / 15) * 15;
  return Math.max(0, Math.min(23 * 60 + 45, m));
};

/** Week (7 columns) or day (1 column) grid. Click an empty slot to plan a callback there; drag a callback to move it. */
function WeekView({
  days,
  byDay,
  today,
  onOpen,
  onOpenDay,
  onSlot,
  onMove,
}: {
  days: DateStr[];
  byDay: Map<DateStr, CalendarItem[]>;
  today: DateStr;
  onOpen: (i: CalendarItem) => void;
  onOpenDay: (d: DateStr) => void;
  onSlot: (d: DateStr, min: number) => void;
  onMove: (i: CalendarItem, d: DateStr, min: number) => void;
}) {
  const from = days[0];
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ item: CalendarItem; offset: number } | null>(null);
  const [ghost, setGhost] = useState<{ day: DateStr; min: number; drop: boolean } | null>(null);
  const startDrag = (item: CalendarItem, e: React.DragEvent<HTMLButtonElement>) => {
    drag.current = { item, offset: e.clientY - e.currentTarget.getBoundingClientRect().top };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.lead_name);
  };
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = DAY_START * HOUR_PX - 12;
  }, [from]);
  const [nowMin, setNowMin] = useState(() => amsMinutes(new Date()));
  useEffect(() => {
    const t = setInterval(() => setNowMin(amsMinutes(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);
  const hasAllDay = days.some((d) => (byDay.get(d) ?? []).some((i) => i.all_day));
  return (
    <div className={`cal-weekview ${days.length === 1 ? 'is-day' : ''}`}>
      <div className="cal-wk-head">
        <div className="cal-wk-gutter" />
        {days.map((d) => (
          <button key={d} type="button" className={`cal-wk-day ${d === today ? 'is-today' : ''} ${weekday(d) >= 5 ? 'is-weekend' : ''}`} onClick={() => onOpenDay(d)} aria-label={`Open ${fmtDayLong(d)}`}>
            <span>{fmtWd(d)}</span> <strong>{Number(d.slice(8))}</strong>
          </button>
        ))}
      </div>
      <div className="cal-wk-allday">
        <div className="cal-wk-gutter">{hasAllDay ? 'All day' : ''}</div>
        {days.map((d) => (
          <div key={d} className={`cal-wk-allcell ${weekday(d) >= 5 ? 'is-weekend' : ''}`}>
            {(byDay.get(d) ?? [])
              .filter((i) => i.all_day)
              .map((i) => (
                <Chip key={itemKey(i)} item={i} onOpen={onOpen} compact />
              ))}
          </div>
        ))}
      </div>
      <div className="cal-wk-scroll" ref={scroller} style={{ maxHeight: (DAY_END - DAY_START) * HOUR_PX + 8 }}>
        <div className="cal-wk-grid" style={{ height: 24 * HOUR_PX }}>
          <div className="cal-wk-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="cal-wk-hour" style={{ top: h * HOUR_PX }}>
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((d) => (
            <div
              key={d}
              className={`cal-wk-col ${weekday(d) >= 5 ? 'is-weekend' : ''} ${d === today ? 'is-today' : ''}`}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('.cal-item')) return;
                onSlot(d, Math.floor(slotAt(e, e.currentTarget, 7) / 15) * 15);
              }}
              onMouseMove={(e) => {
                if (drag.current) return;
                if ((e.target as HTMLElement).closest('.cal-item')) return setGhost(null);
                const m = Math.floor(slotAt(e, e.currentTarget, 7) / 15) * 15;
                if (!ghost || ghost.day !== d || ghost.min !== m) setGhost({ day: d, min: m, drop: false });
              }}
              onMouseLeave={() => !drag.current && setGhost(null)}
              onDragOver={(e) => {
                if (!drag.current) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const m = slotAt(e, e.currentTarget, drag.current.offset);
                if (!ghost || ghost.day !== d || ghost.min !== m) setGhost({ day: d, min: m, drop: true });
              }}
              onDrop={(e) => {
                if (!drag.current) return;
                e.preventDefault();
                const { item, offset } = drag.current;
                drag.current = null;
                setGhost(null);
                onMove(item, d, slotAt(e, e.currentTarget, offset));
              }}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className={`cal-wk-line ${h < DAY_START || h >= DAY_END ? 'is-off' : ''}`} style={{ top: h * HOUR_PX }} />
              ))}
              {d === today && <div className="cal-now" style={{ top: (nowMin / 60) * HOUR_PX }} aria-hidden="true" />}
              {ghost?.day === d && (
                <div className={`cal-slot-ghost ${ghost.drop ? 'is-drop' : ''}`} style={{ top: (ghost.min / 60) * HOUR_PX, height: HOUR_PX / 4 }} aria-hidden="true">
                  {ghost.drop ? `Move to ${fmtHm(ghost.min)}` : `+ ${fmtHm(ghost.min)}`}
                </div>
              )}
              {layout((byDay.get(d) ?? []).filter((i) => !i.all_day)).map(({ item, top, col, cols }) => (
                <Chip
                  key={itemKey(item)}
                  item={item}
                  onOpen={onOpen}
                  compact
                  onDragStart={canMove(item) ? startDrag : undefined}
                  style={{ position: 'absolute', top: (top / 60) * HOUR_PX, height: HOUR_PX / 2 - 2, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- Drawers -----------------------------------------------------------------------------------

const STATUS_TEXT: Record<string, string> = {
  planned: 'Planned',
  overdue: 'Overdue',
  done: 'Done',
  confirmed: 'Confirmed',
  in_progress: 'In progress',
  pending: 'Pending',
  cancelled: 'Cancelled',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="cal-dl-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ItemDrawer({
  item,
  onClose,
  onBack,
  onOpenDeal,
  onOpenSale,
  onOpenLead,
}: {
  item: CalendarItem;
  onClose: () => void;
  onBack?: () => void;
  onOpenDeal: (i: CalendarItem) => void;
  onOpenSale: (i: CalendarItem) => void;
  onOpenLead: (i: CalendarItem) => void;
}) {
  const hs = hubspotUrl(item.hubspot_record_id);
  const isDeal = item.kind === 'next_step' || item.kind === 'close';
  const { map, clear } = useImportant();
  const note = map.get(item.lead_key);
  return (
    <Drawer labelledBy="cal-item-title" onClose={onClose}>
      {(closeRef) => (
        <div className="cal-drawer">
          <div className="drawer-head">
            <div>
              <p className={`eyebrow cal-eyebrow k-${item.kind}-text`}>
                <KindIcon kind={item.kind} /> {CALENDAR_KIND_LABEL[item.kind]}
              </p>
              <h2 id="cal-item-title">{item.lead_name}</h2>
            </div>
            <span className="cal-drawer-actions">
              {onBack && (
                <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
                  ‹ Day
                </button>
              )}
              <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose}>
                Close
              </button>
            </span>
          </div>
          {note && <ImportantBox note={note} onHandled={() => void clear(note)} />}
          <dl className="cal-dl">
            <Row label="When">
              {fmtDayLong(item.day)}
              {item.all_day ? ' · all day' : ` · ${fmtTime(item.at)}`}
            </Row>
            {item.title && (
              <Row label={item.kind === 'callback' ? 'Note' : item.kind === 'next_step' ? 'Next step' : item.kind === 'reminder' ? 'Reason' : 'Products'}>
                <span className="cal-pre">{item.title}</span>
              </Row>
            )}
            <Row label="Status">
              <span className={`cal-status s-${item.status}`}>{STATUS_TEXT[item.status] ?? item.status}</span>
            </Row>
            {item.stage && (
              <Row label="Stage">
                {OPP_STAGE_LABEL[item.stage as OppStage] ?? item.stage}
                {item.probability != null && ` · ${fmtInt(item.probability)} % chance`}
              </Row>
            )}
            {item.commission_eur != null && (
              <Row label="Commission">
                <span className={item.status === 'cancelled' ? 'cal-struck' : 'money'}>{fmtEur(item.commission_eur, true)}</span>
                {item.weighted_eur != null && <span className="muted"> · weighted {fmtEur(item.weighted_eur, true)}</span>}
              </Row>
            )}
            {item.brand && <Row label="Brand">{item.brand}</Row>}
            <Row label="Phone">{item.phone ? <PhoneLink phone={item.phone} name={item.lead_name} /> : <span className="muted">Not known</span>}</Row>
          </dl>
          {item.kind === 'reminder' && <ReminderActions item={item} onDone={onClose} />}
          <div className="cal-drawer-buttons">
            {hs && (
              <a className="btn" href={hs} target="_blank" rel="noopener noreferrer">
                HubSpot
              </a>
            )}
            {isDeal && (
              <button type="button" className="btn btn-primary" onClick={() => onOpenDeal(item)}>
                Open deal
              </button>
            )}
            {item.kind === 'sale' && item.sale_id && (
              <button type="button" className="btn btn-primary" onClick={() => onOpenSale(item)}>
                Open sale
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => onOpenLead(item)}>
              Open lead
            </button>
          </div>
          {item.kind === 'callback' && item.status !== 'done' && (
            <div className="cal-sched">
              <ScheduleButton
                lead={{ lead_name: item.lead_name, lead_key: item.lead_key, hubspot_record_id: item.hubspot_record_id, last_note: item.title || null, planned_at: item.at }}
                onOpen={onClose}
              />
              <p className="cal-note">Move or cancel the callback here, or drag it in the week or day view.</p>
            </div>
          )}
          {isDeal && <p className="cal-note">Change deal dates in the deal editor.</p>}
        </div>
      )}
    </Drawer>
  );
}

/** Same actions as on the home card: move the reminder, or take the lead off the list. */
function ReminderActions({ item, onDone }: { item: CalendarItem; onDone: () => void }) {
  const { map, remove } = useAttention();
  const a = map.get(item.lead_key);
  if (!a) return null;
  return (
    <div className="cal-reminder-actions">
      <ReminderText iso={a.remind_at} />
      <RemindMenu lead={{ lead_name: a.lead_name, lead_key: a.lead_key, hubspot_record_id: a.hubspot_record_id }} current={a.remind_at} />
      <button
        type="button"
        className="btn btn-small btn-ghost att-remove"
        onClick={() => {
          void remove(a);
          onDone();
        }}
      >
        Remove ⚑
      </button>
    </div>
  );
}

function DayDrawer({ day, items, onClose, onOpen }: { day: DateStr; items: CalendarItem[]; onClose: () => void; onOpen: (i: CalendarItem) => void }) {
  return (
    <Drawer labelledBy="cal-day-title" onClose={onClose}>
      {(closeRef) => (
        <div className="cal-drawer">
          <div className="drawer-head">
            <div>
              <p className="eyebrow">Day</p>
              <h2 id="cal-day-title">{fmtDayLong(day)}</h2>
            </div>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose}>
              Close
            </button>
          </div>
          <DayList items={items} onOpen={onOpen} empty="Nothing planned this day" />
        </div>
      )}
    </Drawer>
  );
}

/** Loads the lead's sales and opens the sale editor for this sale. */
function SaleOpener({ item, onClose, onChanged }: { item: CalendarItem; onClose: () => void; onChanged: () => void }) {
  const [sale, setSale] = useState<Sale | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetchLeadSales(item.lead_key)
      .then((list) => {
        const s = list.find((x) => x.sale_id === item.sale_id);
        if (s) setSale(s);
        else setErr('This sale could not be found any more: it may have been removed.');
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [item]);
  if (sale)
    return (
      <SaleEditor
        sale={sale}
        onClose={() => {
          onChanged();
          onClose();
        }}
        onRemoved={() => {
          onChanged();
          onClose();
        }}
      />
    );
  return (
    <Drawer labelledBy="cal-sale-loading" onClose={onClose}>
      {(closeRef) => (
        <>
          <div className="drawer-head">
            <h2 id="cal-sale-loading">{item.lead_name}</h2>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose}>
              Close
            </button>
          </div>
          {err ? <ErrorBox message={err} /> : <Loading lines={5} label="Opening the sale" />}
        </>
      )}
    </Drawer>
  );
}

// ---- Page --------------------------------------------------------------------------------------

type Panel =
  | { type: 'item'; item: CalendarItem; fromDay?: DateStr }
  | { type: 'day'; day: DateStr }
  | { type: 'deal'; item: CalendarItem }
  | { type: 'sale'; item: CalendarItem }
  | { type: 'lead'; item: CalendarItem }
  | null;

export function CalendarPage() {
  const { brand } = useFilters();
  const narrow = useNarrow();
  const [params, setParams] = useSearchParams();
  const today = amsDate();
  const rawView = params.get('view');
  const view: View = rawView === 'week' || rawView === 'day' || rawView === 'agenda' ? rawView : 'month';
  const date = isDay(params.get('date')) ? (params.get('date') as string) : today;
  // On phones the week grid falls back to the agenda.
  const shownView: View = narrow && view === 'week' ? 'agenda' : view;
  const schedule = useSchedule();
  const visible = rangeOf(shownView, date);

  const go = useCallback(
    (next: { view?: View; date?: DateStr }) => {
      const v = next.view ?? view;
      const d = next.date ?? date;
      setParams(v === 'month' && d === today ? {} : { view: v, date: d }, { replace: true });
    },
    [view, date, today, setParams],
  );

  // Data: the visible range with a week of margin either side; again on navigation and every 2 minutes.
  const fetchFrom = addDays(visible.from, -7);
  const fetchTo = addDays(visible.to, 7);
  const [items, setItems] = useState<CalendarItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const loaded = useRef('');
  useEffect(() => {
    let alive = true;
    const key = `${fetchFrom}|${fetchTo}`;
    if (loaded.current !== key) setLoading(true);
    fetchCalendar(fetchFrom, fetchTo)
      .then((r) => {
        if (!alive) return;
        setItems(r);
        setError(null);
        loaded.current = key;
      })
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchFrom, fetchTo, tick, schedule.version]);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && reload(), REFRESH_MS);
    const onVis = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [reload]);

  // Kind toggles (remembered in this browser).
  const [hidden, setHidden] = useState<Set<CalendarKind>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));
    } catch {
      return new Set();
    }
  });
  const toggleKind = (k: CalendarKind) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...n]));
      } catch {
        /* ignore */
      }
      return n;
    });

  // ⚑ reminders as their own items; overdue ones show on today.
  const { list: attentionList } = useAttention();
  const reminderItems = useMemo<CalendarItem[]>(() => {
    const now = Date.now();
    return attentionList
      .filter((a) => a.remind_at)
      .map((a) => {
        const late = new Date(a.remind_at!).getTime() < now;
        return {
          kind: 'reminder' as const,
          at: a.remind_at!,
          day: late ? today : amsDate(new Date(a.remind_at!)),
          all_day: false,
          lead_name: a.lead_name,
          lead_key: a.lead_key,
          title: a.reason ?? '',
          status: late ? ('overdue' as const) : ('planned' as const),
          commission_eur: null,
          weighted_eur: null,
          stage: null,
          probability: null,
          phone: a.phone,
          hubspot_record_id: a.hubspot_record_id,
          brand: a.brand,
          sale_id: null,
        };
      });
  }, [attentionList, today]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const all = [...items, ...reminderItems];
    const allowed = brand && brand !== NO_BRAND ? new Set(brandValues(brand).map((b) => b.toLowerCase())) : null;
    return all.filter((i) => {
      if (hidden.has(i.kind)) return false;
      if (brand === NO_BRAND) return !i.brand || i.brand === 'Unknown';
      if (allowed) return !!i.brand && allowed.has(i.brand.toLowerCase());
      return true;
    });
  }, [items, reminderItems, brand, hidden]);

  const byDay = useMemo(() => {
    const m = new Map<DateStr, CalendarItem[]>();
    for (const i of filtered) {
      const l = m.get(i.day) ?? [];
      l.push(i);
      m.set(i.day, l);
    }
    for (const l of m.values()) l.sort(sortItems);
    return m;
  }, [filtered]);

  const summary = useMemo(() => {
    const inRange = filtered.filter((i) => i.day >= visible.from && i.day <= visible.to);
    const cb = inRange.filter((i) => i.kind === 'callback');
    const closes = inRange.filter((i) => i.kind === 'close');
    const sales = inRange.filter((i) => i.kind === 'sale' && i.status !== 'cancelled');
    return {
      total: inRange.length,
      callbacks: cb.filter((i) => i.status !== 'done').length,
      overdue: cb.filter((i) => i.status === 'overdue').length,
      steps: inRange.filter((i) => i.kind === 'next_step').length,
      closes: closes.length,
      weighted: closes.reduce((s, i) => s + (i.weighted_eur ?? 0), 0),
      sales: sales.length,
      commission: sales.reduce((s, i) => s + (i.commission_eur ?? 0), 0),
    };
  }, [filtered, visible.from, visible.to]);

  const [selected, setSelected] = useState<DateStr>(date);
  useEffect(() => setSelected(date), [date]);

  const [panel, setPanel] = useState<Panel>(null);
  const [moving, setMoving] = useState<{ item: CalendarItem; day: DateStr; min: number } | null>(null);
  const onMove = (item: CalendarItem, d: DateStr, min: number) => {
    if (amsDate(new Date(item.at)) === d && amsMinutes(new Date(item.at)) === min) return;
    setMoving({ item, day: d, min });
  };

  // ←/→ move, T jumps to today (not while typing, or with a drawer open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (panel || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest('input, select, textarea, [role="dialog"], [role="radiogroup"]')) return;
      if (e.key === 'ArrowLeft') go({ date: step(shownView, date, -1) });
      else if (e.key === 'ArrowRight') go({ date: step(shownView, date, 1) });
      else if (e.key === 't' || e.key === 'T') go({ date: today });
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel, go, shownView, date, today]);

  const title =
    shownView === 'month'
      ? fmtMonthTitle(date)
      : shownView === 'week'
        ? fmtRange(visible.from, visible.to)
        : shownView === 'day'
          ? `${fmtDayLong(date)} ${date.slice(0, 4)}`
          : `Next 30 days from ${fmtDayShort(date)}`;
  const emptyText = shownView === 'day' ? 'Nothing planned this day' : shownView === 'week' ? 'Nothing planned this week' : shownView === 'month' ? 'Nothing planned this month' : 'Nothing planned in these 30 days';
  const openItem = (item: CalendarItem, fromDay?: DateStr) => setPanel({ type: 'item', item, fromDay });

  const onSegKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const i = VIEWS.findIndex((v) => v.key === view);
    const n = VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length];
    go({ view: n.key });
    requestAnimationFrame(() => (document.querySelector(`[data-view="${n.key}"]`) as HTMLElement | null)?.focus());
  };

  return (
    <div className="page cal-page">
      <div className="page-head">
        <h1 className="page-title">Calendar</h1>
        <div className="toolbar cal-toolbar">
          <div className="segmented segmented-light" role="radiogroup" aria-label="View" onKeyDown={onSegKey}>
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                role="radio"
                data-view={v.key}
                aria-checked={view === v.key}
                tabIndex={view === v.key ? 0 : -1}
                className={view === v.key ? 'on' : ''}
                onClick={() => go({ view: v.key })}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="cal-nav">
        <button type="button" className="btn btn-small" onClick={() => go({ date: today })} title="Today (T)">
          Today
        </button>
        <button type="button" className="btn btn-ghost btn-small cal-arrow" onClick={() => go({ date: step(shownView, date, -1) })} aria-label="Previous (←)">
          ‹
        </button>
        <button type="button" className="btn btn-ghost btn-small cal-arrow" onClick={() => go({ date: step(shownView, date, 1) })} aria-label="Next (→)">
          ›
        </button>
        <h2 className="cal-title" aria-live="polite">
          {title}
        </h2>
        <label className="cal-datepick">
          <span className="sr-only">Go to date</span>
          <input type="date" value={date} onChange={(e) => isDay(e.target.value) && go({ date: e.target.value })} />
        </label>
        {narrow && view === 'week' && <span className="muted small">Week view shows as a list on small screens; Day view shows the hours.</span>}
        <button type="button" className="btn btn-small cal-plan-btn" onClick={() => schedule.open(null, shownView === 'day' && date > today ? { at: atInstant(date, 600) } : undefined)}>
          📅 Plan a callback
        </button>
      </div>

      <div className="cal-summary" aria-label="In this view">
        <span>
          <KindIcon kind="callback" /> <strong className="num">{fmtInt(summary.callbacks)}</strong> callbacks planned
          {summary.overdue > 0 && <span className="cal-overdue-text"> ({fmtInt(summary.overdue)} overdue)</span>}
        </span>
        <span>
          <KindIcon kind="next_step" /> <strong className="num">{fmtInt(summary.steps)}</strong> deal {summary.steps === 1 ? 'step' : 'steps'}
        </span>
        <span>
          <KindIcon kind="close" /> <strong className="num">{fmtInt(summary.closes)}</strong> expected {summary.closes === 1 ? 'close' : 'closes'}
          {summary.closes > 0 && <> · weighted <strong className="num">{fmtEur(summary.weighted, true)}</strong></>}
        </span>
        <span>
          <KindIcon kind="sale" /> <strong className="num">{fmtInt(summary.sales)}</strong> {summary.sales === 1 ? 'sale' : 'sales'}
          {summary.sales > 0 && <> · <strong className="num money">{fmtEur(summary.commission, true)}</strong></>}
        </span>
      </div>

      <div className="cal-legend" role="group" aria-label="Show or hide kinds">
        {CALENDAR_KINDS.map((k) => (
          <button key={k} type="button" className={`cal-legend-btn k-${k}`} aria-pressed={!hidden.has(k)} onClick={() => toggleKind(k)}>
            <span className="cal-swatch" aria-hidden="true">
              <KindIcon kind={k} />
            </span>
            {CALENDAR_KIND_LABEL[k]}
          </button>
        ))}
      </div>

      {error && <ErrorBox message={error} onRetry={reload} />}
      {loading && !items ? (
        <Loading lines={8} label="Loading the calendar" />
      ) : (
        <div className={`cal-body ${loading ? 'is-loading' : ''}`}>
          {summary.total === 0 && !error && shownView !== 'agenda' && <p className="cal-empty cal-empty-banner">{emptyText}</p>}
          {shownView === 'month' && (
            <MonthView
              date={date}
              byDay={byDay}
              today={today}
              narrow={narrow}
              selected={selected}
              onSelect={setSelected}
              onOpen={(i) => openItem(i)}
              onOpenDay={(d) => setPanel({ type: 'day', day: d })}
            />
          )}
          {(shownView === 'week' || shownView === 'day') && (
            <WeekView
              days={shownView === 'day' ? [date] : daysBetween(startOfWeek(date), addDays(startOfWeek(date), 6))}
              byDay={byDay}
              today={today}
              onOpen={(i) => openItem(i)}
              onOpenDay={(d) => (shownView === 'day' ? setPanel({ type: 'day', day: d }) : go({ view: 'day', date: d }))}
              onSlot={(d, min) => schedule.open(null, { at: atInstant(d, min) })}
              onMove={onMove}
            />
          )}
          {shownView === 'agenda' && <AgendaView from={date} byDay={byDay} onOpen={(i) => openItem(i)} today={today} />}
        </div>
      )}

      {moving && <MoveDialog move={moving} onDone={() => setMoving(null)} />}
      {panel?.type === 'day' && <DayDrawer day={panel.day} items={byDay.get(panel.day) ?? []} onClose={() => setPanel(null)} onOpen={(i) => openItem(i, panel.day)} />}
      {panel?.type === 'item' && (
        <ItemDrawer
          item={panel.item}
          onClose={() => setPanel(null)}
          onBack={panel.fromDay ? () => setPanel({ type: 'day', day: panel.fromDay! }) : undefined}
          onOpenDeal={(item) => setPanel({ type: 'deal', item })}
          onOpenSale={(item) => setPanel({ type: 'sale', item })}
          onOpenLead={(item) => setPanel({ type: 'lead', item })}
        />
      )}
      {panel?.type === 'deal' && (
        <DealDrawer
          leadName={panel.item.lead_name}
          brand={panel.item.brand}
          hubspotId={panel.item.hubspot_record_id}
          onClose={() => setPanel(null)}
          onChanged={reload}
          onBack={() => setPanel({ type: 'item', item: panel.item })}
        />
      )}
      {panel?.type === 'sale' && <SaleOpener item={panel.item} onClose={() => setPanel(null)} onChanged={reload} />}
      {panel?.type === 'lead' && <LeadDrawerByKey leadKey={panel.item.lead_key} name={panel.item.lead_name} onClose={() => setPanel(null)} onChanged={reload} />}
    </div>
  );
}

/** Drag-to-move confirmation: keeps the callback's type and note. */
function MoveDialog({ move, onDone }: { move: { item: CalendarItem; day: DateStr; min: number }; onDone: () => void }) {
  const { planOf, save, upcoming } = useSchedule();
  const { item, day, min } = move;
  const plan = planOf(item.lead_key);
  const type = plan?.type ?? 'generic_callback';
  const at = atInstant(day, min);
  const clashes = overlapsWith(daySlots(upcoming, day, item.lead_key), min, min + typeMinutes(type));
  return (
    <ConfirmDialog
      title="Move callback?"
      confirmLabel={clashes.length ? 'Move anyway' : 'Move callback'}
      tone="primary"
      onCancel={onDone}
      onConfirm={async () => {
        if (at.getTime() <= Date.now()) throw new Error('That time has passed: drop it on a time in the future.');
        await save({ lead_name: item.lead_name, lead_key: item.lead_key, hubspot_record_id: item.hubspot_record_id }, at, type, plan?.note ?? (item.title || null));
        onDone();
      }}
    >
      <p>
        Move the callback for <strong>{item.lead_name}</strong> from {fmtPlan(item.at)} to <strong>{fmtPlan(at)}</strong>?
      </p>
      {clashes.map((c) => (
        <p key={c.lead_key} className="sched-warn-line">
          ⚠ Overlaps with {c.lead_name} ({fmtHm(c.start)}–{fmtHm(c.end)})
        </p>
      ))}
    </ConfirmDialog>
  );
}
