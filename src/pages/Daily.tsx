import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  addWorkItem,
  deleteWorkItem,
  errorMessage,
  fetchCalledLeadKeys,
  fetchEmailsSentOn,
  fetchDailyPerformance,
  fetchDraftDays,
  fetchWorkDays,
  fetchWorkHours,
  reorderWorkItems,
  restoreWorkItem,
  saveWorkDaySummary,
  updateWorkItem,
} from '../data/api';
import type { DailyPerformance, WorkCategory, WorkDay, WorkItem, WorkItemInput } from '../data/types';
import { WORK_CATEGORIES } from '../data/types';
import { Card, Empty, ErrorBox, Loading, Progress } from '../components/ui';
import { fmtDate, fmtEur, fmtInt, fmtLongDate, fmtTime } from '../lib/format';
import { goalStatus } from '../lib/metrics';
import { useAccount } from '../lib/account';
import { useMails } from '../lib/mails';
import { useChartColors } from '../lib/theme';
import { useToast } from '../lib/toast';
import { addDays, amsDate, startOfWeek } from '../lib/time';
import { useAsync } from '../lib/useAsync';
import { useGaps } from '../lib/gaps';
import { CloseDayCard, DraftDot, useCloseDay } from '../components/CloseDayCard';
import { HoursTile } from '../components/Hours';
import type { WorkHoursDay } from '../data/types';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---- Formatting --------------------------------------------------------------------------

/** 90 → "1 h 30", 120 → "2 h", 45 → "45 min". */
export function fmtMinutes(m: number | null | undefined): string {
  if (m == null) return '';
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

/** "90", "1:30", "1h30", "1 h 30", "1,5 h", "45m" → minutes. '' → null. undefined when not understood. */
export function parseMinutes(raw: string): number | null | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2}):(\d{2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:h|u|uur|hours?)$/))) return Math.round(Number(m[1].replace(',', '.')) * 60);
  if ((m = s.match(/^(\d+)\s*(?:h|u)\s*(\d+)\s*(?:m|min)?$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+)\s*(?:m|min|minutes?)?$/))) return Number(m[1]);
  return undefined;
}

