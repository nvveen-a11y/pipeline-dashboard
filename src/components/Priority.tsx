import { useEffect, useRef, useState } from 'react';
import type { Priority, PriorityRow } from '../data/types';
import { PRIORITIES, PRIORITY_LABEL } from '../data/types';

const colorOf = (p: Priority) => PRIORITIES.find((x) => x.key === p)?.color ?? '#8A9BAD';

/** Small coloured dot before a lead's name. */
export function PriorityDot({ priority }: { priority: Priority | null | undefined }) {
  if (!priority) return null;
  return (
    <span className="prio-dot" style={{ background: colorOf(priority) }} title={PRIORITY_LABEL[priority]}>
      <span className="sr-only">{PRIORITY_LABEL[priority]} priority. </span>
    </span>
  );
}

/** Priority pill (white on the priority colour), with "yours" / escalation marks. */
export function PriorityPill({
  row,
  priority,
}: {
  row?: Pick<PriorityRow, 'priority' | 'priority_source' | 'priority_manual' | 'days_untouched'>;
  priority?: Priority | null;
}) {
  const p = priority ?? row?.priority ?? null;
  if (!p) return <span className="muted">–</span>;
  const escalated = row?.priority_source === 'escalated';
  const manual = row?.priority_source === 'manual';
  const title = escalated
    ? `Escalated: your ${row?.priority_manual ? PRIORITY_LABEL[row.priority_manual].toLowerCase() : 'choice'} was untouched for ${row?.days_untouched ?? 7} days`
    : manual
      ? 'Set by you'
      : 'Automatic';
  return (
    <span className="prio-wrap">
      <span className="prio-pill" style={{ background: colorOf(p) }} title={title}>
        {escalated && (
          <span className="prio-up" aria-hidden="true">
            ↑
          </span>
        )}
        {PRIORITY_LABEL[p]}
        {escalated && <span className="sr-only"> ({title})</span>}
      </span>
      {manual && <span className="prio-yours">yours</span>}
    </span>
  );
}

const RULES: { p: Priority; text: string }[] = [
  {
    p: 'critical',
    text: 'Follow-up or next step 7+ days overdue · proposal, negotiation or verbal yes with no conversation for 7+ days · verbal yes past its close date · your Hot or Attention untouched for 7 days.',
  },
  {
    p: 'hot',
    text: 'Deal in play and the last call was not answered · deal at proposal, negotiation or verbal yes · not reached yet, score 8+.',
  },
  {
    p: 'attention',
    text: 'Follow-up or next step due (up to a week late) · product discussed, deal open · not reached yet, score 7.',
  },
  { p: 'nurture', text: 'Still open, nothing pressing (follow-up planned later, being tried).' },
  { p: 'parked', text: '6+ attempts and never reached · score 3 or lower.' },
];

/** "How priority works" popover. */
export function PriorityHelp() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="popover-wrap" ref={ref}>
      <button type="button" className="btn btn-link" aria-expanded={open} aria-controls="prio-help" onClick={() => setOpen((o) => !o)}>
        How priority works
      </button>
      {open && (
        <div className="popover" id="prio-help" role="dialog" aria-label="How priority works">
          <ul className="rules">
            {RULES.map((r) => (
              <li key={r.p}>
                <PriorityPill priority={r.p} />
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">
            You can set a priority yourself in the lead drawer or by dragging on the board. A Hot or Attention you set becomes
            Critical after 7 days without a call or log, unless you turn that off.
          </p>
        </div>
      )}
    </div>
  );
}
