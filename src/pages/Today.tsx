import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { AttentionCard } from '../components/AttentionCard';
import { FollowUpCard } from '../components/FollowUpCard';
import { MailsHomeCard } from '../components/Mails';
import { ImportantNotesCard } from '../components/ImportantNotesCard';
import { ImportantMark } from '../lib/important';
import { displayBrand } from '../data/types';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  CallNextItem,
  fetchCallNext,
  fetchDaily,
  fetchDealsDaily,
  fetchGoals,
  fetchMoneySummary,
  fetchMoneyTop,
  fetchCriticalNow,
  fetchPrioritiesFor,
  fetchSalesInRange,
  fetchOpenPipelineSummary,
  fetchPriorityCounts,
  fetchQuickListCounts,
} from '../data/api';
import { PriorityDot } from '../components/Priority';
import { SalesHero } from '../components/SalesHero';
import { SalesList } from '../components/Sales';
import type { GoalMetric, GoalRow, OpportunityView, PipelineRow } from '../data/types';
import { OPP_STAGE_LABEL } from '../data/types';
import { DealDrawer } from '../components/DealDrawer';
import { outcomeLabel } from '../data/types';
import { KpiCard, KpiGoal } from '../components/KpiCard';
import { LeadDrawer } from '../components/LeadDrawer';
import { BrandChip, Card, Empty, ErrorBox, LeadLinks, Loading, ScorePill } from '../components/ui';
import { useChartColors } from '../lib/theme';
import { useFilters } from '../lib/filters';
import { fmtDate, fmtDateTime, fmtDayShort, fmtDec, fmtEur, fmtInt, fmtPct } from '../lib/format';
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
import { TourNudge } from '../components/TourNudge';
import { ContactCount } from '../lib/leadMails';

function reasonFor(item: CallNextItem): string {
  if (item.kind === 'next_step') {
    const o = item.opp;
    return `${o.next_step || 'Next step'} · ${fmtDateTime(o.next_step_at)} · ${OPP_STAGE_LABEL[o.stage]}`;
  }
  const l = item.lead;
  switch (item.kind) {
    case 'due':
    case 'overdue':
      return `Follow-up ${fmtDateTime(l.next_follow_up_at)}${l.last_note ? ` · ${l.last_note}` : ''}`;
    case 'new':
      return l.angle || l.label || 'New lead, not called yet';
    case 'attempted':
      return `Last: ${outcomeLabel(l.last_outcome, l.last_outcome_text).toLowerCase()}`;
  }
}

