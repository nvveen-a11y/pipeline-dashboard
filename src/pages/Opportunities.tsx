import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { displayBrand } from '../data/types';
import { DragEvent, KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { errorMessage, fetchClosedOpportunities, fetchOpenOpportunities, fetchPrioritiesFor, LeadBrief, saveOpportunity } from '../data/api';
import { LeadLinks } from '../components/ui';
import { PriorityDot } from '../components/Priority';
import type { OppStage, OpportunityView } from '../data/types';
import { OPEN_OPP_STAGES, OPP_DEFAULT_PROBABILITY, OPP_STAGE_LABEL } from '../data/types';
import { DealDrawer } from '../components/DealDrawer';
import { RemoveOpportunityDialog } from '../components/OpportunityActions';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { useFilters } from '../lib/filters';
import { fmtDate, fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { amsDate, daysFromToday, endOfMonth, periodLabel, periodRange } from '../lib/time';
import { useAsync } from '../lib/useAsync';

function closeClass(day: string | null): string {
  if (!day) return '';
  const d = daysFromToday(day);
  if (d < 0) return 'overdue-text';
  if (d <= 7) return 'due-text';
  return '';
}

function OppCard({
  o,
  brief,
  onOpen,
  onDragStart,
  onMove,
  onRemove,
}: {
  o: OpportunityView;
  brief?: LeadBrief;
  onOpen: () => void;
  onDragStart: (e: DragEvent) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      onMove(1);
    } else if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      onMove(-1);
    }
  };
  return (
    <li
      className="opp-card"
      tabIndex={0}
      draggable
      onDragStart={onDragStart}
      onClick={onOpen}
      onKeyDown={onKey}
      aria-label={`${o.lead_name}, ${fmtEur(Number(o.commission_eur ?? 0))} commission. Enter opens the deal; Alt and arrow keys move it to another stage.`}
    >
      <div className="opp-card-head">
        <strong>
          <PriorityDot priority={brief?.priority} />
          <GapMark leadKey={o.lead_key} />
          <AttentionFlag leadKey={o.lead_key} />
          {o.lead_name}
          <ImportantMark leadKey={o.lead_key} />
        </strong>
        <span className="row-gap">
          <span className="muted small num">{o.probability} %</span>
          <span className="card-menu" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="menu-btn"
              aria-haspopup="menu"
              aria-expanded={menu}
              aria-label={`Actions for ${o.lead_name}`}
              onClick={() => setMenu((m) => !m)}
              onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), setMenu(false))}
            >
              ⋯
            </button>
            {menu && (
              <span className="menu" role="menu">
                <button type="button" role="menuitem" onClick={() => (setMenu(false), onOpen())}>
                  Edit
                </button>
                <button type="button" role="menuitem" className="danger" onClick={() => (setMenu(false), onRemove())}>
                  Remove opportunity…
                </button>
              </span>
            )}
          </span>
        </span>
      </div>
      {o.brand && <div className="muted small">{displayBrand(o.brand)}</div>}
      {o.products && <div className="opp-products small">{o.products}</div>}
      <div className="opp-money">
        <strong className="money num">{fmtEur(Number(o.commission_eur ?? 0))}</strong>
        <span className="muted small num">{fmtEur(Number(o.weighted_commission_eur ?? 0))} weighted</span>
      </div>
      {o.expected_close && (
        <div className={`small ${closeClass(o.expected_close)}`}>Close {fmtDate(o.expected_close)}</div>
      )}
      {(o.next_step || o.next_step_at) && (
        <div className="small opp-next">
          Next: {o.next_step || 'step'}
          {o.next_step_at ? ` · ${fmtDateTime(o.next_step_at)}` : ''}
        </div>
      )}
      <LeadLinks hubspotId={o.hubspot_record_id ?? brief?.hubspot_record_id ?? null} website={null} name={o.lead_name} phone={brief?.phone} />
    </li>
  );
}

