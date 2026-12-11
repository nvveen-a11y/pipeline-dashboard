import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchDealsInRange, fetchGoals, fetchPrioritiesFor, fetchProducts, groupSales } from '../data/api';
import { SalesList } from '../components/Sales';
import type { DealRow, ProductRow } from '../data/types';
import { displayBrand } from '../data/types';
import { Card, Empty, ErrorBox, Loading, Progress } from '../components/ui';
import { useChartColors } from '../lib/theme';
import { useFilters } from '../lib/filters';
import { csvNumber, fmtEur, fmtInt, fmtMonth, fmtPct } from '../lib/format';
import { goalStatus } from '../lib/metrics';
import { addMonths, amsDate, expectedFraction, monthKey, monthRange } from '../lib/time';
import { useAsync } from '../lib/useAsync';


function productName(d: DealRow, products: Map<string, ProductRow>): string {
  const own = [d.product_group, d.tier_name].filter(Boolean).join(' ');
  if (own) return own;
  return (d.product_id && products.get(d.product_id)?.name) || 'Product not set';
}

const units = (d: DealRow) => Math.max(1, Number(d.qty ?? 1));

function byKey(deals: DealRow[], key: (d: DealRow) => string) {
  const m = new Map<string, { commission: number; sales: number }>();
  for (const d of deals) {
    const k = key(d);
    const cur = m.get(k) ?? { commission: 0, sales: 0 };
    m.set(k, { commission: cur.commission + Number(d.commission_eur ?? 0), sales: cur.sales + units(d) });
  }
  return [...m.entries()]
    .map(([name, v]) => ({ name, label: `${name} · ${v.sales} ${v.sales === 1 ? 'sale' : 'sales'}`, ...v }))
    .sort((a, b) => b.commission - a.commission);
}