function CallNext({ onOpen, onOpenDeal }: { onOpen: (l: PipelineRow) => void; onOpenDeal: (o: OpportunityView) => void }) {
  const { brand } = useFilters();
  const q = useAsync(() => fetchCallNext(brand), [brand], { live: true });
  return (
    <Card title="Call next" action={<Link to="/pipeline">Full pipeline</Link>}>
      {q.loading && !q.data ? (
        <Loading lines={8} />
      ) : q.error ? (
        <ErrorBox message={q.error} onRetry={q.reload} />
      ) : !q.data?.length ? (
        <Empty>Nothing to call right now: no due next steps, follow-ups, new leads or open retries.</Empty>
      ) : (
        <ol className="call-list">
          {q.data
            // Critical leads have their own list above.
            .filter((item) => (item.kind === 'next_step' ? item.priority : item.lead.priority) !== 'critical')
            .map((item) =>
            item.kind === 'next_step' ? (
              <li key={`opp-${item.opp.id}`} className={`call-item ${item.overdue ? 'call-overdue' : 'call-due'}`}>
                <div className="call-main">
                  <button type="button" className="link-button call-name" onClick={() => onOpenDeal(item.opp)}>
                    <PriorityDot priority={item.priority} />
                    <GapMark leadKey={item.opp.lead_key} />
                    <AttentionFlag leadKey={item.opp.lead_key} />
                    {item.opp.lead_name}
                  </button>
                  <ImportantMark leadKey={item.opp.lead_key} />
                  <span className={`pill ${item.overdue ? 'pill-bad' : 'pill-warn'}`}>
                    {item.overdue ? 'Next step overdue' : 'Next step due'}
                  </span>
                  {item.opp.commission_eur ? (
                    <span className="pill pill-good">{fmtEur(Number(item.opp.commission_eur))}</span>
                  ) : null}
                </div>
                <div className="call-reason">{reasonFor(item)}</div>
                <div className="call-foot">
                  <span className="muted">{displayBrand(item.opp.brand) ?? 'No brand'}</span>
                  <LeadLinks hubspotId={item.opp.hubspot_record_id} website={null} name={item.opp.lead_name} phone={item.phone} />
                </div>
              </li>
            ) : (
              <li key={item.lead.lead_key} className={`call-item call-${item.kind}`}>
                <div className="call-main">
                  <button type="button" className="link-button call-name" onClick={() => onOpen(item.lead)}>
                    <PriorityDot priority={item.lead.priority} />
                    <GapMark leadKey={item.lead.lead_key} />
                    <AttentionFlag leadKey={item.lead.lead_key} />
                    {item.lead.name}
                  </button>
                  <ImportantMark leadKey={item.lead.lead_key} />
                  {item.kind === 'overdue' && <span className="pill pill-bad">Overdue &gt; 2 days</span>}
                  {item.kind === 'due' && <span className="pill pill-warn">Due</span>}
                  <ScorePill score={item.lead.effective_score10 ?? item.lead.score10} mine={item.lead.my_score10 != null} batchScore={item.lead.score10} />
                </div>
                <div className="call-reason">
                  {item.kind === 'attempted' && (
                    <>
                      <ContactCount leadKey={item.lead.lead_key} attempts={item.lead.attempts} />
                      {' · '}
                    </>
                  )}
                  {reasonFor(item)}
                </div>
                <div className="call-foot">
                  <span className="muted">{displayBrand(item.lead.brand) ?? 'No brand'}</span>
                  <LeadLinks hubspotId={item.lead.hubspot_record_id} website={item.lead.website} name={item.lead.name} phone={item.lead.phone} />
                </div>
              </li>
            ),
          )}
        </ol>
      )}
    </Card>
  );
}

/** "Start with 3 critical, then 5 hot · 4 follow-ups due" — same counts as the Pipeline chips. */
function PlanForToday({ reloadKey }: { reloadKey: number }) {
  const { brand } = useFilters();
  const q = useAsync(() => Promise.all([fetchPriorityCounts(brand), fetchQuickListCounts(brand, '')]), [brand, reloadKey], { live: true });
  if (q.error) return <ErrorBox message={q.error} onRetry={q.reload} />;
  if (!q.data) return <p className="plan-line"><span className="skeleton skeleton-inline" style={{ width: 320 }} /></p>;
  const [p, lists] = q.data;
  const parts: { to: string; text: string }[] = [];
  if (p.critical) parts.push({ to: '/pipeline?p=critical', text: `${fmtInt(p.critical)} critical` });
  if (p.hot) parts.push({ to: '/pipeline?p=hot', text: `${fmtInt(p.hot)} hot` });
  return (
    <p className="plan-line">
      <span className="plan-label">Plan for today</span>
      {parts.length ? (
        <>
          Start with <Link to={parts[0].to}>{parts[0].text}</Link>
          {parts[1] && (
            <>
              , then <Link to={parts[1].to}>{parts[1].text}</Link>
            </>
          )}
        </>
      ) : (
        <span>No critical or hot leads: nicely done</span>
      )}
      {' · '}
      <Link to="/pipeline?list=due">
        {fmtInt(lists.due)} {lists.due === 1 ? 'follow-up' : 'follow-ups'} due
      </Link>
    </p>
  );
}

