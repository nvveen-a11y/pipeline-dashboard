import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { ReactNode } from 'react';
import type { AgendaItem, AgendaStatus, Priority } from '../data/types';
import { fmtDate, fmtEur, fmtInt, fmtTime } from '../lib/format';
import { ContactLinks } from './Contact';
import { PriorityDot } from './Priority';

const I = {
  circle: <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  dot: <circle cx="8" cy="8" r="5.5" fill="currentColor" />,
  check: <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  moved: (
    <>
      <path d="M2.5 8.5 5 11 9 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 8h4M12.5 6l1.8 2-1.8 2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  missed: (
    <>
      <path d="M2 10.5c3.3-3 8.7-3 12 0l-1.6 1.6-2-1 .1-1.5a8 8 0 0 0-5 0l.1 1.5-2 1z" fill="currentColor" />
      <path d="M5 3l3 3 3-3M11 3v2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  trophy: (
    <path d="M5 2.5h6v3a3 3 0 0 1-6 0zM5 3.5H3a2 2 0 0 0 2 2.5M11 3.5h2a2 2 0 0 1-2 2.5M8 8.5v3M5.5 13.5h5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  ),
  cross: <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
};

const ICON: Record<AgendaStatus, { svg: ReactNode; cls: string }> = {
  open: { svg: I.circle, cls: 'st-open' },
  overdue: { svg: I.dot, cls: 'st-overdue' },
  no_answer: { svg: I.missed, cls: 'st-missed' },
  talked: { svg: I.check, cls: 'st-done' },
  moved: { svg: I.moved, cls: 'st-done' },
  deal: { svg: I.check, cls: 'st-done' },
  won: { svg: I.trophy, cls: 'st-won' },
  lost: { svg: I.cross, cls: 'st-lost' },
};

export function statusLabel(a: AgendaItem, now = Date.now()): string {
  switch (a.status) {
    case 'open':
      return `Due ${fmtTime(a.due_at)}`;
    case 'overdue': {
      const mins = Math.max(0, Math.round((now - new Date(a.due_at).getTime()) / 60000));
      return `Overdue · ${mins >= 60 ? `${Math.round(mins / 60)} h` : `${mins} min`}`;
    }
    case 'no_answer':
      return `Voicemail ×${Math.max(1, a.misses)} — try again`;
    case 'talked':
      return 'Talked';
    case 'moved':
      return a.moved_to ? `Moved to ${fmtDate(a.moved_to)}` : 'Moved';
    case 'deal':
      return 'Deal updated';
    case 'won':
      return 'Won';
    case 'lost':
      return 'Lost';
  }
}

export function StatusMark({ item }: { item: AgendaItem }) {
  const ic = ICON[item.status] ?? ICON.open;
  return (
    <span className={`status ${ic.cls}`}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        {ic.svg}
      </svg>
      <span>{statusLabel(item)}</span>
    </span>
  );
}

/** Done vs goal as a ring; gold when reached. */
export function GoalRing({ label, done, goal, format = fmtInt }: { label: string; done: number; goal: number; format?: (n: number) => string }) {
  const pct = goal > 0 ? Math.min(1, done / goal) : 0;
  const reached = goal > 0 && done >= goal;
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <figure className={`ring ${reached ? 'is-reached' : ''}`} aria-label={`${label}: ${format(done)} of ${format(goal)}${reached ? ', reached' : ''}`}>
      <svg viewBox="0 0 72 72" width="84" height="84" aria-hidden="true">
        <circle cx="36" cy="36" r={r} className="ring-track" />
        <circle cx="36" cy="36" r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 36 36)" />
      </svg>
      <div className="ring-num num">{format(done)}</div>
      <figcaption>
        {label}
        <span className="num"> / {format(goal)}</span>
      </figcaption>
    </figure>
  );
}

/** One lead line in a briefing list: name (opens drawer), detail, potential, contact actions. */
export function BriefRow({
  name,
  leadKey,
  priority,
  detail,
  strongDetail = false,
  meta,
  potential,
  phone,
  hubspotId,
  onOpen,
}: {
  name: string;
  leadKey?: string;
  priority?: Priority | null;
  detail?: ReactNode;
  strongDetail?: boolean;
  meta?: ReactNode;
  potential?: number | null;
  phone?: string | null;
  hubspotId?: string | null;
  onOpen?: () => void;
}) {
  return (
    <li className="brow">
      <div className="brow-main">
        <span className="name-line">
        {onOpen ? (
          <button type="button" className="brow-name" onClick={onOpen}>
            <PriorityDot priority={priority} />
            <GapMark leadKey={leadKey ?? name.trim().toLowerCase()} />
            <AttentionFlag leadKey={leadKey ?? name.trim().toLowerCase()} />
            {name}
          </button>
        ) : (
          <span className="brow-name">
            <PriorityDot priority={priority} />
            <GapMark leadKey={leadKey ?? name.trim().toLowerCase()} />
            <AttentionFlag leadKey={leadKey ?? name.trim().toLowerCase()} />
            {name}
          </span>
        )}
        <ImportantMark leadKey={leadKey ?? name.trim().toLowerCase()} />
        </span>
        {detail && <span className={`brow-detail ${strongDetail ? 'is-strong' : ''}`}>{detail}</span>}
        {meta && <span className="brow-meta">{meta}</span>}
      </div>
      {potential ? <span className="brow-money num">{fmtEur(potential)}</span> : <span />}
      <ContactLinks hubspotId={hubspotId} name={name} phone={phone} compact />
    </li>
  );
}
