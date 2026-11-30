import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CallNextItem, fetchCallNext, fetchDaily, fetchDealsDaily, fetchGoals } from '../data/api';
import type { GoalMetric, GoalRow, PipelineRow } from '../data/types';
import { outcomeLabel } from '../data/types';
import { KpiCard, KpiGoal } from '../components/KpiCard';
import { LeadDrawer } from '../components/LeadDrawer';
import { Card, Empty, ErrorBox, LeadLinks, Loading, ScorePill } from '../components/ui';
import { C } from '../lib/colors';
import { useFilters } from '../lib/filters';
import { fmtDateTime, fmtDayShort, fmtDec, fmtEur, fmtInt, fmtPct } from '../lib/format';
import { dailySeries, goalStatus, Totals, totals, workingDayAverages } from '../lib/metrics';
import {
  addDays,
  amsDate,
  expectedFraction,
  goalPeriodFor,
  last4FullWeeks,
  lastWorkingDays,
  minDate,
  periodLabel,
  periodRange,
  startOfMonth,
  startOfWeek,
} from '../lib/time';
import { useAsync } from '../lib/useAsync';

function reasonFor(item: CallNextItem): string {
  const l = item.lead;
  switch (item.kind) {
    case 'due':
    case 'overdue':
      return `Follow-up ${fmtDateTime(l.next_follow_up_at)}${l.last_note ? ` · ${l.last_note}` : ''}`;
    case 'new':
      return l.angle || l.label || 'New lead, not called yet';
    case 'attempted':
      return `${l.attempts} ${l.attempts === 1 ? 'attempt' : 'attempts'}, last: ${outcomeLabel(
        l.last_outcome,
        l.last_outcome_text,
      ).toLowerCase()}`;
  }
}