/** "h:mm" for talk time. */
function fmtHMM(seconds: number): string {
  const total = Math.round(Math.max(0, seconds) / 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const enDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "Friday 11 December 2026". */
export function fmtEnglishDate(day: string): string {
  const p: Record<string, string> = {};
  for (const x of enDate.formatToParts(new Date(`${day}T12:00:00Z`))) p[x.type] = x.value;
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

function safeLink(link: string | null): string | null {
  if (!link) return null;
  const s = link.trim();
  if (!s) return null;
  return /^(https?:|mailto:)/i.test(s) ? s : `https://${s}`;
}

// ---- Metrics -----------------------------------------------------------------------------

interface Metric {
  key: string;
  label: string;
  value: number;
  display: string;
  goal: number | null;
  fmt: (n: number) => string;
}

function metrics(p: DailyPerformance): Metric[] {
  const d = p.briefing.done;
  const g = p.goals ?? p.briefing.goals;
  const goal = (v: number | null | undefined) => (v != null && Number(v) > 0 ? Number(v) : null);
  return [
    { key: 'calls', label: 'Calls', value: d.calls, display: fmtInt(d.calls), goal: goal(g?.calls), fmt: fmtInt },
    { key: 'conversations', label: 'Conversations', value: d.conversations, display: fmtInt(d.conversations), goal: null, fmt: fmtInt },
    { key: 'follow_ups', label: 'Follow-ups set', value: d.follow_ups, display: fmtInt(d.follow_ups), goal: goal(g?.follow_ups), fmt: fmtInt },
    { key: 'opportunities', label: 'Opportunities', value: d.opportunities, display: fmtInt(d.opportunities), goal: goal(g?.opportunities), fmt: fmtInt },
    { key: 'sales', label: 'Sales (units)', value: d.sales, display: fmtInt(d.sales), goal: goal(g?.sales), fmt: fmtInt },
    { key: 'commission', label: 'Commission', value: d.commission_eur, display: fmtEur(d.commission_eur), goal: goal(g?.commission_eur), fmt: (n) => fmtEur(n) },
    { key: 'talk', label: 'Talk time', value: d.talk_seconds, display: fmtHMM(d.talk_seconds), goal: null, fmt: fmtHMM },
  ];
}

function oneLine(s: string): string {
  return s.replace(/\s*\n+\s*/g, ' / ').trim();
}

/** The "Copy as text" format. */
export function performanceText(p: DailyPerformance, emails?: number | null): string {
  const d = p.briefing.done;
  const g = p.goals ?? p.briefing.goals;
  const withGoal = (label: string, v: number, goal: number | null | undefined) =>
    `${label} ${fmtInt(v)}${goal != null && Number(goal) > 0 ? ` (goal ${fmtInt(Number(goal))})` : ''}`;
  const lines = [
    `Daily performance — ${fmtEnglishDate(p.day)}`,
    [
      withGoal('Calls', d.calls, g?.calls),
      `Conversations ${fmtInt(d.conversations)}`,
      withGoal('Follow-ups', d.follow_ups, g?.follow_ups),
      withGoal('Opportunities', d.opportunities, g?.opportunities),
      withGoal('Sales', d.sales, g?.sales),
      ...(emails != null ? [`Emails sent ${fmtInt(emails)}`] : []),
    ].join(' · '),
  ];
  const work = p.work.map((w) => {
    const time = w.minutes != null ? ` (${fmtMinutes(w.minutes)})` : '';
    const details = w.details?.trim() ? ` — ${oneLine(w.details)}` : '';
    return `${w.title}${details}${time}`;
  });
  lines.push(`Other work: ${work.length ? work.join(', ') : 'none'}`);
  lines.push(`Conclusion: ${p.summary?.trim() ? p.summary.trim() : '—'}`);
  return lines.join('\n');
}

// ---- Page ---------------------------------------------------------------------------------

export function DailyPage() {
  const params = useParams();
  const navigate = useNavigate();
  const today = amsDate();
  const day = params.day && DAY_RE.test(params.day) ? params.day : today;
  const go = (d: string) => navigate(`/daily/${d}`);
  const q = useAsync(() => fetchDailyPerformance(day), [day], { live: day === today });
  const [daysKey, setDaysKey] = useState(0);
  const days = useAsync(() => fetchWorkDays(addDays(today, -59), today), [today, daysKey], { live: true });
  const { name: accountName } = useAccount();
  const name = accountName || 'Account manager';
  const [printDays, setPrintDays] = useState<(DailyPerformance & { emails_sent?: number | null })[] | null>(null);
  const [weekBusy, setWeekBusy] = useState(false);
  const { show } = useToast();
  const p = q.data && q.data.day === day ? q.data : undefined;
  // Close the day (Update 23): drafts live in the card, not in the work log below.
  const cd = useCloseDay(day);
  const draftIds = useMemo(() => new Set((cd.lines.data ?? []).filter((w) => w.status === 'draft').map((w) => w.id)), [cd.lines.data]);
  const pView = useMemo(() => (p && draftIds.size ? { ...p, work: p.work.filter((w) => !draftIds.has(w.id)) } : p), [p, draftIds]);
  const draftDays = useAsync(() => fetchDraftDays(addDays(today, -59), today).catch(() => new Map<string, number>()), [today, daysKey], { live: true });
  const hoursQ = useAsync(
    () => fetchWorkHours(null, day, day).then((r) => ('hours' in r ? r.hours.days.find((x) => x.day === day) ?? null : null)),
    [day, daysKey],
    { live: day === today },
  );

  // Always print in the light theme, whatever is on screen (also for Ctrl+P).
  useEffect(() => {
    const root = document.documentElement;
    let saved: { theme?: string; fx?: string } | null = null;
    const before = () => {
      if (saved) return; // a second beforeprint must not save 'light' as the user's theme
      saved = { theme: root.dataset.theme, fx: root.dataset.fx };
      root.dataset.theme = 'light';
      root.dataset.fx = 'off';
      root.classList.add('dp-printing');
    };
    const after = () => {
      if (saved) {
        if (saved.theme) root.dataset.theme = saved.theme;
        if (saved.fx) root.dataset.fx = saved.fx;
      }
      saved = null;
      root.classList.remove('dp-printing');
      setPrintDays(null);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, []);

  const printNow = (title: string) => {
    const before = document.title;
    document.title = title;
    const restore = () => {
      document.title = before;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

  const printDay = () => {
    if (!p) return;
    setPrintDays(null);
    window.setTimeout(() => printNow(`Daily performance · ${name} · ${p.day}`), 30);
  };

  const printWeek = async () => {
    const mon = startOfWeek(day);
    const list = [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
    setWeekBusy(true);
    try {
      const all = await Promise.all(
        list.map(async (d) => {
          const [perf, emails_sent] = await Promise.all([fetchDailyPerformance(d), fetchEmailsSentOn(d).catch(() => null)]);
          return { ...perf, emails_sent };
        }),
      );
      setPrintDays(all);
      window.setTimeout(() => printNow(`Week report · ${name} · ${list[0]} – ${list[4]}`), 80);
    } catch (e) {
      show(`Could not load the week: ${errorMessage(e)}`);
    } finally {
      setWeekBusy(false);
    }
  };

  // Emails sent that day: v_mails_sent, one row per mail moment (de-duplicated within 3 minutes).
  // Refetched as soon as a mail is ticked off on the Mails page or the home card.
  const { sentToday } = useMails();
  const emails = useAsync(() => fetchEmailsSentOn(day), [day, day === today ? sentToday : 0], { live: true });
  const [copied, setCopied] = useState(false);
  const [summaryNow, setSummaryNow] = useState<string | null>(null);
  const copy = async () => {
    if (!p) return;
    try {
      await navigator.clipboard.writeText(performanceText({ ...p, summary: summaryNow ?? p.summary }, emails.data ?? null));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      show('Copying is blocked in this browser.');
    }
  };

  const who = useAccount().name;
  return (
    <div className="page daily-page">
      <div className="dp-screen">
        <div className="page-head dp-head">
          <h1 className="page-title">
            Daily performance{who && <span className="muted dp-who"> · {who}</span>}
          </h1>
          <div className="dp-switch" role="group" aria-label="Day">
            <button type="button" className="btn btn-small" onClick={() => go(addDays(day, -1))} aria-label="Previous day">
              ‹
            </button>
            <span className="dp-date">{fmtLongDate(day)}</span>
            <button type="button" className="btn btn-small" onClick={() => go(addDays(day, 1))} aria-label="Next day" disabled={day >= today}>
              ›
            </button>
            <button type="button" className="btn btn-small" onClick={() => go(today)} disabled={day === today}>
              Today
            </button>
            <label className="sr-only" htmlFor="dp-pick">
              Pick a day
            </label>
            <input id="dp-pick" className="dp-pick" type="date" value={day} max={today} onChange={(e) => DAY_RE.test(e.target.value) && go(e.target.value)} />
          </div>
          <div className="dp-actions" role="toolbar" aria-label="Share">
            <button type="button" className="btn btn-small" onClick={() => void copy()} disabled={!p}>
              {copied ? 'Copied ✓' : 'Copy as text'}
            </button>
            <button type="button" className="btn btn-small" onClick={printDay} disabled={!p}>
              Download PDF
            </button>
            <button type="button" className="btn btn-small" onClick={() => void printWeek()} disabled={weekBusy}>
              {weekBusy ? 'Loading week…' : 'Week report'}
            </button>
            <Link className="btn btn-small" to={`/performance/${day}`} title="What your manager sees, and the link to share">
              Manager view
            </Link>
          </div>
        </div>

        <div className="dp-layout">
          <div className="dp-main">
            <CloseDayCard
              key={`cd-${day}`}
              day={day}
              data={cd}
              showApproved={false}
              onChanged={() => {
                setDaysKey((k) => k + 1);
                q.reload();
              }}
            />
            {q.error && !p ? (
              <ErrorBox message={q.error} onRetry={q.reload} />
            ) : !p || !pView ? (
              <Loading lines={10} label="Loading daily performance" />
            ) : (
              <>
                <Hero p={p} emails={emails.data ?? null} hours={hoursQ.data ?? null} hoursLoading={hoursQ.data === undefined && !hoursQ.error} />
                <PhoneDay p={p} />
                <WorkLog key={day} day={day} p={pView} onChanged={() => setDaysKey((k) => k + 1)} />
                <Conclusion key={`c-${day}`} day={day} initial={p.summary ?? ''} onSaved={() => setDaysKey((k) => k + 1)} onChange={setSummaryNow} />
              </>
            )}
          </div>
          <aside className="dp-side">
            <PastDays rows={days.data} error={days.error} reload={days.reload} current={day} onOpen={go} drafts={draftDays.data} />
          </aside>
        </div>
      </div>

      <div className="dp-print" aria-hidden="true">
        {(printDays ?? (p ? [{ ...p, summary: summaryNow ?? p.summary, emails_sent: emails.data ?? null }] : [])).map((d) => (
          <PrintDay key={d.day} p={d} name={name} />
        ))}
      </div>
    </div>
  );
}

// ---- Hero ---------------------------------------------------------------------------------

/** Emails sent that day: call-note mails, ticked mails and mailbox mails, counted once. */
function EmailsTile({ n }: { n: number | null }) {
  return (
    <div className="card kpi dp-kpi">
      <h2 className="kpi-label">Emails sent</h2>
      <div className="kpi-value num">{n == null ? '…' : fmtInt(n)}</div>
    </div>
  );
}

function Hero({ p, emails, hours, hoursLoading }: { p: DailyPerformance; emails: number | null; hours: WorkHoursDay | null; hoursLoading: boolean }) {
  const d = p.briefing.done;
  return (
    <section aria-label="The day in numbers">
      <div className="dp-hero">
        {metrics(p).map((m) => {
          const status = m.goal != null ? goalStatus(m.value, m.goal, 1) : null;
          return (
            <div key={m.key} className="card kpi dp-kpi">
              <h2 className="kpi-label">{m.label}</h2>
              <div className="kpi-value num">
                {m.display}
                {m.goal != null && <span className="dp-of"> / {m.fmt(m.goal)}</span>}
              </div>
              {m.goal != null && status && <Progress value={m.value} target={m.goal} status={status} />}
            </div>
          );
        })}
        <EmailsTile n={emails} />
        <HoursTile d={hours} loading={hoursLoading} />
      </div>
      <p className="dp-subline">
        First call <strong className="num">{p.first_call_at ? fmtTime(p.first_call_at) : '–'}</strong> · last activity{' '}
        <strong className="num">{p.last_call_at ? fmtTime(p.last_call_at) : '–'}</strong> · <strong className="num">{fmtInt(d.leads_touched)}</strong> leads
      </p>
      <GapsCalled day={p.day} />
    </section>
  );
}

/**
 * How many of the leads that need a follow-up (↻) were called on this day. The list is
 * today's list: a lead drops out once a callback is booked, so earlier days show
 * the leads that still need a follow-up now.
 */
function GapsCalled({ day }: { day: string }) {
  const { keys, loaded } = useGaps();
  const today = amsDate();
  const called = useAsync(() => fetchCalledLeadKeys(day), [day], { live: day === today });
  if (!loaded || !keys.size || !called.data) return null;
  let n = 0;
  for (const k of keys) if (called.data.has(k)) n++;
  return (
    <p className="dp-gapstat">
      <span className="gap-mark" aria-hidden="true">↻</span>
      <Link to="/pipeline?filter=needs-follow-up">Needs follow-up</Link>: <strong className="num">{fmtInt(n)}</strong> of{' '}
      <strong className="num">{fmtInt(keys.size)}</strong> called {day === today ? 'today' : 'this day'}
    </p>
  );
}

// ---- The day on the phone -------------------------------------------------------------------

function PhoneDay({ p }: { p: DailyPerformance }) {
  const ch = useChartColors();
  const hours = useMemo(() => {
    const by = new Map(p.hours.map((h) => [h.hour, h.calls]));
    const used = p.hours.filter((h) => h.calls > 0).map((h) => h.hour);
    const from = Math.min(8, ...used);
    const to = Math.max(19, ...used);
    return Array.from({ length: to - from + 1 }, (_, i) => ({ hour: `${String(from + i).padStart(2, '0')}`, calls: by.get(from + i) ?? 0 }));
  }, [p.hours]);
  const maxOutcome = Math.max(1, ...p.outcomes.map((o) => o.count));
  const sales = p.briefing.sales_items;
  return (
    <Card title="The day on the phone" className="dp-phone">
      <div className="dp-phone-grid">
        <div>
          <h3 className="dp-sub">Calls per hour</h3>
          {p.hours.length === 0 ? (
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
          <h3 className="dp-sub">Outcomes</h3>
          {p.outcomes.length === 0 ? (
            <Empty>No outcomes logged.</Empty>
          ) : (
            <ul className="dp-outcomes">
              {p.outcomes.map((o) => (
                <li key={o.outcome}>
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
      <h3 className="dp-sub">Sales of the day</h3>
      {sales.length === 0 ? (
        <Empty>No sales on this day.</Empty>
      ) : (
        <table className="table dp-sales">
          <thead>
            <tr>
              <th scope="col">Lead</th>
              <th scope="col">Product</th>
              <th scope="col" className="num">
                Commission
              </th>
            </tr>
          </thead>
          <tbody>
            {sales.map((s, i) => (
              <tr key={i}>
                <td>{s.lead_name}</td>
                <td>
                  {s.product}
                  {s.qty > 1 ? ` ×${s.qty}` : ''}
                </td>
                <td className="num">{fmtEur(s.commission_eur, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ---- Other work -----------------------------------------------------------------------------

const EMPTY_FORM = { title: '', category: 'other' as WorkCategory, time: '', details: '', link: '' };
type FormState = typeof EMPTY_FORM;

function toForm(w: WorkItem): FormState {
  return { title: w.title, category: w.category, time: w.minutes != null ? fmtMinutes(w.minutes) : '', details: w.details ?? '', link: w.link ?? '' };
}

function fromForm(f: FormState): WorkItemInput | string {
  if (!f.title.trim()) return 'Give the work a title.';
  const minutes = parseMinutes(f.time);
  if (minutes === undefined) return 'Time: use minutes (90) or h:mm (1:30).';
  if (minutes != null && minutes > 1440) return 'Time can be at most 24 hours.';
  return { title: f.title.trim(), category: f.category, minutes, details: f.details.trim() || null, link: f.link.trim() || null };
}

function WorkForm({ initial, submitLabel, onSubmit, onCancel }: { initial: FormState; submitLabel: string; onSubmit: (v: WorkItemInput) => Promise<boolean>; onCancel?: () => void }) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const v = fromForm(f);
    if (typeof v === 'string') {
      setErr(v);
      if (!f.title.trim()) titleRef.current?.focus();
      return;
    }
    setErr(null);
    setBusy(true);
    const ok = await onSubmit(v);
    setBusy(false);
    if (ok && !onCancel) {
      setF(EMPTY_FORM);
      titleRef.current?.focus();
    }
  };
  // Enter saves; Shift+Enter makes a new line in the details.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as globalThis.KeyboardEvent).isComposing) {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  };
  return (
    <form className="dp-form" onSubmit={submit} onKeyDown={onKey} noValidate>
      <div className="dp-form-row">
        <label className="field dp-f-title">
          <span>Title</span>
          <input ref={titleRef} value={f.title} required aria-invalid={!!err && !f.title.trim()} onChange={(e) => set('title', e.target.value)} placeholder="What did you work on?" autoFocus={!!onCancel} />
        </label>
        <label className="field">
          <span>Category</span>
          <select value={f.category} onChange={(e) => set('category', e.target.value as WorkCategory)}>
            {WORK_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field dp-f-time">
          <span>Time</span>
          <input value={f.time} onChange={(e) => set('time', e.target.value)} placeholder="90 or 1:30" inputMode="text" />
        </label>
      </div>
      <label className="field">
        <span>Details</span>
        <textarea rows={2} value={f.details} onChange={(e) => set('details', e.target.value)} placeholder="Optional · Shift+Enter for a new line" />
      </label>
      <div className="dp-form-row">
        <label className="field dp-f-link">
          <span>Link</span>
          <input value={f.link} onChange={(e) => set('link', e.target.value)} placeholder="Optional" inputMode="url" />
        </label>
        <div className="dp-form-btns">
          {onCancel && (
            <button type="button" className="btn btn-small" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn btn-small btn-primary" disabled={busy}>
            {busy ? 'Saving…' : submitLabel}
          </button>
        </div>
      </div>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
    </form>
  );
}

function WorkLog({ day, p, onChanged }: { day: string; p: DailyPerformance; onChanged: () => void }) {
  const { show } = useToast();
  const [items, setItems] = useState<WorkItem[]>(p.work);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const pending = useRef(0);

  // Take the server's list on refresh, unless a change of ours is still on its way.
  useEffect(() => {
    if (pending.current === 0 && editing == null && dragId == null) setItems(p.work);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.work]);

  const run = async (fn: () => Promise<void>, rollback: WorkItem[], fail: string) => {
    pending.current++;
    try {
      await fn();
      onChanged();
    } catch (e) {
      setItems(rollback);
      show(`${fail}: ${errorMessage(e)}`);
    } finally {
      pending.current--;
    }
  };

  const total = items.reduce((s, w) => s + (w.minutes ?? 0), 0);

  const add = async (v: WorkItemInput) => {
    const sort = items.length ? Math.max(...items.map((w) => w.sort)) + 1 : 0;
    pending.current++;
    try {
      const row = await addWorkItem(day, v, sort);
      setItems((xs) => [...xs, row]);
      onChanged();
      return true;
    } catch (e) {
      show(`Could not add: ${errorMessage(e)}`);
      return false;
    } finally {
      pending.current--;
    }
  };

  const save = async (w: WorkItem, v: WorkItemInput) => {
    const before = items;
    setItems((xs) => xs.map((x) => (x.id === w.id ? { ...x, ...v } : x)));
    setEditing(null);
    await run(() => updateWorkItem(w.id, v), before, 'Could not save');
    return true;
  };

  const remove = (w: WorkItem) => {
    const before = items;
    setItems((xs) => xs.filter((x) => x.id !== w.id));
    void run(() => deleteWorkItem(w.id), before, 'Could not delete');
    show(`Deleted “${w.title}”`, {
      duration: 5000,
      action: {
        label: 'Undo',
        run: async () => {
          pending.current++;
          try {
            await restoreWorkItem(day, w);
            setItems((xs) => [...xs.filter((x) => x.id !== w.id), w].sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at)));
            onChanged();
          } finally {
            pending.current--;
          }
        },
      },
    });
  };

  const commitOrder = (next: WorkItem[]) => {
    const before = items;
    const prevSort = new Map(items.map((w) => [w.id, w.sort]));
    const withSort = next.map((w, i) => ({ ...w, sort: i }));
    const changed = withSort.filter((w) => prevSort.get(w.id) !== w.sort);
    setItems(withSort);
    if (!changed.length) return;
    void run(() => reorderWorkItems(changed.map((w) => ({ id: w.id, sort: w.sort }))), before, 'Could not save the order');
  };

  const move = (id: string, delta: number) => {
    const i = items.findIndex((x) => x.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    commitOrder(next);
  };

  /** Drops the dragged item on the target's place. */
  const drop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const from = items.findIndex((x) => x.id === dragId);
    const to = items.findIndex((x) => x.id === targetId);
    if (from < 0 || to < 0) return;
    const next = items.slice();
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    commitOrder(next);
  };

  return (
    <Card
      title="Other work"
      className="dp-work"
      action={
        <span className="dp-total">
          Total <strong className="num">{total ? fmtMinutes(total) : '0 min'}</strong>
        </span>
      }
    >
      {items.length === 0 && !adding && <Empty>Nothing logged yet. Add the work you did besides calling.</Empty>}
      {items.length > 0 && (
        <ol className="dp-items">
          {items.map((w, i) => (
            <li
              key={w.id}
              className={`dp-item ${dragId === w.id ? 'is-dragging' : ''} ${overId === w.id && dragId !== w.id ? 'is-over' : ''}`}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setOverId(w.id);
              }}
              onDragLeave={() => setOverId((o) => (o === w.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                drop(w.id);
                setDragId(null);
                setOverId(null);
              }}
            >
              {editing === w.id ? (
                <WorkForm initial={toForm(w)} submitLabel="Save" onSubmit={(v) => save(w, v)} onCancel={() => setEditing(null)} />
              ) : (
                <>
                  <span
                    className="dp-grip"
                    draggable
                    title="Drag to reorder"
                    aria-hidden="true"
                    onDragStart={(e) => {
                      setDragId(w.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', w.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                  >
                    ⋮⋮
                  </span>
                  <div className="dp-item-body">
                    <div className="dp-item-top">
                      <span className={`dp-cat cat-${w.category}`}>{WORK_CATEGORIES.find((c) => c.key === w.category)?.label ?? w.category}</span>
                      <span className="dp-item-title">{w.title}</span>
                      {w.minutes != null && <span className="dp-item-time num">{fmtMinutes(w.minutes)}</span>}
                      {safeLink(w.link) && (
                        <a className="dp-item-link" href={safeLink(w.link)!} target="_blank" rel="noreferrer" title={w.link ?? ''}>
                          <span aria-hidden="true">🔗</span>
                          <span className="sr-only">Open link for {w.title}</span>
                        </a>
                      )}
                    </div>
                    {w.details && <p className="dp-item-details">{w.details}</p>}
                  </div>
                  <div className="dp-item-actions">
                    <button type="button" className="icon-btn" onClick={() => move(w.id, -1)} disabled={i === 0} aria-label={`Move ${w.title} up`}>
                      ↑
                    </button>
                    <button type="button" className="icon-btn" onClick={() => move(w.id, 1)} disabled={i === items.length - 1} aria-label={`Move ${w.title} down`}>
                      ↓
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => setEditing(w.id)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-small btn-danger" onClick={() => remove(w)}>
                      Delete
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      {adding ? (
        <div className="dp-add">
          <WorkForm initial={EMPTY_FORM} submitLabel="Add" onSubmit={add} />
          <button type="button" className="plink" onClick={() => setAdding(false)}>
            Done adding
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-small dp-add-btn" onClick={() => setAdding(true)}>
          + Add work
        </button>
      )}
    </Card>
  );
}

// ---- Conclusion ------------------------------------------------------------------------------

function Conclusion({ day, initial, onSaved, onChange }: { day: string; initial: string; onSaved: () => void; onChange: (s: string) => void }) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSaved = useRef(initial);
  const timer = useRef<number>();
  const touched = useRef(false);

  // A refresh from the server only replaces the text while the user has not typed.
  useEffect(() => {
    if (!touched.current) {
      setText(initial);
      lastSaved.current = initial;
    }
  }, [initial]);

  const doSave = async (value: string) => {
    if (value === lastSaved.current) return;
    setState('saving');
    try {
      await saveWorkDaySummary(day, value);
      lastSaved.current = value;
      setState('saved');
      onSaved();
    } catch {
      setState('error');
    }
  };

  useEffect(() => {
    if (!touched.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void doSave(text), 800);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // Save what is typed when leaving the day or the page.
  const latest = useRef(text);
  latest.current = text;
  useEffect(
    () => () => {
      if (touched.current && latest.current !== lastSaved.current) void saveWorkDaySummary(day, latest.current).catch(() => undefined);
    },
    [day],
  );

  return (
    <Card
      title={<label htmlFor="dp-summary">Conclusion</label>}
      className="dp-conclusion"
      action={
        <span className={`dp-saved is-${state}`} role="status" aria-live="polite">
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved ✓' : state === 'error' ? 'Not saved · keep typing to retry' : ''}
        </span>
      }
    >
      <textarea
        id="dp-summary"
        className="dp-summary"
        rows={5}
        value={text}
        placeholder="What did you achieve today, what went well, what's next?"
        onChange={(e) => {
          touched.current = true;
          setState('idle');
          setText(e.target.value);
          onChange(e.target.value);
        }}
        onBlur={() => {
          window.clearTimeout(timer.current);
          void doSave(text);
        }}
      />
    </Card>
  );
}

// ---- Past days ---------------------------------------------------------------------------------

function PastDays({
  rows,
  error,
  reload,
  current,
  onOpen,
  drafts,
}: {
  rows: WorkDay[] | undefined;
  error: string | null;
  reload: () => void;
  current: string;
  onOpen: (d: string) => void;
  drafts?: Map<string, number>;
}) {
  return (
    <Card title="Past days" className="dp-past">
      {error && !rows ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !rows ? (
        <Loading lines={6} label="Loading past days" />
      ) : rows.length === 0 ? (
        <Empty>No activity in the last 60 days.</Empty>
      ) : (
        <ul className="dp-days">
          {rows.map((r) => (
            <li key={r.day}>
              <button type="button" className={`dp-day ${r.day === current ? 'is-current' : ''}`} aria-current={r.day === current ? 'date' : undefined} onClick={() => onOpen(r.day)}>
                <span className="dp-day-date">
                  {fmtDate(r.day)}
                  {drafts?.has(r.day) && <DraftDot />}
                </span>
                <span className="dp-day-stats num">
                  <span title="Calls">{fmtInt(r.calls)} calls</span>
                  <span title="Sales (units)">{fmtInt(r.sales)} sales</span>
                  <span title="Work items">{fmtInt(r.work_items)} work</span>
                </span>
                <span className="dp-day-check" title={r.has_summary ? 'Has a conclusion' : 'No conclusion yet'}>
                  {r.has_summary ? '✓' : ''}
                  <span className="sr-only">{r.has_summary ? ' has a conclusion' : ' no conclusion'}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="dp-past-foot">
        <Link to="/close">Close the day →</Link>
      </p>
    </Card>
  );
}

// ---- Print -------------------------------------------------------------------------------------

function PrintDay({ p, name }: { p: DailyPerformance & { emails_sent?: number | null }; name: string }) {
  const ms = metrics(p);
  const total = p.work.reduce((s, w) => s + (w.minutes ?? 0), 0);
  return (
    <section className="dp-print-day">
      <header className="dp-print-head">
        Daily performance · {name} · {fmtEnglishDate(p.day)}
      </header>
      <table className="dp-print-kpis">
        <tbody>
          <tr>
            {ms.map((m) => (
              <td key={m.key}>
                <div className="dp-pk-label">{m.label}</div>
                <div className="dp-pk-value">
                  {m.display}
                  {m.goal != null && <span className="dp-of"> / {m.fmt(m.goal)}</span>}
                </div>
              </td>
            ))}
            {p.emails_sent != null && (
              <td>
                <div className="dp-pk-label">Emails sent</div>
                <div className="dp-pk-value">{fmtInt(p.emails_sent)}</div>
              </td>
            )}
          </tr>
        </tbody>
      </table>
      <p className="dp-print-line">
        First call {p.first_call_at ? fmtTime(p.first_call_at) : '–'} · last activity {p.last_call_at ? fmtTime(p.last_call_at) : '–'} · {fmtInt(p.briefing.done.leads_touched)} leads
      </p>
      {p.outcomes.length > 0 && (
        <>
          <h3>Outcomes</h3>
          <p className="dp-print-line">{p.outcomes.map((o) => `${o.label} ${fmtInt(o.count)}`).join(' · ')}</p>
        </>
      )}
      <h3>Sales</h3>
      {p.briefing.sales_items.length ? (
        <ul>
          {p.briefing.sales_items.map((s, i) => (
            <li key={i}>
              {s.lead_name} · {s.product}
              {s.qty > 1 ? ` ×${s.qty}` : ''} · {fmtEur(s.commission_eur, true)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="dp-print-muted">No sales.</p>
      )}
      <h3>Other work{total ? ` · ${fmtMinutes(total)}` : ''}</h3>
      {p.work.length ? (
        <ul>
          {p.work.map((w) => (
            <li key={w.id}>
              <strong>{w.title}</strong> <span className="dp-print-muted">({WORK_CATEGORIES.find((c) => c.key === w.category)?.label}{w.minutes != null ? ` · ${fmtMinutes(w.minutes)}` : ''})</span>
              {w.details && <div className="dp-print-pre">{w.details}</div>}
              {w.link && <div className="dp-print-muted">{w.link}</div>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="dp-print-muted">No other work logged.</p>
      )}
      <h3>Conclusion</h3>
      <p className="dp-print-pre">{p.summary?.trim() || '—'}</p>
    </section>
  );
}