export function OpportunitiesPage() {
  const { brand, period } = useFilters();
  const open = useAsync(() => fetchOpenOpportunities(brand), [brand], { live: true });
  const briefs = useAsync(
    () => (open.data ? fetchPrioritiesFor(open.data.map((o) => o.lead_key)) : Promise.resolve(new Map<string, LeadBrief>())),
    [open.data],
    { live: true },
  );
  const range = periodRange(period);
  const closed = useAsync(() => fetchClosedOpportunities(range, brand), [brand, range.from, range.to], { live: true });

  const [items, setItems] = useState<OpportunityView[]>([]);
  const [search, setSearch] = useState('');
  const [closingThisMonth, setClosingThisMonth] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<OppStage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<{ leadName: string; brand: string | null; hubspotId: string | null } | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [removing, setRemoving] = useState<OpportunityView | null>(null);

  useEffect(() => {
    if (open.data) setItems(open.data);
  }, [open.data]);

  const monthEnd = endOfMonth(amsDate());
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter(
      (o) =>
        (!term || o.lead_name.toLowerCase().includes(term)) &&
        (!closingThisMonth || (o.expected_close != null && o.expected_close <= monthEnd)),
    );
  }, [items, search, closingThisMonth, monthEnd]);

  /** Optimistic stage change, rolled back when the save fails. */
  const moveTo = async (o: OpportunityView, stage: OppStage) => {
    if (o.stage === stage) return;
    const custom = o.probability !== OPP_DEFAULT_PROBABILITY[o.stage];
    const probability = custom ? o.probability : OPP_DEFAULT_PROBABILITY[stage];
    const weighted = (Number(o.commission_eur ?? 0) * probability) / 100;
    const before = items;
    setItems((list) =>
      list.map((x) => (x.id === o.id ? { ...x, stage, probability, weighted_commission_eur: weighted } : x)),
    );
    setErr(null);
    try {
      await saveOpportunity({
        lead_name: o.lead_name,
        hubspot_record_id: o.hubspot_record_id,
        brand: o.brand,
        stage,
        probability,
        expected_close: o.expected_close,
        next_step: o.next_step,
        next_step_at: o.next_step_at,
        note: o.note,
        lost_reason: o.lost_reason,
        // no `lines` key: the lines stay as they are
      });
    } catch (e) {
      setItems(before);
      setErr(`Could not move ${o.lead_name}: ${errorMessage(e)}`);
    }
  };

  const moveBy = (o: OpportunityView, dir: -1 | 1) => {
    const i = OPEN_OPP_STAGES.indexOf(o.stage) + dir;
    if (i >= 0 && i < OPEN_OPP_STAGES.length) void moveTo(o, OPEN_OPP_STAGES[i]);
  };

  const onDrop = (stage: OppStage) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/plain') || dragging;
    const o = items.find((x) => x.id === id);
    setDragging(null);
    if (o) void moveTo(o, stage);
  };

  const openDrawer = (o: OpportunityView) =>
    setDrawer({ leadName: o.lead_name, brand: o.brand, hubspotId: o.hubspot_record_id });

  const refresh = () => {
    open.reload();
    closed.reload();
  };

  const won = (closed.data ?? []).filter((o) => o.stage === 'won');
  const lost = (closed.data ?? []).filter((o) => o.stage === 'lost');
  const sum = (list: OpportunityView[], k: 'commission_eur' | 'weighted_commission_eur') =>
    list.reduce((s, o) => s + Number(o[k] ?? 0), 0);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Opportunities</h1>
        <div className="toolbar">
          <label className="search">
            <span className="sr-only">Search by lead name</span>
            <input type="search" placeholder="Search by lead name" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label className="switch">
            <input type="checkbox" checked={closingThisMonth} onChange={(e) => setClosingThisMonth(e.target.checked)} />
            <span>Closing this month</span>
          </label>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => setDrawer({ leadName: '', brand: brand, hubspotId: null })}
          >
            New opportunity
          </button>
        </div>
      </div>
      {err && <ErrorBox message={err} />}
      {open.error && <ErrorBox message={open.error} onRetry={open.reload} />}

      {open.loading && !open.data ? (
        <div className="board">
          {OPEN_OPP_STAGES.map((s) => (
            <div key={s} className="board-col">
              <Loading lines={4} />
            </div>
          ))}
        </div>
      ) : items.length === 0 && !open.error ? (
        <Empty>
          No open opportunities yet. Opportunities are saved from the Sales panel in HubSpot, or here: use New
          opportunity, or Start opportunity in a lead on the Pipeline page.
        </Empty>
      ) : (
        <div className="board" role="list" aria-label="Opportunity stages">
          {OPEN_OPP_STAGES.map((stage) => {
            const list = visible.filter((o) => o.stage === stage);
            return (
              <section
                key={stage}
                role="listitem"
                className={`board-col ${over === stage ? 'is-over' : ''}`}
                aria-labelledby={`col-${stage}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(stage);
                }}
                onDragLeave={() => setOver((s) => (s === stage ? null : s))}
                onDrop={onDrop(stage)}
              >
                <header className="board-col-head">
                  <h2 id={`col-${stage}`}>
                    {OPP_STAGE_LABEL[stage]} <span className="muted num">{fmtInt(list.length)}</span>
                  </h2>
                  <div className="small num">
                    <span className="money">{fmtEur(sum(list, 'commission_eur'))}</span>
                    <span className="muted"> · {fmtEur(sum(list, 'weighted_commission_eur'))} weighted</span>
                  </div>
                </header>
                {list.length ? (
                  <ul className="board-cards">
                    {list.map((o) => (
                      <OppCard
                        key={o.id}
                        o={o}
                        brief={briefs.data?.get(o.lead_key)}
                        onOpen={() => openDrawer(o)}
                        onMove={(dir) => moveBy(o, dir)}
                        onRemove={() => setRemoving(o)}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', o.id);
                          e.dataTransfer.effectAllowed = 'move';
                          setDragging(o.id);
                        }}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="board-empty">Drop a deal here</p>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p className="footnote">
        Drag a card to change its stage, or focus it and press Alt with the arrow keys. Enter opens the deal.
      </p>

      <section className="card closed-strip">
        <button
          type="button"
          className="closed-toggle"
          aria-expanded={showClosed}
          onClick={() => setShowClosed((v) => !v)}
        >
          <span>
            Closed · {periodLabel(period).toLowerCase()}
          </span>
          {closed.loading && !closed.data ? (
            <span className="skeleton skeleton-inline" />
          ) : (
            <span className="num">
              <span className="money">Won {fmtInt(won.length)} · {fmtEur(sum(won, 'commission_eur'))}</span>
              <span className="muted"> · Lost {fmtInt(lost.length)}</span>
            </span>
          )}
          <span aria-hidden="true">{showClosed ? '▲' : '▼'}</span>
        </button>
        {showClosed &&
          (closed.error ? (
            <ErrorBox message={closed.error} onRetry={closed.reload} />
          ) : !closed.data?.length ? (
            <Empty>Nothing won or lost in this period.</Empty>
          ) : (
            <ul className="closed-list">
              {closed.data.map((o) => (
                <li key={o.id}>
                  <button type="button" className="link-button" onClick={() => openDrawer(o)}>
                    {o.lead_name}
                  </button>
                  <span className={`opp-pill opp-${o.stage}`}>{OPP_STAGE_LABEL[o.stage]}</span>
                  <span className="muted small">{o.products}</span>
                  <span className="num">{o.stage === 'won' ? fmtEur(Number(o.commission_eur ?? 0)) : o.lost_reason ?? ''}</span>
                  <span className="muted small">{fmtDate(o.closed_at)}</span>
                </li>
              ))}
            </ul>
          ))}
      </section>

      {removing && (
        <RemoveOpportunityDialog
          leadName={removing.lead_name}
          onCancel={() => setRemoving(null)}
          onRemoved={() => setItems((list) => list.filter((x) => x.id !== removing.id))}
          onFailed={() => setItems((list) => (list.some((x) => x.id === removing.id) ? list : [...list, removing]))}
          onRestored={refresh}
        />
      )}

      {drawer && (
        <DealDrawer
          leadName={drawer.leadName}
          brand={drawer.brand}
          hubspotId={drawer.hubspotId}
          onClose={() => setDrawer(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}
