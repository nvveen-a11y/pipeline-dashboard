import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, ResponsiveContainer, Tooltip } from 'recharts';
import { fetchSalesHero } from '../data/api';
import { useFilters } from '../lib/filters';
import { fmtDayShort, fmtEur, fmtInt, fmtMonth, fmtPct } from '../lib/format';
import { amsDate, monthKey } from '../lib/time';
import { useAsync } from '../lib/useAsync';
import { useCountUp } from '../lib/useCountUp';
import { ErrorBox } from './ui';

/** Sales this month, front and centre. Refreshes every 60 seconds; counts up when a sale lands. */
export function SalesHero() {
  const { brand } = useFilters();
  const q = useAsync(() => fetchSalesHero(brand), [brand]);
  const { reload } = q;

  useEffect(() => {
    const id = window.setInterval(reload, 60_000);
    return () => window.clearInterval(id);
  }, [reload]);

  const h = q.data;
  const { value: shown, bumped } = useCountUp(h?.sales);
  const diff = h ? h.sales - h.lastMonthToDate : 0;
  const dayNo = Number(amsDate().slice(8, 10));

  if (q.error && !h) return <ErrorBox message={q.error} onRetry={q.reload} />;

  return (
    <section className={`sales-hero ${bumped ? 'is-bumped' : ''}`} aria-label="Sales this month">
      <div className="hero-main">
        <p className="hero-eyebrow">Sales this month · {fmtMonth(monthKey())}</p>
        {!h ? (
          <span className="skeleton skeleton-line hero-skel" />
        ) : (
          <>
            <div className="hero-figure">
              <span className="hero-big num" aria-live="polite">
                {fmtInt(shown)}
              </span>
              <span className="hero-unit">{h.sales === 1 ? 'product sold' : 'products sold'}</span>
            </div>
            {h.goalSales != null && (
              <div className="hero-goal">
                <div className="hero-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, h.sales / h.goalSales) * 100)} aria-label="Sales goal">
                  <div style={{ width: `${Math.min(100, (h.sales / h.goalSales) * 100)}%` }} />
                </div>
                <span>
                  {fmtPct(h.sales / h.goalSales)} of {fmtInt(h.goalSales)} sales goal
                </span>
              </div>
            )}
            <p className="hero-compare">
              <strong className={diff > 0 ? 'up' : diff < 0 ? 'down' : ''}>
                {diff > 0 ? '+' : diff < 0 ? '−' : '±'}
                {fmtInt(Math.abs(diff))}
              </strong>{' '}
              vs last month at day {dayNo} ({fmtInt(h.lastMonthToDate)})
            </p>
          </>
        )}
      </div>

      <dl className="hero-side">
        <div>
          <dt>Commission this month</dt>
          <dd className="num">{h ? fmtEur(h.commission) : '…'}</dd>
          {h?.goalCommission != null && (
            <dd className="hero-sub">{fmtPct(h.commission / h.goalCommission)} of {fmtEur(h.goalCommission)}</dd>
          )}
        </div>
        <div>
          <dt>Value this month</dt>
          <dd className="num">{h ? fmtEur(h.value) : '…'}</dd>
        </div>
      </dl>

      <div className="hero-spark" aria-label="Sales per day this month">
        {h && (
          <ResponsiveContainer>
            <AreaChart data={h.perDay} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
              <Tooltip
                cursor={false}
                contentStyle={{ background: '#0F1B24', border: 'none', borderRadius: 6, color: '#fff', fontSize: 12 }}
                labelFormatter={(_, p) => (p?.[0] ? fmtDayShort((p[0].payload as { day: string }).day) : '')}
                formatter={(v: number) => [fmtInt(v), 'Sales']}
              />
              <Area type="monotone" dataKey="sales" stroke="#58FC73" strokeWidth={2} fill="#58FC73" fillOpacity={0.18} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
        <Link to="/earned" className="hero-link">
          Earned →
        </Link>
      </div>
    </section>
  );
}
