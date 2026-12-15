import { GapMark, useGaps } from '../lib/gaps';
import { AttentionFlag, useAttention } from '../lib/attention';
import { ImportantMark, useImportant } from '../lib/important';
import { contactTitle, MailsCell, useLeadMails } from '../lib/leadMails';
import { KeyboardEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  dueAt,
  fetchMoneySummary,
  fetchPipelinePage,
  fetchPriorityCounts,
  fetchQuickListCounts,
  fetchStageSummary,
  KeyFilter,
  PipelineSortKey,
} from '../data/api';
import type { PipelineRow, Priority, QuickList, Stage } from '../data/types';
import { isPriority, OPP_STAGE_LABEL, outcomeLabel, PRIORITIES, QUICK_LISTS, STAGE_LABEL, STAGES } from '../data/types';
import { PriorityBoard } from '../components/PriorityBoard';
import { PriorityHelp, PriorityPill } from '../components/Priority';
import { LeadDrawer } from '../components/LeadDrawer';
import { ScheduleButton } from '../lib/schedule';
import { BrandChip, Card, Empty, ErrorBox, LeadLinks, Loading, Pagination, ScorePill, StageBadge } from '../components/ui';
import { useFilters } from '../lib/filters';
import { fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const COLUMNS: { key: PipelineSortKey; label: string; num?: boolean; defaultAsc: boolean }[] = [
  { key: 'priority_rank', label: 'Priority', defaultAsc: true },
  { key: 'name', label: 'Name', defaultAsc: true },
  { key: 'brand', label: 'Brand', defaultAsc: true },
  { key: 'stage', label: 'Stage', defaultAsc: true },
  { key: 'effective_score10', label: 'Score', num: true, defaultAsc: false },
  { key: 'opportunity_commission_eur', label: 'Potential', num: true, defaultAsc: false },
  { key: 'attempts', label: 'Attempts', num: true, defaultAsc: false },
  { key: 'mails_sent', label: 'Emails', num: true, defaultAsc: false },
  { key: 'last_outcome', label: 'Last outcome', defaultAsc: true },
  { key: 'next_due_at', label: 'Next follow-up', defaultAsc: true },
  { key: 'last_activity_at', label: 'Last activity', defaultAsc: false },
  { key: 'commission_eur', label: 'Earned', num: true, defaultAsc: false },
];

const isStage = (s: string | null): s is Stage => !!s && (STAGES as string[]).includes(s);
const isList = (s: string | null): s is QuickList => !!s && QUICK_LISTS.some((l) => l.key === s);

function lateClass(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const now = Date.now();
  if (t < now - 2 * 86400_000) return 'overdue-text';
  if (t <= now) return 'due-text';
  return '';
}

/**
 * Next follow-up: v_priority's next_due_at, the earlier of the follow-up and the
 * opportunity's next step, with a "Deal" tag when it is the next step.
 */
function NextCell({ r }: { r: PipelineRow }) {
  const due = r.next_due_at ?? dueAt(r);
  if (!due) return <span className="muted">–</span>;
  const followUp = r.next_follow_up_at && r.stage !== 'won' ? r.next_follow_up_at : null;
  const isStep =
    !!r.opportunity_next_step_at &&
    (!followUp || new Date(r.opportunity_next_step_at).getTime() <= new Date(followUp).getTime()) &&
    Math.abs(new Date(r.opportunity_next_step_at).getTime() - new Date(due).getTime()) < 60_000;
  return (
    <span className={lateClass(due)}>
      {fmtDateTime(due)}
      {isStep && (
        <span className="deal-tag" title={r.opportunity_next_step ?? 'Next step on the deal'}>
          Deal
        </span>
      )}
      {isStep && r.opportunity_next_step && <div className="cell-sub">{r.opportunity_next_step}</div>}
    </span>
  );
}

export function PipelinePage() {
  const { brand } = useFilters();
  const [params, setParams] = useSearchParams();
  const stageParam = params.get('stage');
  const stage = isStage(stageParam) ? stageParam : null;
  const listParam = params.get('list');
  const list = isList(listParam) ? listParam : null;
  const search = params.get('q') ?? '';
  const priorities = (params.get('p') ?? '').split(',').filter(isPriority) as Priority[];
  const pKey = priorities.join(',');
  const view = params.get('view') === 'board' ? 'board' : 'table';
  const [boardKey, setBoardKey] = useState(0);

  const [searchInput, setSearchInput] = useState(search);
  const [sort, setSort] = useState<PipelineSortKey | null>(null);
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

  // "Important note" filter: only leads with an open important note.
  const { map: importantMap } = useImportant();
  const impOnly = params.get('imp') === '1';
  // "⚑ Needs attention" filter: only flagged leads. Both filters on = leads in both.
  const { map: attentionMap } = useAttention();
  const attOnly = params.get('att') === '1';
  // "↻ Needs follow-up" filter (?filter=needs-follow-up): spoken-to leads with no follow-up left.
  const { keys: gapKeys, loaded: gapsLoaded } = useGaps();
  const gapOnly = params.get('filter') === 'needs-follow-up';
  // "✉ Mailed" / "Not mailed yet" (?mail=yes|no): leads with or without an email sent.
  const { map: mailMap, keys: mailedKeys, loaded: mailsLoaded, version: mailsVersion } = useLeadMails();
  const mailParam = params.get('mail');
  const mailFilter = mailParam === 'yes' || mailParam === 'no' ? mailParam : null;
  const keySets = [
    impOnly ? new Set(importantMap.keys()) : null,
    attOnly ? new Set(attentionMap.keys()) : null,
    gapOnly ? gapKeys : null,
    mailFilter === 'yes' ? mailedKeys : null,
  ].filter(Boolean) as Set<string>[];
  let incl: string[] | null = keySets.length ? [...keySets[0]].filter((k) => keySets.every((s) => s.has(k))) : null;
  if (incl && mailFilter === 'no') incl = incl.filter((k) => !mailedKeys.has(k));
  const leadKeys: KeyFilter | null = incl
    ? incl.sort()
    : mailFilter === 'no'
    ? { not: [...mailedKeys].sort() }
    : null;
  const impKeysStr = leadKeys === null ? null : JSON.stringify(leadKeys);
  const toggleMail = (v: 'yes' | 'no') => {
    const next = new URLSearchParams(params);
    if (mailFilter === v) next.delete('mail');
    else next.set('mail', v);
    setParams(next);
  };
  const toggleAttention = () => {
    const next = new URLSearchParams(params);
    if (attOnly) next.delete('att');
    else next.set('att', '1');
    setParams(next);
  };
  const toggleGaps = () => {
    const next = new URLSearchParams(params);
    if (gapOnly) next.delete('filter');
    else next.set('filter', 'needs-follow-up');
    setParams(next);
  };
  const toggleImportant = () => {
    const next = new URLSearchParams(params);
    if (impOnly) next.delete('imp');
    else next.set('imp', '1');
    setParams(next);
  };

  useEffect(() => setPage(0), [brand, stage, list, search, sort, ascending, pKey, impKeysStr]);
  useEffect(() => setSort(null), [list]);

  const summary = useAsync(() => fetchStageSummary(brand, leadKeys), [brand, impKeysStr], { live: true });
  const counts = useAsync(() => fetchQuickListCounts(brand, search, priorities, leadKeys), [brand, search, pKey, impKeysStr], { live: true });
  const prioCounts = useAsync(() => fetchPriorityCounts(brand, search, list, leadKeys), [brand, search, list, impKeysStr], { live: true });
  const money = useAsync(
    () => (list === 'money' ? fetchMoneySummary(brand, search, priorities, leadKeys) : Promise.resolve(null)),
    [brand, search, list, pKey, impKeysStr],
    { live: true },
  );
  const table = useAsync(
    () =>
      view === 'board'
        ? Promise.resolve(null)
        : fetchPipelinePage({ brand, stage, list, priorities, leadKeys, mails: mailMap, search, sort, ascending, page }),
    [brand, stage, list, search, sort, ascending, page, pKey, view, impKeysStr, sort === 'mails_sent' ? mailsVersion : ''],
    { live: true },
  );

  // A quick list and a stage filter are exclusive, so the chip counts always match the table.
  const setFilter = (key: 'stage' | 'list', value: string | null) => {
    const next = new URLSearchParams(params);
    next.delete('stage');
    next.delete('list');
    if (value && value !== params.get(key)) next.set(key, value);
    setParams(next);
  };

  const togglePriority = (p: Priority) => {
    const next = new URLSearchParams(params);
    const set = new Set(priorities);
    if (set.has(p)) set.delete(p);
    else set.add(p);
    const value = PRIORITIES.map((x) => x.key).filter((k) => set.has(k)).join(',');
    if (value) next.set('p', value);
    else next.delete('p');
    setParams(next);
  };

  const setView = (v: 'table' | 'board') => {
    const next = new URLSearchParams(params);
    if (v === 'board') next.set('view', 'board');
    else next.delete('view');
    setParams(next, { replace: true });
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
    counts.reload();
    money.reload();
    table.reload();
    prioCounts.reload();
    setBoardKey((k) => k + 1);
  };

  const listInfo = QUICK_LISTS.find((l) => l.key === list);

  return (
    <div className="page">
      <h1 className="page-title">Pipeline</h1>

      <div className="quick-lists" role="group" aria-label="Quick lists">
        <button type="button" className={`chip ${!list ? 'on' : ''}`} aria-pressed={!list} onClick={() => setFilter('list', null)}>
          All <span className="chip-count num">{counts.data ? fmtInt(counts.data.all) : '…'}</span>
        </button>
        {QUICK_LISTS.map((l) => (
          <button
            key={l.key}
            type="button"
            className={`chip chip-${l.key} ${list === l.key ? 'on' : ''}`}
            aria-pressed={list === l.key}
            onClick={() => setFilter('list', l.key)}
          >
            {l.label} <span className="chip-count num">{counts.data ? fmtInt(counts.data[l.key]) : '…'}</span>
          </button>
        ))}
        <button
          type="button"
          className={`chip gap-chip ${gapOnly ? 'on' : ''}`}
          aria-pressed={gapOnly}
          onClick={toggleGaps}
          title="Leads you spoke to (callback booked or a deal) that have no follow-up left"
        >
          <span aria-hidden="true">↻</span> Needs follow-up <span className="chip-count num">{gapsLoaded ? fmtInt(gapKeys.size) : '…'}</span>
        </button>
        <button
          type="button"
          className={`chip mail-chip ${mailFilter === 'yes' ? 'on' : ''}`}
          aria-pressed={mailFilter === 'yes'}
          onClick={() => toggleMail('yes')}
          title="Leads you sent at least one email"
        >
          <span aria-hidden="true">✉</span> Mailed <span className="chip-count num">{mailsLoaded ? fmtInt(mailedKeys.size) : '…'}</span>
        </button>
        <button
          type="button"
          className={`chip mail-chip ${mailFilter === 'no' ? 'on' : ''}`}
          aria-pressed={mailFilter === 'no'}
          onClick={() => toggleMail('no')}
          title="Leads that have not had an email yet"
        >
          Not mailed yet
        </button>
      </div>
      {counts.error && <ErrorBox message={counts.error} onRetry={counts.reload} />}

      <div className="prio-bar">
        <div className="prio-chips" role="group" aria-label="Priority (pick one or more)">
          {PRIORITIES.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`chip prio-chip ${priorities.includes(p.key) ? 'on' : ''}`}
              aria-pressed={priorities.includes(p.key)}
              style={priorities.includes(p.key) ? { background: p.color, borderColor: p.color } : undefined}
              onClick={() => togglePriority(p.key)}
            >
              <span className="prio-dot" style={{ background: priorities.includes(p.key) ? '#fff' : p.color }} aria-hidden="true" />
              {p.label} <span className="chip-count num">{prioCounts.data ? fmtInt(prioCounts.data[p.key]) : '…'}</span>
            </button>
          ))}
          <button
            type="button"
            className={`chip imp-chip ${impOnly ? 'on' : ''}`}
            aria-pressed={impOnly}
            onClick={toggleImportant}
            title="Only leads with an open important note"
          >
            <span className="imp-mark" aria-hidden="true">
              !
            </span>
            Important note <span className="chip-count num">{fmtInt(importantMap.size)}</span>
          </button>
          <button
            type="button"
            className={`chip att-chip ${attOnly ? 'on' : ''}`}
            aria-pressed={attOnly}
            onClick={toggleAttention}
            title="Only leads flagged ⚑ in the HubSpot card"
          >
            <span aria-hidden="true">⚑</span> Needs attention <span className="chip-count num">{fmtInt(attentionMap.size)}</span>
          </button>
          <PriorityHelp />
        </div>
        <div className="segmented segmented-light" role="radiogroup" aria-label="View">
          {(['table', 'board'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v === 'table' ? 'Table' : 'Board'}
            </button>
          ))}
        </div>
      </div>
      {prioCounts.error && <ErrorBox message={prioCounts.error} onRetry={prioCounts.reload} />}

      {view === 'board' ? (
        <>
          <div className="board-toolbar">
            <label className="search">
              <span className="sr-only">Search by name</span>
              <input type="search" placeholder="Search by name" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
            </label>
          </div>
          <PriorityBoard
            brand={brand}
            search={search}
            list={list}
            priorities={priorities}
            counts={prioCounts.data}
            reloadKey={boardKey}
            leadKeys={leadKeys}
            onOpen={setOpen}
            onChanged={() => {
              prioCounts.reload();
              counts.reload();
            }}
          />
        </>
      ) : (
      <>
      <div className="stage-strip" role="group" aria-label="Filter by stage">
        <button type="button" className={`stage-tile ${stage === null && !list ? 'on' : ''}`} aria-pressed={stage === null && !list} onClick={() => setFilter('stage', null)}>
          <span className="stage-tile-label">All</span>
          <span className="stage-tile-count num">
            {summary.data ? fmtInt(summary.data.total) : '–'}
          </span>
        </button>
        {STAGES.map((s) => (
          <button
            key={s}
            type="button"
            className={`stage-tile stage-tile-${s} ${stage === s ? 'on' : ''}`}
            aria-pressed={stage === s}
            onClick={() => setFilter('stage', s)}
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
        title={listInfo ? listInfo.label : stage ? `${STAGE_LABEL[stage]} leads` : 'All leads'}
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
        {list === 'money' && (
          <div className="summary-bar" aria-live="polite">
            {money.data ? (
              <>
                <span>
                  <strong className="num">{fmtInt(money.data.count)}</strong> {money.data.count === 1 ? 'deal' : 'deals'}
                </span>
                <span>
                  Commission <strong className="num money">{fmtEur(money.data.commission)}</strong>
                </span>
                <span>
                  Weighted <strong className="num">{fmtEur(money.data.weighted)}</strong>
                </span>
              </>
            ) : money.error ? (
              <span className="goal-bad">{money.error}</span>
            ) : (
              <span className="skeleton skeleton-inline" style={{ width: 200 }} />
            )}
          </div>
        )}
        {table.error ? (
          <ErrorBox message={table.error} onRetry={table.reload} />
        ) : table.loading && !table.data ? (
          <Loading lines={10} />
        ) : !table.data?.rows.length ? (
          <Empty>
            {gapOnly && !search && gapsLoaded && !gapKeys.size
              ? 'Nobody needs a follow-up: every lead you spoke to has a callback or next step.'
              : attOnly && !search && !attentionMap.size
              ? 'No leads flagged ⚑. Flag a lead in the HubSpot card, or with ⚑ Needs attention in the lead details.'
              : mailFilter === 'yes' && !search && mailsLoaded && !mailedKeys.size
              ? 'No emails sent yet: a lead shows up here once a call note says a mail went out, or a mail on your list is ticked off.'
              : mailFilter === 'no' && gapOnly && !search
              ? 'Every lead that needs a follow-up already had an email.'
              : impOnly && !search && !importantMap.size
              ? 'No leads with an open important note. Flag a note with "!" in the HubSpot card to see it here.'
              : search
              ? `No leads match "${search}"${listInfo ? ` in ${listInfo.label.toLowerCase()}` : ''}.`
              : priorities.length === 1 && priorities[0] === 'critical' && !listInfo
                ? 'No critical leads: nicely done.'
              : priorities.length && !listInfo
                ? 'No leads with this priority right now.'
              : listInfo
                ? listInfo.empty
                : stage
                  ? `No leads in ${STAGE_LABEL[stage].toLowerCase()} right now.`
                  : 'No leads yet — they appear here as soon as you log your first call with the HubSpot card, load a batch or rate a lead.'}
          </Empty>
        ) : (
          <>
            <div className={`table-wrap ${table.loading ? 'is-reloading' : ''}`}>
              <table className="data-table">
                <thead>
                  <tr>
                    {COLUMNS.slice(0, 2).map((c) => (
                      <th
                        key={c.key}
                        scope="col"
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
                    <th scope="col" className="th-plain">Contact</th>
                    {COLUMNS.slice(2).map((c) => (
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
                      <td className="cell-prio">
                        <PriorityPill row={{ priority: r.priority ?? null, priority_source: r.priority_source ?? null, priority_manual: r.priority_manual ?? null, days_untouched: r.days_untouched ?? null }} />
                        {r.priority_reason && <div className="cell-sub cell-reason" title={r.priority_reason}>{r.priority_reason}</div>}
                      </td>
                      <td className="cell-name">
                        <GapMark leadKey={r.lead_key} />
                        <AttentionFlag leadKey={r.lead_key} />
                        {r.name}
                        <ImportantMark leadKey={r.lead_key} />

                        {r.my_note && (
                          <div className="cell-sub cell-note" title={r.my_note}>
                            {r.my_note}
                          </div>
                        )}
                      </td>
                      <td className="cell-contact">
                        <div className="contact-with-plan">
                        <LeadLinks hubspotId={r.hubspot_record_id} website={null} name={r.name} phone={r.phone} compact />
                        <ScheduleButton
                          variant="icon"
                          lead={{ lead_name: r.name, lead_key: r.lead_key, hubspot_record_id: r.hubspot_record_id, last_note: r.last_note ?? r.last_outcome_text ?? null, planned_at: r.stage === 'won' ? null : r.next_follow_up_at }}
                        />
                        </div>
                      </td>
                      <td>
                        <BrandChip brand={r.brand} />
                      </td>
                      <td>
                        <StageBadge stage={r.stage} />
                        {r.stage === 'opportunity' && r.opportunity_stage && (
                          <div className="cell-sub">
                            {OPP_STAGE_LABEL[r.opportunity_stage]}
                            {r.opportunity_probability != null ? ` · ${r.opportunity_probability}%` : ''}
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <ScorePill score={r.effective_score10} mine={r.my_score10 != null} batchScore={r.score10} />
                      </td>
                      <td className="num" title={r.opportunity_products ?? undefined}>
                        {r.opportunity_commission_eur != null && r.opportunity_stage && !['won', 'lost'].includes(r.opportunity_stage) ? (
                          <>
                            <strong>{fmtEur(Number(r.opportunity_commission_eur), true)}</strong>
                            <div className="cell-sub">weighted {fmtEur(Number(r.opportunity_weighted_eur ?? 0), true)}</div>
                          </>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="num" title={contactTitle(r.attempts, mailMap.get(r.lead_key) ?? null)}>{fmtInt(r.attempts)}</td>
                      <td className="num">
                        <MailsCell leadKey={r.lead_key} />
                      </td>
                      <td>
                        {r.last_outcome || r.last_outcome_text ? outcomeLabel(r.last_outcome, r.last_outcome_text) : <span className="muted">–</span>}
                        {r.stage === 'lost' && r.last_reason_text && <div className="cell-sub">{r.last_reason_text}</div>}
                      </td>
                      <td className="num">
                        <NextCell r={r} />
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

      </>
      )}

      {open && <LeadDrawer lead={open} onClose={() => setOpen(null)} onChanged={refresh} />}
    </div>
  );
}
