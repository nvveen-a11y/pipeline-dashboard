import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchDaily, fetchDealsDaily, fetchInsightEvents } from '../data/api';
import { CONVERSATION_OUTCOMES, Outcome } from '../data/types';
import { Card, Empty, ErrorBox, Loading } from '../components/ui';
import { useChartColors } from '../lib/theme';
import { useFilters } from '../lib/filters';
import { fmtDayShort, fmtInt, fmtPct } from '../lib/format';
import { totals, weeklyOutcomes } from '../lib/metrics';
import { amsDate, amsHour, periodLabel, periodRange } from '../lib/time';
import { useAsync } from '../lib/useAsync';


function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="funnel">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : null;
        return (
          <li key={s.label}>
            <div className="funnel-label">
              <span>{s.label}</span>
              <span className="num">
                <strong>{fmtInt(s.value)}</strong>
                {prev != null && <span className="muted"> · {prev > 0 ? fmtPct(s.value / prev) : '–'}</span>}
              </span>
            </div>
            <div className="funnel-track">
              <div
                className={`funnel-bar ${i === steps.length - 1 ? 'funnel-won' : ''}`}
                style={{ width: `${(s.value / max) * 100}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function InsightsPage() {
  const ch = useChartColors();
  const axis = { fontSize: 11, fill: ch.axis };
  const { brand, period } = useFilters();
  const today = amsDate();
  const range = periodRange(period, today);

  const q = useAsync(
    () => Promise.all([fetchDaily(range, brand), fetchDealsDaily(range, brand), fetchInsightEvents(range, brand)]),
    [brand, range.from, range.to],
    { live: true },
  );

  const calc = useMemo(() => {
    if (!q.data) return null;
    const [daily, deals, events] = q.data;
    const t = totals(daily, deals, range);

    const reasons = new Map<string, number>();
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, label: `${h}:00`, calls: 0, conversations: 0 }));
    for (const e of events) {
      if (e.kind === 'outcome' && e.outcome === 'not_interested') {
        const r = e.reason_text?.trim() || 'No reason given';
        reasons.set(r, (reasons.get(r) ?? 0) + 1);
      }
      const h = amsHour(new Date(e.occurred_at));
      if (e.kind === 'call_start') hours[h].calls++;
      else if (e.kind === 'outcome' && CONVERSATION_OUTCOMES.includes(e.outcome as Outcome)) hours[h].conversations++;
    }
    const used = hours.filter((h) => h.calls > 0 || h.conversations > 0);
    const first = used.length ? Math.min(8, used[0].hour) : 8;
    const last = used.length ? Math.max(18, used[used.length - 1].hour) : 18;

    return {
      t,
      hasActivity: daily.some((r) => r.dials > 0 || r.leads_worked > 0),
      weeks: weeklyOutcomes(daily, deals, range).map((w) => ({ ...w, label: `wk ${fmtDayShort(w.week)}` })),
      reasons: [...reasons.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      hours: hours.slice(first, last + 1),
      hasCalls: used.length > 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  const loading = q.loading && !q.data;
  const noData = <Empty>No calls logged in this period — they appear here as soon as you log a call with the HubSpot card.</Empty>;

  return (
    <div className="page">
      <h1 className="page-title">
        Insights <span className="muted">· {periodLabel(period).toLowerCase()}</span>
      </h1>
      {q.error && <ErrorBox message={q.error} onRetry={q.reload} />}

      <div className="grid-2">
        <Card title="Funnel">
          {loading ? (
            <Loading height={200} />
          ) : !calc?.hasActivity ? (
            noData
          ) : (
            <>
              <Funnel
                steps={[
                  { label: 'Leads worked', value: calc.t.leads_worked },
                  { label: 'Conversations', value: calc.t.connects },
                  { label: 'Follow-ups', value: calc.t.follow_ups },
                  { label: 'Sales', value: calc.t.sales },
                ]}
              />
              <p className="footnote">Percentages are conversion from the step above. Leads worked counts each lead once per day.</p>
            </>
          )}
        </Card>

        <Card title="Outcomes per week">
          {loading ? (
            <Loading height={240} />
          ) : !calc?.weeks.length ? (
            noData
          ) : (
            <div className="chart" style={{ height: 260 }}>
              <ResponsiveContainer>
                <BarChart data={calc.weeks} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke={ch.grid} vertical={false} />
                  <XAxis dataKey="label" tick={axis} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v: number) => fmtInt(v)} {...ch.tooltip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="voicemail" name="Voicemail" stackId="o" fill={ch.series[1]} maxBarSize={48} />
                  <Bar dataKey="no_answer" name="No answer / busy" stackId="o" fill={ch.series[3]} maxBarSize={48} />
                  <Bar dataKey="mails" name="Mails sent" stackId="o" fill={ch.series[2]} maxBarSize={48} />
                  <Bar dataKey="not_interested" name="Not interested" stackId="o" fill={ch.series[4]} maxBarSize={48} />
                  <Bar dataKey="won" name="Sales" stackId="o" fill={ch.series[0]} maxBarSize={48} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Top reasons for not interested">
          {loading ? (
            <Loading height={240} />
          ) : !calc?.reasons.length ? (
            <Empty>No "not interested" outcomes logged in this period.</Empty>
          ) : (
            <div className="chart" style={{ height: Math.max(160, calc.reasons.length * 36 + 30) }}>
              <ResponsiveContainer>
                <BarChart data={calc.reasons} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid stroke={ch.grid} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={axis} tickLine={false} />
                  <YAxis type="category" dataKey="reason" width={170} tick={axis} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v: number) => fmtInt(v)} {...ch.tooltip} />
                  <Bar dataKey="count" name="Leads" fill={ch.series[4]} radius={[0, 3, 3, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Calls per hour of day">
          {loading ? (
            <Loading height={240} />
          ) : !calc?.hasCalls ? (
            noData
          ) : (
            <>
              <div className="chart" style={{ height: 260 }}>
                <ResponsiveContainer>
                  <ComposedChart data={calc.hours} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke={ch.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axis} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
                    <Tooltip
                      {...ch.tooltip}
                      formatter={(v: number, name: string) => [fmtInt(v), name]}
                      labelFormatter={(label: string, payload) => {
                        const p = payload?.[0]?.payload as { calls: number; conversations: number } | undefined;
                        return p && p.calls > 0 ? `${label} · connect rate ${fmtPct(p.conversations / p.calls)}` : label;
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="calls" name="Calls" fill={ch.bar} radius={[3, 3, 0, 0]} maxBarSize={28} />
                    <Line dataKey="conversations" name="Conversations" stroke={ch.line} strokeWidth={2} dot={{ r: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p className="footnote">Hours in Amsterdam time. Hover a bar to see its connect rate.</p>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