function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Semicolons and decimal commas, so Excel in nl-NL opens it straight away. BOM for the € sign.
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function SmallBars({ data, label }: { data: { name: string; label: string; commission: number; sales: number }[]; label: string }) {
  const ch = useChartColors();
  const axis = { fontSize: 11, fill: ch.axis };
  if (!data.length) return <Empty>No deals in this month.</Empty>;
  return (
    <div className="chart" style={{ height: Math.max(120, data.length * 34 + 24) }} aria-label={label}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
          <CartesianGrid stroke={ch.grid} horizontal={false} />
          <XAxis type="number" tick={axis} tickLine={false} tickFormatter={(v: number) => fmtEur(v)} />
          <YAxis type="category" dataKey="label" width={170} tick={axis} tickLine={false} axisLine={false} />
          <Tooltip formatter={(v: number) => fmtEur(v, true)} {...ch.tooltip} />
          <Bar dataKey="commission" name="Commission" fill={ch.series[0]} radius={[0, 3, 3, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function EarnedPage() {
  const { brand } = useFilters();
  const thisMonth = monthKey(amsDate());
  const [month, setMonth] = useState(thisMonth);
  const range = monthRange(month);
  const prevRange = monthRange(addMonths(month, -1));

  const q = useAsync(
    async () => {
      const r = await Promise.all([fetchDealsInRange(range, brand), fetchDealsInRange(prevRange, brand), fetchGoals(), fetchProducts(false)]);
      const prio = await fetchPrioritiesFor(r[0].map((d) => d.lead_key ?? ''));
      return [...r, prio] as const;
    },
    [brand, month],
    { live: true },
  );

  const calc = useMemo(() => {
    if (!q.data) return null;
    const [deals, prev, goals, products, prio] = q.data;
    const pmap = new Map(products.map((p) => [p.id, p]));
    const total = deals.reduce((s, d) => s + Number(d.commission_eur ?? 0), 0);
    const value = deals.reduce((s, d) => s + Number(d.price_eur ?? 0), 0);
    const prevTotal = prev.reduce((s, d) => s + Number(d.commission_eur ?? 0), 0);
    const goal = goals.find((g) => g.period === 'month' && g.metric === 'commission_eur');
    return {
      deals,
      sales_list: groupSales(deals),
      prio,
      sales: deals.reduce((s, d) => s + units(d), 0),
      pmap,
      total,
      value,
      prevTotal,
      goal: goal ? Number(goal.target) : null,
      byGroup: byKey(deals, (d) => d.product_group || (d.product_id && pmap.get(d.product_id)?.product_group) || 'Other'),
      byBrand: byKey(deals, (d) => displayBrand(d.brand) || 'No brand'),
    };
  }, [q.data]);

  const changeMonth = (m: string) => {
    setMonth(m);

  };

  const fraction = month === thisMonth ? expectedFraction('month') : 1;
  const status = calc?.goal ? goalStatus(calc.total, calc.goal, fraction) : null;
  const diff = calc ? calc.total - calc.prevTotal : 0;

  const exportCsv = () => {
    if (!calc) return;
    downloadCsv(`earned-${month}.csv`, [
      ['Date', 'Lead', 'Brand', 'Product', 'Qty', 'Value (EUR)', 'Commission (EUR)'],
      ...calc.deals.map((d) => [
        d.won_at.slice(0, 10),
        d.lead_name ?? '',
        d.brand ?? '',
        productName(d, calc.pmap),
        d.qty ?? 1,
        csvNumber(Number(d.price_eur ?? 0)),
        csvNumber(Number(d.commission_eur ?? 0)),
      ]),
      ['Total', '', '', '', calc.sales, csvNumber(calc.value), csvNumber(calc.total)],
    ]);
  };


  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Earned</h1>
        <div className="toolbar month-picker" role="group" aria-label="Month">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => changeMonth(addMonths(month, -1))} aria-label="Previous month">
            ←
          </button>
          <label>
            <span className="sr-only">Month</span>
            <input type="month" value={month} max={thisMonth} onChange={(e) => e.target.value && changeMonth(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => changeMonth(addMonths(month, 1))}
            disabled={month >= thisMonth}
            aria-label="Next month"
          >
            →
          </button>
        </div>
      </div>
      {q.error && <ErrorBox message={q.error} onRetry={q.reload} />}

      <div className="earned-top">
        <section className="card earned-hero" aria-label="Commission earned">
          <h2 className="kpi-label">Commission earned · {fmtMonth(month)}</h2>
          {!calc ? (
            <Loading lines={3} />
          ) : (
            <>
              <div className="hero-pair">
                <div>
                  <div className="hero-value num money">{fmtEur(calc.total, true)}</div>
                  <div className="small muted">commission</div>
                </div>
                <div>
                  <div className="hero-value num">{fmtInt(calc.sales)}</div>
                  <div className="small muted">{calc.sales === 1 ? 'sale' : 'sales'} (products)</div>
                </div>
              </div>
              <div className="kpi-sub">
                {fmtInt(calc.sales)} {calc.sales === 1 ? 'sale' : 'sales'} (products sold) · value {fmtEur(calc.value)}
              </div>
              {calc.goal && status ? (
                <div className="kpi-goal">
                  <Progress value={calc.total} target={calc.goal} status={status} />
                  <span className={`kpi-goal-text goal-${status}`}>
                    {fmtPct(calc.total / calc.goal)} of the monthly goal {fmtEur(calc.goal)}
                    {month === thisMonth ? (status === 'good' ? ' · on target' : ' · behind') : ''}
                  </span>
                </div>
              ) : (
                <p className="muted small">No monthly commission goal set: add one under Settings.</p>
              )}
              <p className="small">
                {fmtMonth(addMonths(month, -1))}: {fmtEur(calc.prevTotal)}{' '}
                <span className={diff > 0 ? 'goal-good' : diff < 0 ? 'goal-bad' : 'muted'}>
                  ({diff >= 0 ? '+' : '−'}
                  {fmtEur(Math.abs(diff))})
                </span>
              </p>
            </>
          )}
        </section>
        <Card title="By product group">
          {!calc ? <Loading height={140} /> : <SmallBars data={calc.byGroup} label="Commission by product group" />}
        </Card>
        <Card title="By brand">
          {!calc ? <Loading height={140} /> : <SmallBars data={calc.byBrand} label="Commission by brand" />}
        </Card>
      </div>

      <Card
        title="Sales"
        action={
          <button type="button" className="btn btn-small" onClick={exportCsv} disabled={!calc?.deals.length}>
            Export CSV
          </button>
        }
      >
        {!calc ? (
          <Loading lines={6} />
        ) : !calc.deals.length ? (
          <Empty>No sales recorded in {fmtMonth(month)}. Sales come from Mark as sold in a deal, or from the Sales panel in HubSpot.</Empty>
        ) : (
          <>
            <SalesList sales={calc.sales_list} priorities={calc.prio} phones />
            <p className="sales-total">
              <span>
                <strong className="num">{fmtInt(calc.sales_list.length)}</strong> {calc.sales_list.length === 1 ? 'sale' : 'sales'} recorded ·{' '}
                <strong className="num">{fmtInt(calc.sales)}</strong> units
              </span>
              <span>
                Value <strong className="num">{fmtEur(calc.value, true)}</strong>
              </span>
              <span>
                Commission <strong className="num money">{fmtEur(calc.total, true)}</strong>
              </span>
            </p>
          </>
        )}
      </Card>
    </div>
  );
}
