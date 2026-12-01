import { KeyboardEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchPipelinePage, fetchStageSummary, PipelineSortKey } from '../data/api';
import type { PipelineRow, Stage } from '../data/types';
import { outcomeLabel, STAGE_LABEL, STAGES } from '../data/types';
import { LeadDrawer } from '../components/LeadDrawer';
import { Card, Empty, ErrorBox, Loading, Pagination, ScorePill, StageBadge } from '../components/ui';
import { useFilters } from '../lib/filters';
import { fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const COLUMNS: { key: PipelineSortKey; label: string; num?: boolean; defaultAsc: boolean }[] = [
  { key: 'name', label: 'Name', defaultAsc: true },
  { key: 'brand', label: 'Brand', defaultAsc: true },
  { key: 'stage', label: 'Stage', defaultAsc: true },
  { key: 'score10', label: 'Score', num: true, defaultAsc: false },
  { key: 'attempts', label: 'Attempts', num: true, defaultAsc: false },
  { key: 'last_outcome', label: 'Last outcome', defaultAsc: true },
  { key: 'next_follow_up_at', label: 'Next follow-up', defaultAsc: true },
  { key: 'last_activity_at', label: 'Last activity', defaultAsc: false },
  { key: 'commission_eur', label: 'Commission', num: true, defaultAsc: false },
];

const isStage = (s: string | null): s is Stage => !!s && (STAGES as string[]).includes(s);

function followUpClass(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const now = Date.now();
  if (t < now - 2 * 86400_000) return 'overdue-text';
  if (t <= now) return 'due-text';
  return '';
}

export function PipelinePage() {
  const { brand } = useFilters();
  const [params, setParams] = useSearchParams();
  const stageParam = params.get('stage');
  const stage = isStage(stageParam) ? stageParam : null;
  const search = params.get('q') ?? '';

  const [searchInput, setSearchInput] = useState(search);
  const [sort, setSort] = useState<PipelineSortKey>('last_activity_at');
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<PipelineRow | null>(null);

  // Debounce the search box into the URL.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (searchInput.trim() === search) return;
      const next = new URLSearchParams(params);
      if (searchInput.trim()) next.set('q', searchInput.trim());
      else next.delete('q');
      setParams(next, { replace: true });
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchInput, search, params, setParams]);

  useEffect(() => setPage(0), [brand, stage, search, sort, ascending]);

  const summary = useAsync(() => fetchStageSummary(brand), [brand]);
  const table = useAsync(
    () => fetchPipelinePage({ brand, stage, search, sort, ascending, page }),
    [brand, stage, search, sort, ascending, page],
  );

  const setStage = (s: Stage | null) => {
    const next = new URLSearchParams(params);
    if (s && s !== stage) next.set('stage', s);
    else next.delete('stage');
    setParams(next);
  };

  const sortBy = (key: PipelineSortKey, defaultAsc: boolean) => {
    if (key === sort) setAscending((a) => !a);
    else {
      setSort(key);
      setAscending(defaultAsc);
    }
  };

  const rowKey = (e: KeyboardEvent, row: PipelineRow) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen(row);
    }
  };

  const refresh = () => {
    summary.reload();
    table.reload();
  };

  return (
    <div className="page">
      <h1 className="page-title">Pipeline</h1>

      <div className="stage-strip" role="group" aria-label="Filter by stage">
        <button type="button" className={`stage-tile ${stage === null ? 'on' : ''}`} aria-pressed={stage === null} onClick={() => setStage(null)}>
          <span className="stage-tile-label">All</span>
          <span className="stage-tile-count num">
            {summary.data ? fmtInt(Object.values(summary.data.counts).reduce((a, b) => a + b, 0)) : '–'}
          </span>
        </button>
        {STAGES.map((s) => (
          <button
            key={s}
            type="button"
            className={`stage-tile stage-tile-${s} ${stage === s ? 'on' : ''}`}
            aria-pressed={stage === s}
            onClick={() => setStage(s)}
          >
            <span className="stage-tile-label">{STAGE_LABEL[s]}</span>
            <span className="stage-tile-count num">
              {summary.loading && !summary.data ? <span className="skeleton skeleton-inline" /> : fmtInt(summary.data?.counts[s])}
            </span>
            {s === 'won' && summary.data && (
              <span className="stage-tile-extra num">{fmtEur(summary.data.wonCommission)}</span>
            )}
            {s === 'opportunity' && summary.data && (
              <span className="stage-tile-extra num">{fmtEur(summary.data.opportunityWeighted)} weighted</span>
            )}
          </button>
        ))}
      </div>
      {summary.error && <ErrorBox message={summary.error} onRetry={summary.reload} />}

      <Card
        title={stage ? `${STAGE_LABEL[stage]} leads` : 'All leads'}
        action={
          <label className="search">
            <span className="sr-only">Search by name</span>
            <input
              type="search"
              placeholder="Search by name"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </label>
        }
      >
        {table.error ? (
          <ErrorBox message={table.error} onRetry={table.reload} />
        ) : table.loading && !table.data ? (
          <Loading lines={10} />
        ) : !table.data?.rows.length ? (
          <Empty>
            {search
              ? `No leads match "${search}".`
              : stage
                ? `No leads in ${STAGE_LABEL[stage].toLowerCase()} right now.`
                : 'No leads yet: the browser scripts add them when a batch is loaded.'}
          </Empty>
        ) : (
          <>
            <div className={`table-wrap ${table.loading ? 'is-reloading' : ''}`}>
              <table className="data-table">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th
                        key={c.key}
                        scope="col"
                        className={c.num ? 'num' : ''}
                        aria-sort={sort === c.key ? (ascending ? 'ascending' : 'descending') : 'none'}
                      >
                        <button type="button" className="sort-btn" onClick={() => sortBy(c.key, c.defaultAsc)}>
                          {c.label}
                          <span className="sort-arrow" aria-hidden="true">
                            {sort === c.key ? (ascending ? '▲' : '▼') : ''}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.data.rows.map((r) => (
                    <tr
                      key={r.lead_key}
                      tabIndex={0}
                      className="click-row"
                      onClick={() => setOpen(r)}
                      onKeyDown={(e) => rowKey(e, r)}
                      aria-label={`Open ${r.name}`}
                    >
                      <td className="cell-name">{r.name}</td>
                      <td>{r.brand ?? <span className="muted">–</span>}</td>
                      <td>
                        <StageBadge stage={r.stage} />
                      </td>
                      <td className="num">
                        <ScorePill score={r.score10} />
                      </td>
                      <td className="num">{fmtInt(r.attempts)}</td>
                      <td>
                        {r.last_outcome || r.last_outcome_text ? outcomeLabel(r.last_outcome, r.last_outcome_text) : <span className="muted">–</span>}
                        {r.stage === 'lost' && r.last_reason_text && (
                          <div className="cell-sub">{r.last_reason_text}</div>
                        )}
                      </td>
                      <td className={`num ${r.stage === 'follow_up' ? followUpClass(r.next_follow_up_at) : ''}`}>
                        {fmtDateTime(r.next_follow_up_at)}
                      </td>
                      <td className="num">{fmtDateTime(r.last_activity_at)}</td>
                      <td className="num">{r.commission_eur ? fmtEur(Number(r.commission_eur)) : <span className="muted">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={table.data.total} onPage={setPage} />
          </>
        )}
      </Card>

      {open && <LeadDrawer lead={open} onClose={() => setOpen(null)} onChanged={refresh} />}
    </div>
  );
}