function CriticalNow({ onOpen, reloadKey }: { onOpen: (l: PipelineRow) => void; reloadKey: number }) {
  const { brand } = useFilters();
  const q = useAsync(() => fetchCriticalNow(brand, 7), [brand, reloadKey], { live: true });
  return (
    <Card
      title={
        <>
          <span className="prio-dot" style={{ background: '#C92A2A' }} aria-hidden="true" />
          Critical now
        </>
      }
      action={<Link to="/pipeline?p=critical">All critical</Link>}
      className="critical-card"
    >
      {q.loading && !q.data ? (
        <Loading lines={4} />
      ) : q.error ? (
        <ErrorBox message={q.error} onRetry={q.reload} />
      ) : !q.data?.length ? (
        <Empty>No critical leads: nicely done.</Empty>
      ) : (
        <ol className="call-list">
          {q.data.map((r) => (
            <li key={r.lead_key} className="call-item call-critical">
              <div className="call-main">
                <button type="button" className="link-button call-name" onClick={() => onOpen(r)}>
                  <GapMark leadKey={r.lead_key} />
                  <AttentionFlag leadKey={r.lead_key} />
                  {r.name}
                </button>
                <ImportantMark leadKey={r.lead_key} />
                {r.deal_open && r.opportunity_commission_eur != null && (
                  <span className="pill pill-good">{fmtEur(Number(r.opportunity_commission_eur))}</span>
                )}
              </div>
              <div className="call-reason">{r.priority_reason}</div>
              <div className="call-foot">
                <BrandChip brand={r.brand} />
                <LeadLinks hubspotId={r.hubspot_record_id} website={null} name={r.name} phone={r.phone} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** This month's sales, one row per sale, with Edit and Remove. */
function SalesThisMonthList() {
  const { brand } = useFilters();
  const today = amsDate();
  const q = useAsync(
    async () => {
      const sales = await fetchSalesInRange({ from: startOfMonth(today), to: today }, brand);
      const prio = await fetchPrioritiesFor(sales.map((s) => s.lead_key));
      return { sales, prio };
    },
    [brand, today],
    { live: true },
  );
  return (
    <Card title="Sales this month" action={<Link to="/earned">Earned</Link>} className="sales-card">
      {q.loading && !q.data ? (
        <Loading lines={3} />
      ) : q.error ? (
        <ErrorBox message={q.error} onRetry={q.reload} />
      ) : (
        <SalesList sales={q.data?.sales ?? []} priorities={q.data?.prio} phones empty="No sales yet this month: they show up here as soon as you mark a deal as sold." />
      )}
    </Card>
  );
}

function OpenPipelineCard() {
  const { brand } = useFilters();
  const navigate = useNavigate();
  const q = useAsync(() => fetchOpenPipelineSummary(brand), [brand], { live: true });
  return (
    <button type="button" className="card kpi kpi-slim kpi-link" onClick={() => navigate('/opportunities')} aria-label="Open pipeline: go to opportunities">
      <span className="kpi-label">Open pipeline</span>
      {q.loading && !q.data ? (
        <span className="skeleton skeleton-line" style={{ width: '70%' }} />
      ) : q.error ? (
        <span className="goal-bad small">{q.error}</span>
      ) : (
        <>
          <span className="kpi-value num">{fmtEur(q.data?.weighted)}</span>
          <span className="kpi-sub">weighted</span>
          <span className="kpi-avg">
            {fmtEur(q.data?.total)} total · {fmtInt(q.data?.count)} {q.data?.count === 1 ? 'deal' : 'deals'}
          </span>
        </>
      )}
    </button>
  );
}

function ClosingThisWeek({ onOpen, reloadKey }: { onOpen: (l: PipelineRow) => void; reloadKey: number }) {
  const { brand } = useFilters();
  const q = useAsync(() => Promise.all([fetchMoneyTop(brand, 5), fetchMoneySummary(brand)]), [brand, reloadKey], { live: true });
  const [rows, sum] = q.data ?? [[], null];
  return (
    <Card
      className="closing-card"
      title={
        <>
          Closing this week
          {sum && <span className="muted"> · {fmtEur(sum.weighted)} weighted</span>}
        </>
      }
      action={<Link to="/pipeline?list=money">{sum ? `All ${fmtInt(sum.count)}` : 'All'}</Link>}
    >
      {q.loading && !q.data ? (
        <Loading lines={3} />
      ) : q.error ? (
        <ErrorBox message={q.error} onRetry={q.reload} />
      ) : !rows.length ? (
        <Empty>No deals expected to close this week: set an expected close date or a next step on an opportunity.</Empty>
      ) : (
        <ul className="closing-list">
          {rows.map((r) => (
            <li key={r.lead_key} className="closing-item">
              <button type="button" className="closing-row" onClick={() => onOpen(r)}>
                <span className="closing-name">
                  <strong>
                    <PriorityDot priority={r.priority} />
                    <GapMark leadKey={r.lead_key} />
                    <AttentionFlag leadKey={r.lead_key} />
                    {r.name}
                    <ImportantMark leadKey={r.lead_key} inert />
                  </strong>
                  <span className="muted small">
                    {r.opportunity_stage ? OPP_STAGE_LABEL[r.opportunity_stage] : ''}
                    {r.opportunity_probability != null ? ` · ${r.opportunity_probability} %` : ''}
                    {r.opportunity_products ? ` · ${r.opportunity_products}` : ''}
                  </span>
                </span>
                <span className={`small ${r.opportunity_expected_close && r.opportunity_expected_close < amsDate() ? 'overdue-text' : 'muted'}`}>
                  {r.opportunity_expected_close ? `Close ${fmtDate(r.opportunity_expected_close)}` : r.opportunity_next_step || ''}
                </span>
                <span className="num closing-money">
                  <strong className="money">{fmtEur(Number(r.opportunity_commission_eur ?? 0))}</strong>
                  <span className="muted small"> · {fmtEur(Number(r.opportunity_weighted_eur ?? 0))} weighted</span>
                </span>
              </button>
              <LeadLinks hubspotId={r.hubspot_record_id} website={null} name={r.name} phone={r.phone} />
            </li>
          ))}
        </ul>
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
  const ch = useChartColors();
  const { brand, period } = useFilters();
  const [open, setOpen] = useState<PipelineRow | null>(null);
  const [openDeal, setOpenDeal] = useState<OpportunityView | null>(null);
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
    { live: true },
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
      <TourNudge />
      <AttentionCard />
      <MailsHomeCard />
      <FollowUpCard />
      <SalesHero />
      <PlanForToday reloadKey={callKey} />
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
          label="Earned"
          loading={loading}
          value={t?.commission_eur ?? 0}
          display={fmtEur(t?.commission_eur)}
          sub={t ? `${fmtInt(t.sales)} ${t.sales === 1 ? 'sale' : 'sales'}` : undefined}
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
        <OpenPipelineCard />
      </div>

      <SalesThisMonthList />
      <ClosingThisWeek onOpen={setOpen} reloadKey={callKey} />

      <ImportantNotesCard />

      <div className="two-col">
        <div className="col-stack">
          <CriticalNow onOpen={setOpen} reloadKey={callKey} />
          <CallNext key={callKey} onOpen={setOpen} onOpenDeal={setOpenDeal} />
        </div>
        <Card title="Activity" action={<Link to="/insights">Insights</Link>}>
          {loading ? (
            <Loading height={240} />
          ) : !calc?.hasAny ? (
            <Empty>No calls logged yet — they appear here as soon as you log your first call with the HubSpot card.</Empty>
          ) : (
            <>
              <p className="chart-caption">Dials and conversations, last 15 working days</p>
              <div className="chart" style={{ height: 240 }}>
                <ResponsiveContainer>
                  <ComposedChart data={calc.series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={ch.grid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: ch.axis }} interval="preserveStartEnd" tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: ch.axis }} tickLine={false} axisLine={false} />
                    <Tooltip formatter={(v: number) => fmtInt(v)} {...ch.tooltip} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="dials" name="Dials" fill={ch.bar} radius={[3, 3, 0, 0]} maxBarSize={28} />
                    <Line dataKey="connects" name="Conversations" stroke={ch.line} strokeWidth={2} dot={{ r: 2 }} />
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

      {openDeal && (
        <DealDrawer
          leadName={openDeal.lead_name}
          brand={openDeal.brand}
          hubspotId={openDeal.hubspot_record_id}
          onClose={() => setOpenDeal(null)}
          onChanged={() => setCallKey((k) => k + 1)}
        />
      )}
      {open && (
        <LeadDrawer lead={open} onClose={() => setOpen(null)} onChanged={() => setCallKey((k) => k + 1)} />
      )}
    </div>
  );
}
