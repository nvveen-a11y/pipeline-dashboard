import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { errorMessage, fetchCommissionShare, fetchDraftDays, fetchEmailsPerMonth, fetchEmailsSentOn, fetchPerformanceReport, fetchWorkHours } from '../data/api';
import { CloseDayCard, DraftDot, useCloseDay } from '../components/CloseDayCard';
import { fmtQuarter, HoursCell, HoursSummary, HoursTile } from '../components/Hours';
import { useAsync } from '../lib/useAsync';
import { ManagerTabs } from '../components/ManagerTabs';
import type { CommissionReportError, CommissionShareState, PerfDay, PerfMonth, PerfMonthDay, PerformanceReport, WorkHours, WorkHoursDay } from '../data/types';
import { OPP_STAGE_LABEL, WORK_CATEGORIES } from '../data/types';
import { Empty, Loading, Progress } from '../components/ui';
import { fmtDate, fmtDayShort, fmtDec, fmtEur, fmtInt, fmtLongDate, fmtMonth, fmtTime } from '../lib/format';
import { goalStatus } from '../lib/metrics';
import { useChartColors } from '../lib/theme';
import { addDays, addMonths, amsDate, monthKey, startOfWeek } from '../lib/time';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;

/** 90 → "1 h 30", 45 → "45 min". */
function fmtMinutes(m: number | null | undefined): string {
  if (m == null) return '–';
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  if (!h) return `${r} min`;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}
/** Seconds → "h:mm". */
function fmtHMM(seconds: number): string {
  const total = Math.round(Math.max(0, seconds) / 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLabel = (ym: string) => cap(fmtMonth(ym.slice(0, 7)));
const enDate = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Wed 9 Dec". */
const shortEn = (day: string) => enDate.format(new Date(`${day}T12:00:00Z`)).replace(',', '');

function dayIsEmpty(d: PerfDay): boolean {
  return !d.numbers.calls && !d.numbers.last_activity_at && !d.work.length && !d.summary?.trim() && !d.sales.length;
}

/** Print always in the light theme, with only the report (also for Ctrl+P). */
function useLightPrint() {
  useEffect(() => {
    const root = document.documentElement;
    let saved: { theme?: string; fx?: string } | null = null;
    const before = () => {
      if (saved) return;
      saved = { theme: root.dataset.theme, fx: root.dataset.fx };
      root.dataset.theme = 'light';
      root.dataset.fx = 'off';
      root.classList.add('pf-printing');
    };
    const after = () => {
      if (saved) {
        if (saved.theme) root.dataset.theme = saved.theme;
        if (saved.fx) root.dataset.fx = saved.fx;
      }
      saved = null;
      root.classList.remove('pf-printing');
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, []);
}

/**
 * Read-only Daily performance: a day in detail or a month with totals and averages.
 * password null = the signed-in owner. onDenied gets wrong_password / locked /
 * password_required (also when sharing is switched off).
 */
export function PerformanceView({
  password,
  onTitle,
  onDenied,
  owner = false,
}: {
  password: string | null;
  onTitle?: (title: string) => void;
  onDenied?: (code: CommissionReportError) => void;
  owner?: boolean;
}) {
  const params = useParams();
  const navigate = useNavigate();
  const today = amsDate();
  const ym = params.ym && YM_RE.test(params.ym) ? params.ym : null;
  const day = !ym && params.day && DAY_RE.test(params.day) ? params.day : null;
  const auto = !ym && !day; // #/performance: today, or the latest day with activity
  const [report, setReport] = useState<PerformanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState<CommissionReportError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useLightPrint();
  // Emails sent: per month for everyone (get_shared_todos), per day only for the signed-in owner.
  // Only once the report opened, so a wrong password is never tried twice (lockout counts).
  const opened = !!report;
  const monthMails = useAsync(
    () => (opened ? fetchEmailsPerMonth(password).catch(() => null) : Promise.resolve(null)),
    [password, opened],
  );
  const reportDay = report?.day?.day ?? null;
  const dayMails = useAsync(
    () => (owner && reportDay ? fetchEmailsSentOn(reportDay).catch(() => null) : Promise.resolve(null)),
    [owner, reportDay],
  );

  useEffect(() => {
    let alive = true;
    setError(null);
    (async () => {
      const r = await fetchPerformanceReport(password, ym ? { month: ym } : { day: day ?? today });
      if (!alive) return;
      if ('error' in r) {
        setDenied(r.error);
        onDenied?.(r.error);
        return;
      }
      onTitle?.(r.report.title);
      // Today is empty (a weekend, say): open the latest day with activity instead.
      if (auto && r.report.day && dayIsEmpty(r.report.day) && r.report.months.length) {
        const m = await fetchPerformanceReport(password, { month: r.report.months[0] });
        if (!alive) return;
        if (!('error' in m) && m.report.month) {
          const active = m.report.month.days.filter((x) => (x.calls > 0 || x.work_items > 0) && x.day <= today).map((x) => x.day).sort();
          const last = active[active.length - 1];
          if (last && last !== today) {
            navigate(`/performance/${last}`, { replace: true });
            return;
          }
        }
      }
      setReport(r.report);
    })().catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password, ym, day, today, reloadKey]);

  const shownDay = day ?? today;
  const shownYm = ym ?? monthKey(shownDay);

  // Hours worked (Update 23): same range as the page, only once the report opened.
  const range = ym ? { from: `${ym}-01`, to: lastDayOf(ym, today) } : { from: reportDay ?? shownDay, to: reportDay ?? shownDay };
  const hoursQ = useAsync(
    () => (opened ? fetchWorkHours(password, range.from, range.to).then((r) => ('hours' in r ? r.hours : null)).catch(() => null) : Promise.resolve(undefined)),
    [password, opened, range.from, range.to, reloadKey],
  );
  const hours: WorkHours | null | undefined = hoursQ.data;
  // Owner only: the Close-the-day card and the drafts-waiting dots.
  const cd = useCloseDay(shownDay, owner && !ym);
  const draftDays = useAsync(
    () => (owner && ym ? fetchDraftDays(`${ym}-01`, lastDayOf(ym, today)).catch(() => null) : Promise.resolve(null)),
    [owner, ym, today, reloadKey],
  );
  const months = report?.months ?? [];
  const label = ym ? monthLabel(ym) : fmtLongDate(shownDay);
  const title = report?.title ?? '';

  // Download PDF gets a meaningful file name.
  const print = () => {
    const before = document.title;
    document.title = `Daily performance · ${title} · ${ym ?? shownDay}`;
    const restore = () => {
      document.title = before;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

  if (denied && !onDenied) {
    return (
      <div className="error-box" role="alert">
        {denied === 'locked' ? 'Too many attempts. Try again in 15 minutes.' : 'This report could not be opened.'}
      </div>
    );
  }

  const go = (to: string) => navigate(to);
  const oldestMonth = months[months.length - 1]?.slice(0, 7);

  return (
    <div className="pf">
      <p className="pf-print-head print-only">
        Daily performance · {title} · {ym ? monthLabel(ym) : fmtLongDate(shownDay)}
      </p>
      <div className="pf-bar no-print">
        <div className="segmented segmented-light pf-mode" role="radiogroup" aria-label="View">
          <button type="button" role="radio" aria-checked={!ym} className={!ym ? 'on' : ''} onClick={() => go(`/performance/${ym ? lastDayOf(ym, today) : shownDay}`)}>
            Day
          </button>
          <button type="button" role="radio" aria-checked={!!ym} className={ym ? 'on' : ''} onClick={() => go(`/performance/month/${shownYm}`)}>
            Month
          </button>
        </div>
        <div className="pf-nav">
          {ym ? (
            <>
              <button type="button" className="cm-arrow" aria-label="Previous month" disabled={!!oldestMonth && ym <= oldestMonth} onClick={() => go(`/performance/month/${addMonths(ym, -1)}`)}>
                ‹
              </button>
              <label className="sr-only" htmlFor="pf-month">
                Month
              </label>
              <select id="pf-month" className="pf-pick" value={ym} onChange={(e) => go(`/performance/month/${e.target.value}`)}>
                {(months.some((m) => m.startsWith(ym)) ? months : [`${ym}-01`, ...months]).map((m) => (
                  <option key={m} value={m.slice(0, 7)}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
              <button type="button" className="cm-arrow" aria-label="Next month" disabled={ym >= monthKey(today)} onClick={() => go(`/performance/month/${addMonths(ym, 1)}`)}>
                ›
              </button>
            </>
          ) : (
            <>
              <button type="button" className="cm-arrow" aria-label="Previous day" onClick={() => go(`/performance/${addDays(shownDay, -1)}`)}>
                ‹
              </button>
              <span className="pf-date">{fmtLongDate(shownDay)}</span>
              <button type="button" className="cm-arrow" aria-label="Next day" disabled={shownDay >= today} onClick={() => go(`/performance/${addDays(shownDay, 1)}`)}>
                ›
              </button>
              <label className="sr-only" htmlFor="pf-day">
                Pick a day
              </label>
              <input id="pf-day" className="pf-pick" type="date" value={shownDay} max={today} onChange={(e) => DAY_RE.test(e.target.value) && go(`/performance/${e.target.value}`)} />
            </>
          )}
        </div>
        <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={print} disabled={!report}>
          Download PDF
        </button>
      </div>

      {owner && <OwnerShare />}
      {owner && !ym && <CloseDayCard key={`cd-${shownDay}`} day={shownDay} data={cd} onChanged={() => setReloadKey((k) => k + 1)} />}

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : !report ? (
        <Loading lines={10} label={`Loading ${label}`} />
      ) : ym && report.month ? (
        <MonthView
          m={report.month}
          emails={monthMails.data?.get(report.month.month.slice(0, 10)) ?? (monthMails.data ? 0 : null)}
          hours={hours ?? null}
          drafts={draftDays.data ?? null}
          onOpenDay={(d) => go(`/performance/${d}`)}
        />
      ) : report.day ? (
        <DayView d={report.day} emails={dayMails.data ?? null} worked={hours ? hours.days.find((x) => x.day === report.day!.day) ?? null : null} hoursLoading={hours === undefined} />
      ) : (
        <Empty>Nothing to show.</Empty>
      )}
    </div>
  );
}

function lastDayOf(ym: string, today: string): string {
  if (today.startsWith(ym)) return today;
  return addDays(`${addMonths(ym, 1)}-01`, -1);
}

// ---- Owner: share line ------------------------------------------------------------------------

function OwnerShare() {
  const link = `${location.origin}${location.pathname}#/performance`;
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<CommissionShareState | null | undefined>(undefined);
  useEffect(() => {
    void fetchCommissionShare().then(setState);
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this link', link);
    }
  };
  return (
    <div className="pf-share no-print">
      <button type="button" className="pbtn pbtn-primary pbtn-small" onClick={() => void copy()}>
        {copied ? 'Link copied ✓' : 'Share with manager'}
      </button>
      <span className="pf-share-note">
        The password is the same as for Commissions ·{' '}
        {state === undefined ? (
          'checking sharing…'
        ) : state === null ? (
          <>no password set yet: set one under <a href="#/commissions">Commissions</a></>
        ) : state.enabled ? (
          <span className="pf-on">Sharing is on</span>
        ) : (
          <>
            <span className="pf-off">Sharing is off</span>: switch it on under <a href="#/commissions">Commissions</a>
          </>
        )}
      </span>
    </div>
  );
}

// ---- Day ---------------------------------------------------------------------------------------

function DayView({ d, emails, worked, hoursLoading }: { d: PerfDay; emails: number | null; worked: WorkHoursDay | null; hoursLoading: boolean }) {
  const ch = useChartColors();
  const n = d.numbers;
  const g = d.goals;
  const sales = d.sales.reduce((s, x) => s + x.qty, 0);
  const commission = d.sales.reduce((s, x) => s + x.commission_eur, 0);
  const goal = (v: number | null | undefined) => (v != null && Number(v) > 0 ? Number(v) : null);
  const tiles: { key: string; label: string; value: number; display: string; goal: number | null; fmt: (v: number) => string }[] = [
    { key: 'calls', label: 'Calls', value: n.calls, display: fmtInt(n.calls), goal: goal(g?.calls), fmt: fmtInt },
    { key: 'conv', label: 'Conversations', value: n.conversations, display: fmtInt(n.conversations), goal: null, fmt: fmtInt },
    { key: 'fu', label: 'Follow-ups set', value: n.follow_ups, display: fmtInt(n.follow_ups), goal: goal(g?.follow_ups), fmt: fmtInt },
    { key: 'opp', label: 'Opportunities', value: d.opportunities.length, display: fmtInt(d.opportunities.length), goal: goal(g?.opportunities), fmt: fmtInt },
    { key: 'sales', label: 'Sales', value: sales, display: fmtInt(sales), goal: goal(g?.sales), fmt: fmtInt },
    { key: 'com', label: 'Commission', value: commission, display: fmtEur(commission), goal: goal(g?.commission_eur), fmt: (v) => fmtEur(v) },
    { key: 'talk', label: 'Talk time', value: n.talk_seconds, display: fmtHMM(n.talk_seconds), goal: null, fmt: fmtHMM },
    ...(emails != null ? [{ key: 'mails', label: 'Emails sent', value: emails, display: fmtInt(emails), goal: null, fmt: fmtInt }] : []),
  ];
  const hours = useMemo(() => {
    const by = new Map(d.hours.map((h) => [h.hour, h.calls]));
    const used = d.hours.filter((h) => h.calls > 0).map((h) => h.hour);
    const from = Math.min(8, ...used);
    const to = Math.max(19, ...used);
    return Array.from({ length: to - from + 1 }, (_, i) => ({ hour: String(from + i).padStart(2, '0'), calls: by.get(from + i) ?? 0 }));
  }, [d.hours]);
  const maxOutcome = Math.max(1, ...d.outcomes.map((o) => o.count));
  const workTotal = d.work.reduce((s, w) => s + (w.minutes ?? 0), 0);
  return (
    <div className="pf-day">
      {g?.focus && <p className="pf-focus">Focus: “{g.focus}”</p>}
      <section aria-label="The day in numbers">
        <div className="dp-hero">
          {tiles.map((t) => {
            const status = t.goal != null ? goalStatus(t.value, t.goal, 1) : null;
            return (
              <div key={t.key} className="card kpi dp-kpi">
                <h2 className="kpi-label">{t.label}</h2>
                <div className="kpi-value num">
                  {t.display}
                  {t.goal != null && <span className="dp-of"> / {t.fmt(t.goal)}</span>}
                </div>
                {t.goal != null && status && <Progress value={t.value} target={t.goal} status={status} />}
              </div>
            );
          })}
          <HoursTile d={worked} loading={hoursLoading} />
        </div>
        <p className="dp-subline">
          First call <strong className="num">{n.first_call_at ? fmtTime(n.first_call_at) : '–'}</strong> · last activity{' '}
          <strong className="num">{n.last_activity_at ? fmtTime(n.last_activity_at) : '–'}</strong> · <strong className="num">{fmtInt(n.leads_touched)}</strong> leads
        </p>
      </section>

      <section className="card pf-card">
        <div className="dp-phone-grid">
          <div>
            <h2 className="dp-sub">Calls per hour</h2>
            {d.hours.length === 0 ? (
              <Empty>No calls on this day.</Empty>
            ) : (
              <div className="dp-chart" role="img" aria-label={`Calls per hour: ${hours.filter((h) => h.calls).map((h) => `${h.hour}:00 ${h.calls}`).join(', ')}`}>
                <ResponsiveContainer>
                  <BarChart data={hours} margin={{ top: 6, right: 4, bottom: 0, left: -24 }}>
                    <CartesianGrid stroke={ch.grid} vertical={false} />
                    <XAxis dataKey="hour" tick={{ fill: ch.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: ch.grid }} />
                    <YAxis allowDecimals={false} tick={{ fill: ch.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip {...ch.tooltip} cursor={{ fill: 'var(--hover)' }} labelFormatter={(h) => `${h}:00`} formatter={(v) => [v, 'Calls']} />
                    <Bar dataKey="calls" fill={ch.bar} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          <div>
            <h2 className="dp-sub">Outcomes</h2>
            {d.outcomes.length === 0 ? (
              <Empty>No outcomes logged.</Empty>
            ) : (
              <ul className="dp-outcomes">
                {d.outcomes.map((o) => (
                  <li key={o.label}>
                    <span className="dp-o-label">{o.label}</span>
                    <span className="dp-o-track" aria-hidden="true">
                      <span className="dp-o-fill" style={{ width: `${(o.count / maxOutcome) * 100}%` }} />
                    </span>
                    <span className="dp-o-n num">{fmtInt(o.count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="card pf-card">
        <h2 className="dp-sub">Opportunities worked</h2>
        {d.opportunities.length === 0 ? (
          <Empty>No opportunities worked on this day.</Empty>
        ) : (
          <div className="pf-scroll">
            <table className="table pf-table">
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Stage</th>
                  <th scope="col" className="num">Chance</th>
                  <th scope="col">Products</th>
                  <th scope="col" className="num">Potential commission</th>
                </tr>
              </thead>
              <tbody>
                {d.opportunities.map((o, i) => (
                  <tr key={i}>
                    <td>{o.customer}</td>
                    <td>{OPP_STAGE_LABEL[o.stage as keyof typeof OPP_STAGE_LABEL] ?? o.stage}</td>
                    <td className="num">{o.probability != null ? `${o.probability} %` : '–'}</td>
                    <td>{o.products || '–'}</td>
                    <td className="num">{o.potential_commission_eur != null ? fmtEur(o.potential_commission_eur, true) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h2 className="dp-sub pf-sub2">Sales</h2>
        {d.sales.length === 0 ? (
          <Empty>No sales on this day.</Empty>
        ) : (
          <div className="pf-scroll">
            <table className="table pf-table">
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Product</th>
                  <th scope="col" className="num">Commission</th>
                </tr>
              </thead>
              <tbody>
                {d.sales.map((s, i) => (
                  <tr key={i}>
                    <td>{s.customer}</td>
                    <td>
                      {s.product}
                      {s.qty > 1 ? ` ×${s.qty}` : ''}
                    </td>
                    <td className="num">{fmtEur(s.commission_eur, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card pf-card">
        <header className="card-head">
          <h2>Other work</h2>
          <span className="dp-total">
            Total <strong className="num">{workTotal ? fmtMinutes(workTotal) : '0 min'}</strong>
          </span>
        </header>
        {d.work.length === 0 ? (
          <Empty>No other work logged.</Empty>
        ) : (
          <ol className="dp-items">
            {d.work.map((w, i) => (
              <li key={i} className="dp-item">
                <div className="dp-item-body">
                  <div className="dp-item-top">
                    <span className={`dp-cat cat-${w.category}`}>{WORK_CATEGORIES.find((c) => c.key === w.category)?.label ?? w.category}</span>
                    <span className="dp-item-title">{w.title}</span>
                    {w.minutes != null && <span className="dp-item-time num">{fmtMinutes(w.minutes)}</span>}
                  </div>
                  {w.details && <p className="dp-item-details">{w.details}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card pf-card">
        <h2 className="dp-sub">Conclusion of the day</h2>
        {d.summary?.trim() ? <p className="pf-summary">{d.summary.trim()}</p> : <Empty>No conclusion written for this day.</Empty>}
      </section>
    </div>
  );
}

// ---- Month -------------------------------------------------------------------------------------

type WeekGroup = { start: string; days: PerfMonthDay[] };

function sumDays(days: PerfMonthDay[]) {
  return days.reduce(
    (t, x) => ({
      calls: t.calls + x.calls, conversations: t.conversations + x.conversations, follow_ups: t.follow_ups + x.follow_ups,
      opportunities: t.opportunities + x.opportunities, sales: t.sales + x.sales, commission_eur: t.commission_eur + x.commission_eur,
      work_items: t.work_items + x.work_items, work_minutes: t.work_minutes + x.work_minutes,
    }),
    { calls: 0, conversations: 0, follow_ups: 0, opportunities: 0, sales: 0, commission_eur: 0, work_items: 0, work_minutes: 0 },
  );
}

function MonthView({
  m,
  emails,
  hours,
  drafts,
  onOpenDay,
}: {
  m: PerfMonth;
  emails: number | null;
  hours: WorkHours | null;
  drafts: Map<string, number> | null;
  onOpenDay: (day: string) => void;
}) {
  const hoursBy = useMemo(() => new Map((hours?.days ?? []).map((h) => [h.day, h])), [hours]);
  const ch = useChartColors();
  const a = m.averages;
  const t = m.totals;
  const days = m.days.filter((x) => x.calls > 0 || x.work_items > 0 || x.conversations > 0 || x.sales > 0 || x.has_summary);
  const weeks: WeekGroup[] = [];
  for (const x of days) {
    const s = startOfWeek(x.day);
    const last = weeks[weeks.length - 1];
    if (last && last.start === s) last.days.push(x);
    else weeks.push({ start: s, days: [x] });
  }
  const avg = a.calls_per_day ?? 0;
  const chart = days.map((x) => ({ label: fmtDayShort(x.day), calls: x.calls }));
  const cards: { label: string; value: string }[] = [
    { label: 'Calls per day', value: fmtDec(a.calls_per_day) },
    { label: 'Conversations per day', value: fmtDec(a.conversations_per_day) },
    { label: 'Conversation rate', value: a.conversation_rate_pct != null ? `${fmtDec(a.conversation_rate_pct)} %` : '–' },
    { label: 'Follow-ups per day', value: fmtDec(a.follow_ups_per_day) },
    { label: 'Talk time per day', value: a.talk_minutes_per_day != null ? fmtMinutes(a.talk_minutes_per_day) : '–' },
    { label: 'Sales per week', value: fmtDec(a.sales_per_week) },
  ];
  if (!days.length) return <Empty>No activity in {monthLabel(m.month)}.</Empty>;
  return (
    <div className="pf-month">
      <section aria-label="Averages" className="dp-hero pf-avg">
        {cards.map((c) => (
          <div key={c.label} className="card kpi dp-kpi">
            <h2 className="kpi-label">{c.label}</h2>
            <div className="kpi-value num">{c.value}</div>
          </div>
        ))}
        {hours && <HoursSummary h={hours} />}
      </section>
      <section className="card pf-card" aria-label="Totals">
        <dl className="pf-totals">
          {[
            ['Working days', fmtInt(t.working_days)],
            ['Calls', fmtInt(t.calls)],
            ['Conversations', fmtInt(t.conversations)],
            ['Opportunities', fmtInt(t.opportunities)],
            ['Sales', fmtInt(t.sales)],
            ...(emails != null ? [['Emails sent', fmtInt(emails)]] : []),
            ['Commission', fmtEur(t.commission_eur)],
            ['Other work', `${fmtInt(t.work_items)} · ${fmtMinutes(t.work_minutes)}`],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
        {m.best_day && (
          <p className="pf-best">
            Best day:{' '}
            <button type="button" className="link-button" onClick={() => onOpenDay(m.best_day!.day)}>
              {shortEn(m.best_day.day)}
            </button>{' '}
            · {fmtInt(m.best_day.calls)} calls
          </p>
        )}
      </section>

      <section className="card pf-card">
        <h2 className="dp-sub">Daily calls</h2>
        <div className="pf-chart" role="img" aria-label={`Calls per day, average ${fmtDec(avg)}: ${days.map((x) => `${fmtDayShort(x.day)} ${x.calls}`).join(', ')}`}>
          <ResponsiveContainer>
            <ComposedChart data={chart} margin={{ top: 10, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid stroke={ch.grid} vertical={false} />
              <XAxis dataKey="label" tick={{ fill: ch.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: ch.grid }} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} tick={{ fill: ch.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip {...ch.tooltip} cursor={{ fill: 'var(--hover)' }} formatter={(v) => [v, 'Calls']} />
              <Bar dataKey="calls" fill={ch.bar} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              {avg > 0 && (
                <ReferenceLine
                  y={avg}
                  stroke={ch.ink}
                  strokeDasharray="5 4"
                  ifOverflow="extendDomain"
                  label={{ value: `avg ${fmtDec(avg)}`, position: 'insideTopRight', fill: ch.axis, fontSize: 11 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card pf-card">
        <h2 className="dp-sub">Day by day</h2>
        <div className="pf-scroll">
          <table className="table pf-table pf-days">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col" className="num">Calls</th>
                <th scope="col" className="num">Conv.</th>
                <th scope="col" className="num">Follow-ups</th>
                <th scope="col" className="num">Opps</th>
                <th scope="col" className="num">Sales</th>
                <th scope="col" className="num">Commission</th>
                <th scope="col">Other work</th>
                <th scope="col">Hours</th>
                <th scope="col">
                  <span aria-hidden="true">✓</span>
                  <span className="sr-only">Conclusion</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => {
                const s = sumDays(w.days);
                return (
                  <Fragment key={w.start}>
                    {w.days.map((x) => (
                      <tr
                        key={x.day}
                        className="row-click"
                        tabIndex={0}
                        onClick={() => onOpenDay(x.day)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpenDay(x.day))}
                        aria-label={`Open ${fmtDate(x.day)}`}
                      >
                        <td>
                          {fmtDate(x.day)}
                          {drafts?.has(x.day) && <DraftDot />}
                        </td>
                        <td className="num">{fmtInt(x.calls)}</td>
                        <td className="num">{fmtInt(x.conversations)}</td>
                        <td className="num">{fmtInt(x.follow_ups)}</td>
                        <td className="num">{fmtInt(x.opportunities)}</td>
                        <td className="num">{fmtInt(x.sales)}</td>
                        <td className="num">{fmtEur(x.commission_eur)}</td>
                        <td>{x.work_items ? `${fmtInt(x.work_items)} · ${fmtMinutes(x.work_minutes)}` : '–'}</td>
                        <td>
                          <HoursCell d={hoursBy.get(x.day)} />
                        </td>
                        <td className="pf-check">{x.has_summary ? '✓' : ''}</td>
                      </tr>
                    ))}
                    <tr className="pf-week">
                      <th scope="row">Week of {fmtDayShort(w.start)}</th>
                      <td className="num">{fmtInt(s.calls)}</td>
                      <td className="num">{fmtInt(s.conversations)}</td>
                      <td className="num">{fmtInt(s.follow_ups)}</td>
                      <td className="num">{fmtInt(s.opportunities)}</td>
                      <td className="num">{fmtInt(s.sales)}</td>
                      <td className="num">{fmtEur(s.commission_eur)}</td>
                      <td>{s.work_items ? `${fmtInt(s.work_items)} · ${fmtMinutes(s.work_minutes)}` : '–'}</td>
                      <td className="num">{fmtWeekHours(w.days, hoursBy)}</td>
                      <td />
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function fmtWeekHours(days: PerfMonthDay[], by: Map<string, WorkHoursDay>): string {
  const list = days.map((x) => by.get(x.day)).filter((h): h is WorkHoursDay => !!h);
  if (!list.length) return '–';
  return fmtQuarter(list.reduce((t, h) => t + h.hours, 0));
}

/** Signed-in owner: the same view without a password, plus the share line. */
export function PerformanceOwnerPage() {
  return (
    <div className="page pf-owner">
      <ManagerTabs />
      <h1 className="page-title">Shared Daily performance</h1>
      <PerformanceView password={null} owner />
    </div>
  );
}
