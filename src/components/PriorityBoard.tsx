import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { DragEvent, KeyboardEvent, useEffect, useState } from 'react';
import { errorMessage, fetchPriorityBoard, KeyFilter, PriorityCounts, setPriority } from '../data/api';
import type { Priority, PriorityRow, QuickList } from '../data/types';
import { PRIORITIES } from '../data/types';
import { fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { PriorityDot, PriorityPill } from './Priority';
import { BrandChip, ErrorBox, LeadLinks, Loading } from './ui';

const PER_COLUMN = 30;

function Card({
  r,
  onOpen,
  onMove,
  onAuto,
  onDragStart,
}: {
  r: PriorityRow;
  onOpen: () => void;
  onMove: (dir: -1 | 1) => void;
  onAuto: () => void;
  onDragStart: (e: DragEvent) => void;
}) {
  const [menu, setMenu] = useState(false);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    } else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      onMove(e.key === 'ArrowRight' ? 1 : -1);
    }
  };
  const due = r.next_due_at;
  return (
    <li
      className="opp-card prio-card"
      tabIndex={0}
      draggable
      onDragStart={onDragStart}
      onClick={onOpen}
      onKeyDown={onKey}
      aria-label={`${r.name}. ${r.priority_reason ?? ''}. Enter opens the lead; Alt and arrow keys change the priority.`}
    >
      <div className="opp-card-head">
        <strong>
          <PriorityDot priority={r.priority} />
          <GapMark leadKey={r.lead_key} />
          <AttentionFlag leadKey={r.lead_key} />
          {r.name}
          <ImportantMark leadKey={r.lead_key} />
        </strong>
        <span className="card-menu" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="menu-btn"
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label={`Actions for ${r.name}`}
            onClick={() => setMenu((m) => !m)}
            onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setMenu(false))}
          >
            ⋯
          </button>
          {menu && (
            <span className="menu" role="menu">
              <button type="button" role="menuitem" onClick={() => (setMenu(false), onOpen())}>
                Open lead
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={r.priority_source === 'auto'}
                onClick={() => {
                  setMenu(false);
                  onAuto();
                }}
              >
                Back to automatic
              </button>
            </span>
          )}
        </span>
      </div>
      <div className="row-gap">
        <BrandChip brand={r.brand} />
        {r.priority_source !== 'auto' && <PriorityPill row={r} />}
      </div>
      {r.priority_reason && <div className="small prio-reason">{r.priority_reason}</div>}
      {r.opportunity_commission_eur != null && r.deal_open && (
        <div className="opp-money">
          <strong className="money num">{fmtEur(Number(r.opportunity_commission_eur))}</strong>
          <span className="muted small num">{fmtEur(Number(r.opportunity_weighted_eur ?? 0))} weighted</span>
        </div>
      )}
      {due && (
        <div className={`small ${(r.days_overdue ?? 0) > 2 ? 'overdue-text' : (r.days_overdue ?? -1) >= 0 ? 'due-text' : 'muted'}`}>
          Due {fmtDateTime(due)}
        </div>
      )}
      <LeadLinks hubspotId={r.hubspot_record_id} website={null} name={r.name} phone={r.phone} />
    </li>
  );
}

/** Five columns by priority; dragging sets the priority by hand (escalation kept as it was). */
export function PriorityBoard({
  brand,
  search,
  list,
  priorities,
  counts,
  reloadKey,
  leadKeys = null,
  onOpen,
  onChanged,
}: {
  brand: string | null;
  search: string;
  list: QuickList | null;
  priorities: Priority[];
  counts: PriorityCounts | undefined;
  reloadKey: number;
  /** "Important note" filter (null = off). */
  leadKeys?: KeyFilter | null;
  onOpen: (r: PriorityRow) => void;
  onChanged: () => void;
}) {
  const q = useAsync(
    () => fetchPriorityBoard(brand, search, list, priorities, PER_COLUMN, leadKeys),
    [brand, search, list, priorities.join(','), reloadKey, JSON.stringify(leadKeys)],
    { live: true },
  );
  const [cols, setCols] = useState<Record<Priority, PriorityRow[]> | null>(null);
  const [over, setOver] = useState<Priority | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (q.data) setCols(q.data);
  }, [q.data]);

  const shown = priorities.length ? PRIORITIES.filter((p) => priorities.includes(p.key)) : PRIORITIES;

  const move = async (r: PriorityRow, to: Priority | null) => {
    if (!cols) return;
    const from = r.priority;
    if (to === from && to !== null) return;
    const before = cols;
    if (to) {
      // Optimistic: move the card now, roll back on error.
      setCols({
        ...cols,
        ...(from ? { [from]: cols[from].filter((x) => x.lead_key !== r.lead_key) } : {}),
        [to]: [{ ...r, priority: to, priority_source: 'manual', priority_manual: to }, ...cols[to].filter((x) => x.lead_key !== r.lead_key)],
      });
    }
    setErr(null);
    try {
      await setPriority({ lead_name: r.name, priority: to, escalate: r.priority_escalate ?? true });
      onChanged();
    } catch (e) {
      setCols(before);
      setErr(`Could not change the priority of ${r.name}: ${errorMessage(e)}`);
    }
  };

  const moveBy = (r: PriorityRow, dir: -1 | 1) => {
    const keys = PRIORITIES.map((p) => p.key);
    const i = keys.indexOf(r.priority ?? 'nurture') + dir;
    if (i >= 0 && i < keys.length) void move(r, keys[i]);
  };

  if (q.error) return <ErrorBox message={q.error} onRetry={q.reload} />;
  if (!cols) {
    return (
      <div className="board board-5">
        {shown.map((p) => (
          <div key={p.key} className="board-col">
            <Loading lines={4} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      {err && <ErrorBox message={err} />}
      <div className={`board board-${shown.length}`} role="list" aria-label="Leads by priority">
        {shown.map((p) => {
          const cards = cols[p.key] ?? [];
          const total = counts?.[p.key] ?? cards.length;
          return (
            <section
              key={p.key}
              role="listitem"
              className={`board-col ${over === p.key ? 'is-over' : ''}`}
              aria-labelledby={`pcol-${p.key}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(p.key);
              }}
              onDragLeave={() => setOver((o) => (o === p.key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const key = e.dataTransfer.getData('text/plain');
                const r = Object.values(cols).flat().find((x) => x.lead_key === key);
                if (r) void move(r, p.key);
              }}
            >
              <header className="board-col-head prio-col-head" style={{ borderTopColor: p.color }}>
                <h2 id={`pcol-${p.key}`}>
                  <span className="prio-dot" style={{ background: p.color }} aria-hidden="true" />
                  {p.label} <span className="muted num">{fmtInt(total)}</span>
                </h2>
              </header>
              {cards.length ? (
                <ul className="board-cards">
                  {cards.map((r) => (
                    <Card
                      key={r.lead_key}
                      r={r}
                      onOpen={() => onOpen(r)}
                      onMove={(d) => moveBy(r, d)}
                      onAuto={() => void move(r, null)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', r.lead_key);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <p className="board-empty">{p.key === 'critical' ? 'No critical leads: nicely done' : 'Nothing here'}</p>
              )}
              {total > cards.length && (
                <p className="small muted board-more">
                  Showing {fmtInt(cards.length)} of {fmtInt(total)}: use the table for the rest.
                </p>
              )}
            </section>
          );
        })}
      </div>
      <p className="footnote">Drag a card to set its priority yourself, or focus it and press Alt with the arrow keys. The ⋯ menu has Back to automatic.</p>
    </>
  );
}