function CallNext({ onOpen }: { onOpen: (l: PipelineRow) => void }) {
  const { brand } = useFilters();
  const q = useAsync(() => fetchCallNext(brand), [brand]);
  return (
    <Card title="Call next" action={<Link to="/pipeline">Full pipeline</Link>}>
      {q.loading && !q.data ? (
        <Loading lines={8} />
      ) : q.error ? (
        <ErrorBox message={q.error} onRetry={q.reload} />
      ) : !q.data?.length ? (
        <Empty>Nothing to call right now: no due follow-ups, new leads or open retries.</Empty>
      ) : (
        <ol className="call-list">
          {q.data.map((item) => (
            <li key={item.lead.lead_key} className={`call-item call-${item.kind}`}>
              <div className="call-main">
                <button type="button" className="link-button call-name" onClick={() => onOpen(item.lead)}>
                  {item.lead.name}
                </button>
                {item.kind === 'overdue' && <span className="pill pill-bad">Overdue &gt; 2 days</span>}
                {item.kind === 'due' && <span className="pill pill-warn">Due</span>}
                <ScorePill score={item.lead.score10} />
              </div>
              <div className="call-reason">{reasonFor(item)}</div>
              <div className="call-foot">
                <span className="muted">{item.lead.brand ?? 'No brand'}</span>
                <LeadLinks hubspotId={item.lead.hubspot_record_id} website={item.lead.website} name={item.lead.name} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const WEEK_ROWS: { key: keyof Totals; label: string }[] = [
  { key: 'dials', label: 'Dials' },
  { key: 'connects', label: 'Conversations' },
  { key: 'mails_sent', label: 'Mails sent' },
  { key: 'follow_ups', label: 'Follow-ups' },
];

export function TodayPage() {
  const { brand, period } = useFilters();
  const [open, setOpen] = useState<PipelineRow | null>(null);
  const [callKey, setCallKey] = useState(0);

  const today = amsDate();
  const range = periodRange(period, today);
  const avgWindow = last4FullWeeks(today);
  const chartDays = lastWorkingDays(today, 15);
  const thisWeek = { from: startOfWeek(today), to: today };
  const lastWeek = { from: addDays(thisWeek.from, -7), to: addDays(thisWeek.from, -1) };
  const monthToDate = { from: startOfMonth(today), to: today };
  const fetchFrom = minDate(range.from, avgWindow.from, chartDays[0], monthToDate.from, lastWeek.from);

  const q = useAsync(
    () =>
      Promise.all([
        fetchDaily({ from: fetchFrom, to: today }, brand),
        fetchDealsDaily({ from: fetchFrom, to: today }, brand),
        fetchGoals(),
      ]),
    [brand, fetchFrom, today],
  );

  const calc = useMemo(() => {
    if (!q.data) return null;
    const [daily, deals, goals] = q.data;
    const goalOf = (p: GoalRow['period'], m: GoalMetric) => goals.find((g) => g.period === p && g.metric === m);
    return {
      t: totals(daily, deals, range),
      mtd: totals(daily, deals, monthToDate),
      avg: workingDayAverages(daily, deals, avgWindow),
      series: dailySeries(daily, chartDays).map((d) => ({ ...d, label: fmtDayShort(d.day) })),
      thisWeek: totals(daily, deals, thisWeek),
      lastWeek: totals(daily, deals, lastWeek),
      goalOf,
      hasAny: daily.length > 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, period]);

  const gp = goalPeriodFor(period);
  const fraction = expectedFraction(period, today);
  const goalFor = (m: GoalMetric, format: (n: number) => string): KpiGoal | null => {
    const g = calc?.goalOf(gp, m);
    return g && Number(g.target) > 0 ? { target: Number(g.target), fraction, format } : null;
  };
  const avgLine = (k: keyof Totals, f: (n: number) => string) =>
    calc?.avg.ready ? `Average ${f(calc.avg.perDay[k])} per working day (last 4 weeks)` : 'Average builds up after a week';

  const loading = q.loading && !q.data;
  const t = calc?.t;
  const monthGoal = calc?.goalOf('month', 'commission_eur');
  const mtdStatus =
    calc && monthGoal && Number(monthGoal.target) > 0
      ? goalStatus(calc.mtd.commission_eur, Number(monthGoal.target), expectedFraction('month', today))
      : null;

  return (
    <div className="page">
      <h1 className="page-title">
        Today{period !== 'today' && <span className="muted"> · {periodLabel(period).toLowerCase()}</span>}
      </h1>
      {q.error && <ErrorBox message={q.error} onRetry={q.reload} />}

      <div className="kpi-grid">
        <KpiCard
          label="Dials"
          loading={loading}
          value={t?.dials ?? 0}
          display={fmtInt(t?.dials)}
          goal={goalFor('dials', fmtInt)}
          average={avgLine('dials', fmtDec)}
        />
        <KpiCard
          label="Conversations"
          loading={loading}
          value={t?.connects ?? 0}
          display={fmtInt(t?.connects)}
          sub={<>Connect rate {t && t.dials > 0 ? fmtPct(t.connects / t.dials) : '–'}</>}
          goal={goalFor('connects', fmtInt)}
          average={avgLine('connects', fmtDec)}
        />
        <KpiCard
          label="Mails sent"
          loading={loading}
          value={t?.mails_sent ?? 0}
          display={fmtInt(t?.mails_sent)}
          goal={goalFor('mails_sent', fmtInt)}
          average={avgLine('mails_sent', fmtDec)}
        />
        <KpiCard
          label="Commission"
          loading={loading}
          value={t?.commission_eur ?? 0}
          display={fmtEur(t?.commission_eur)}
          sub={t ? `${fmtInt(t.deals)} ${t.deals === 1 ? 'deal' : 'deals'}` : undefined}
          goal={goalFor('commission_eur', (n) => fmtEur(n))}
          extra={
            calc && period !== 'month' ? (
              <div className={`kpi-mtd ${mtdStatus ? `goal-${mtdStatus}` : ''}`}>
                Month to date {fmtEur(calc.mtd.commission_eur)}
                {monthGoal ? ` of ${fmtEur(Number(monthGoal.target))}` : ''}
              </div>
            ) : null
          }
          average={avgLine('commission_eur', (n) => fmtEur(n))}
        />
      </div>

      <div className="two-col">
        <CallNext key={callKey} onOpen={setOpen} />
        <Card title="Activity" action={<Link to="/insights">Insights</Link>}>
          {loading ? (
            <Loading height={240} />
          ) : !calc?.hasAny ? (
            <Empty>No calls logged yet: the browser scripts send them as you call.</Empty>
          ) : (
            <>
              <p className="chart-caption">Dials and conversations, last 15 working days</p>
              <div className="chart" style={{ height: 240 }}>
                <ResponsiveContainer>
                  <ComposedChart data={calc.series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={C.divider} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.grey }} interval="preserveStartEnd" tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.grey }} tickLine={false} axisLine={false} />
                    <Tooltip formatter={(v: number) => fmtInt(v)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="dials" name="Dials" fill={C.navy} radius={[3, 3, 0, 0]} maxBarSize={28} />
                    <Line dataKey="connects" name="Conversations" stroke={C.green} strokeWidth={2} dot={{ r: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <table className="mini-table">
                <thead>
                  <tr>
                    <th scope="col"></th>
                    <th scope="col" className="num">This week</th>
                    <th scope="col" className="num">Last week</th>
                  </tr>
                </thead>
                <tbody>
                  {WEEK_ROWS.map((r) => {
                    const a = calc.thisWeek[r.key];
                    const b = calc.lastWeek[r.key];
                    return (
                      <tr key={r.key}>
                        <th scope="row">{r.label}</th>
                        <td className="num">
                          <strong>{fmtInt(a)}</strong>
                        </td>
                        <td className="num muted">{fmtInt(b)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="footnote">This week runs Monday to today; last week is the full week.</p>
            </>
          )}
        </Card>
      </div>

      {open && (
        <LeadDrawer lead={open} onClose={() => setOpen(null)} onChanged={() => setCallKey((k) => k + 1)} />
      )}
    </div>
  );
}
