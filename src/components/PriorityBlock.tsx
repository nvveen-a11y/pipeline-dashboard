import { useEffect, useState } from 'react';
import { errorMessage, fetchPriorityRow, setPriority } from '../data/api';
import type { Priority, PriorityRow } from '../data/types';
import { PRIORITIES, PRIORITY_LABEL } from '../data/types';
import { useAsync } from '../lib/useAsync';
import { PriorityPill } from './Priority';
import { ErrorBox, Loading } from './ui';

const SOURCE_LABEL = { auto: 'Automatic', manual: 'Set by you', escalated: 'Escalated' } as const;

/**
 * Priority at the top of the lead drawer: pill, reason, source and the selector.
 * Saves optimistically, then re-reads the row from v_priority so computed fields are fresh.
 */
export function PriorityBlock({ leadName, leadKey, onChanged }: { leadName: string; leadKey: string; onChanged?: () => void }) {
  const row = useAsync(() => fetchPriorityRow(leadKey), [leadKey], { live: true });
  const [optimistic, setOptimistic] = useState<{ manual: Priority | null; escalate: boolean } | null>(null);
  const [escalate, setEscalate] = useState<boolean | null>(null);
  const [status, setStatus] = useState<{ kind: 'saving' | 'saved' | 'error'; text: string } | null>(null);

  // Keep the optimistic choice on screen until the re-read row arrives.
  useEffect(() => {
    setOptimistic(null);
    setEscalate(null);
  }, [row.data]);

  if (row.loading && !row.data) return <Loading lines={2} />;
  if (row.error) return <ErrorBox message={row.error} onRetry={row.reload} />;
  const r = row.data;
  if (!r) return <p className="muted small">No priority for this lead.</p>;

  const manual = optimistic ? optimistic.manual : r.priority_manual ?? null;
  const esc = escalate ?? optimistic?.escalate ?? r.priority_escalate ?? true;
  const shown: Pick<PriorityRow, 'priority' | 'priority_source' | 'priority_manual' | 'days_untouched'> = optimistic
    ? { priority: optimistic.manual ?? r.priority_auto ?? r.priority, priority_source: optimistic.manual ? 'manual' : 'auto', priority_manual: optimistic.manual, days_untouched: r.days_untouched ?? null }
    : r;
  const closed = r.priority == null && r.priority_auto == null;

  const save = async (next: Priority | null, nextEscalate: boolean) => {
    setOptimistic({ manual: next, escalate: nextEscalate });
    setStatus({ kind: 'saving', text: 'Saving…' });
    try {
      await setPriority({ lead_name: leadName, priority: next, escalate: nextEscalate });
      row.reload(); // fresh computed fields from v_priority
      setStatus({ kind: 'saved', text: 'Saved' });
      onChanged?.();
    } catch (e) {
      // Roll back the optimistic choice.
      setOptimistic(null);
      setEscalate(null);
      setStatus({ kind: 'error', text: `Not saved: ${errorMessage(e)}` });
    }
  };

  const pick = (p: Priority | null) => {
    if (p === manual) return;
    const nextEsc = p === 'hot' || p === 'attention' ? (manual === 'hot' || manual === 'attention' ? esc : true) : esc;
    void save(p, nextEsc);
  };

  return (
    <div className="prio-block">
      <div className="prio-head">
        {closed ? <span className="muted">Closed lead: no priority</span> : <PriorityPill row={shown} />}
        {r.priority_source && !optimistic && <span className="muted small">{SOURCE_LABEL[r.priority_source]}</span>}
      </div>
      {!optimistic && r.priority_reason && <p className="prio-reason">{r.priority_reason}</p>}

      <div className="prio-selector" role="radiogroup" aria-label="Priority">
        {[{ key: null as Priority | null, label: 'Auto', color: '' }, ...PRIORITIES].map((p) => {
          const on = manual === p.key;
          return (
            <button
              key={p.key ?? 'auto'}
              type="button"
              role="radio"
              aria-checked={on}
              className={`prio-opt ${on ? 'on' : ''}`}
              style={on && p.color ? { background: p.color, borderColor: p.color } : undefined}
              onClick={() => pick(p.key)}
            >
              {p.color && <span className="prio-dot" style={{ background: on ? '#fff' : p.color }} aria-hidden="true" />}
              {p.label}
            </button>
          );
        })}
      </div>

      {(manual === 'hot' || manual === 'attention') && (
        <label className="switch prio-escalate">
          <input
            type="checkbox"
            checked={esc}
            onChange={(e) => {
              setEscalate(e.target.checked);
              void save(manual, e.target.checked);
            }}
          />
          <span>Make it critical after 7 days without a call or log</span>
        </label>
      )}

      {manual && r.priority_auto && (
        <p className="muted small">
          Automatic would say: {PRIORITY_LABEL[r.priority_auto]}
          {r.priority_auto_reason ? ` · ${r.priority_auto_reason}` : ''}
        </p>
      )}
      <p className={`read-status ${status?.kind ?? ''}`} role="status" aria-live="polite">
        {status?.text ?? ''}
      </p>
    </div>
  );
}
