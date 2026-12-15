import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, fetchLead, searchLeads } from '../data/api';
import type { FollowUpType, LeadPick } from '../data/types';
import {
  atInstant,
  daySlots,
  DAY_LAST_MIN,
  fmtHm,
  fmtPlan,
  nextFree,
  overlapsWith,
  ScheduleLead,
  TYPE_LABEL,
  typeMinutes,
  useSchedule,
} from '../lib/schedule';
import { addDays, amsDate, amsMinutes, isWorkingDay } from '../lib/time';

const DEFAULT_MIN = 10 * 60;

/** n working days after `day` (weekends skipped). */
function workingDaysAfter(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; ) {
    d = addDays(d, 1);
    if (isWorkingDay(d)) k++;
  }
  return d;
}
const toWorkingDay = (d: string) => {
  let x = d;
  while (!isWorkingDay(x)) x = addDays(x, 1);
  return x;
};
const wdFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' });
const dayLabel = (d: string) => wdFmt.format(new Date(`${d}T12:00:00Z`));
const dayLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

/** Popup to plan, move or cancel a lead's callback, with the day's agenda and clash check. */
export function SchedulePanel({ lead: initialLead, at, onClose }: { lead: ScheduleLead | null; at?: Date; onClose: () => void }) {
  const { upcoming, planOf, save, remove } = useSchedule();
  const [lead, setLead] = useState<ScheduleLead | null>(initialLead);
  const plan = lead ? planOf(lead.lead_key, lead.planned_at) : null;
  const today = amsDate();

  const start = plan ? new Date(plan.at) : at ?? atInstant(workingDaysAfter(today, 1), DEFAULT_MIN);
  const [day, setDay] = useState(() => amsDate(start));
  const [min, setMin] = useState(() => Math.round(amsMinutes(start) / 15) * 15);
  const [type, setType] = useState<FollowUpType>(plan?.type ?? 'generic_callback');
  const [note, setNote] = useState<string>(plan?.note ?? initialLead?.last_note ?? '');
  const noteTouched = useRef(false);
  const [confirmClash, setConfirmClash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Prefill the note with the lead's last note when the caller did not pass it.
  const leadKey = lead?.lead_key ?? null;
  useEffect(() => {
    if (!lead || plan?.note || lead.last_note !== undefined) return;
    let alive = true;
    fetchLead(lead.lead_key)
      .then((r) => {
        if (alive && r && !noteTouched.current) setNote(r.last_note ?? r.last_outcome_text ?? '');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadKey]);

  // Dialog behaviour: focus inside, Esc closes (capture, so a drawer underneath stays), Tab stays in.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>('input, button.sched-type.on, button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [onClose]);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea, a[href]');
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) {
      e.preventDefault();
      f[f.length - 1].focus();
    } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
      e.preventDefault();
      f[0].focus();
    }
  };

  const dur = typeMinutes(type);
  const slots = useMemo(() => daySlots(upcoming, day, leadKey), [upcoming, day, leadKey]);
  const clashes = overlapsWith(slots, min, min + dur);
  const nowMin = day === today ? amsMinutes(new Date()) + 1 : 0;
  const free = clashes.length ? nextFree(slots, Math.max(min, nowMin), dur) : null;
  const when = atInstant(day, min);
  const inPast = when.getTime() <= Date.now();

  const setWhen = (d: string, m: number) => {
    setDay(d);
    setMin(m);
    setConfirmClash(false);
    setErr(null);
  };

  const tomorrow = workingDaysAfter(today, 1);
  const tomorrowLabel = tomorrow === addDays(today, 1) ? 'Tomorrow' : dayLabel(tomorrow);
  const chips: { label: string; day: string; min: number }[] = [
    { label: `${tomorrowLabel} 10:00`, day: tomorrow, min: 600 },
    { label: `${tomorrowLabel} 14:00`, day: tomorrow, min: 840 },
    { label: 'In 2 working days', day: workingDaysAfter(today, 2), min },
    { label: 'In 4 working days', day: workingDaysAfter(today, 4), min },
    { label: 'In 1 week', day: toWorkingDay(addDays(today, 7)), min },
  ];

  const onSave = async () => {
    if (!lead) {
      setErr('Pick a lead first.');
      return;
    }
    if (inPast) {
      setErr('Pick a time in the future.');
      return;
    }
    if (clashes.length && !confirmClash) {
      setConfirmClash(true);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await save(lead, when, type, note);
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  const onRemove = async () => {
    if (!lead) return;
    setBusy(true);
    setErr(null);
    try {
      await remove(lead);
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  // The day's agenda with this callback in its place.
  const rows = [
    ...slots.map((s) => ({ ...s, self: false, clash: s.start < min + dur && min < s.end })),
    { lead_key: leadKey ?? '', lead_name: lead?.lead_name ?? 'This callback', start: min, end: min + dur, label: TYPE_LABEL[type], self: true, clash: clashes.length > 0 },
  ].sort((a, b) => a.start - b.start || (a.self ? 1 : -1));

  return (
    <div className="confirm-backdrop sched-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="sched" role="dialog" aria-modal="true" aria-labelledby="sched-title" ref={panel} onKeyDown={trap}>
        <div className="sched-head">
          <h2 id="sched-title">
            <span aria-hidden="true">📅 </span>
            {plan ? 'Move callback' : 'Schedule callback'}
            {lead && <span className="sched-lead"> · {lead.lead_name}</span>}
          </h2>
          {plan && <p className="sched-current">Planned now: {fmtPlan(plan.at)} · {TYPE_LABEL[plan.type]}</p>}
        </div>

        {!lead && (
          <LeadSearch
            onPick={(p) => {
              const last = p.last_note ?? p.last_outcome_text ?? null;
              setLead({ lead_name: p.name, lead_key: p.lead_key, hubspot_record_id: p.hubspot_record_id, last_note: last });
              if (!noteTouched.current) setNote(last ?? '');
            }}
          />
        )}
        {lead && !initialLead && (
          <p className="sched-picked">
            <button type="button" className="link-button" onClick={() => setLead(null)}>
              Change lead
            </button>
          </p>
        )}

        <div className="segmented segmented-light sched-types" role="radiogroup" aria-label="Type">
          {(['generic_callback', 'personal_callback'] as FollowUpType[]).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={type === t}
              className={`sched-type ${type === t ? 'on' : ''}`}
              onClick={() => {
                setType(t);
                setConfirmClash(false);
              }}
            >
              {TYPE_LABEL[t]} <span className="muted">({typeMinutes(t)} min)</span>
            </button>
          ))}
        </div>

        <label className="sched-field">
          <span>When</span>
          <input
            type="datetime-local"
            step={900}
            value={`${day}T${fmtHm(min)}`}
            onChange={(e) => {
              const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(e.target.value);
              if (m) setWhen(m[1], Math.min(23 * 60 + 45, Math.round((Number(m[2]) * 60 + Number(m[3])) / 15) * 15));
            }}
          />
        </label>
        <div className="sched-chips" role="group" aria-label="Quick picks">
          {chips.map((c) => (
            <button key={c.label} type="button" className={`chip ${c.day === day && c.min === min ? 'on' : ''}`} aria-pressed={c.day === day && c.min === min} onClick={() => setWhen(c.day, c.min)}>
              {c.label}
            </button>
          ))}
        </div>

        <section className="sched-day" aria-label={`Planned on ${dayLong.format(new Date(`${day}T12:00:00Z`))}`}>
          <h3>{dayLong.format(new Date(`${day}T12:00:00Z`))}</h3>
          <ol className="sched-agenda">
            {rows.map((r) => (
              <li key={`${r.lead_key}|${r.start}|${r.self}`} className={`${r.self ? 'is-self' : ''} ${r.clash ? 'is-clash' : ''}`}>
                <span className="num sched-time">
                  {fmtHm(r.start)}–{fmtHm(r.end)}
                </span>
                <span className="sched-who">{r.self ? <strong>{lead?.lead_name ?? 'This callback'}</strong> : r.lead_name}</span>
                <span className="muted sched-kind">{r.self ? `${r.label} · this one` : r.label}</span>
              </li>
            ))}
          </ol>
          {slots.length === 0 && <p className="muted small">Nothing else planned this day.</p>}
          {clashes.length > 0 && (
            <div className="sched-warn" role="status">
              {clashes.map((c) => (
                <p key={c.lead_key}>
                  ⚠ Overlaps with {c.lead_name} ({fmtHm(c.start)}–{fmtHm(c.end)})
                </p>
              ))}
              {free != null ? (
                <button type="button" className="btn btn-small sched-free" onClick={() => setWhen(day, free)}>
                  Next free: {fmtHm(free)}
                </button>
              ) : (
                <p className="muted small">No free slot before {fmtHm(DAY_LAST_MIN)} on this day.</p>
              )}
            </div>
          )}
        </section>

        <label className="sched-field">
          <span>Note</span>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => {
              noteTouched.current = true;
              setNote(e.target.value);
            }}
            placeholder="What the callback is about"
          />
        </label>

        {inPast && <p className="sched-past">This time has passed: pick a time in the future.</p>}
        {err && (
          <p className="confirm-error" role="alert">
            {err}
          </p>
        )}
        <div className="confirm-actions sched-actions">
          {plan && (
            <button type="button" className="btn btn-ghost btn-danger sched-remove" onClick={() => void onRemove()} disabled={busy}>
              Remove planned callback
            </button>
          )}
          <span className="push-right" />
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={`btn ${confirmClash ? 'btn-warn' : 'btn-primary'}`} onClick={() => void onSave()} disabled={busy || !lead}>
            {busy ? 'Saving…' : confirmClash ? 'Book anyway' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Calendar slot: find the lead by name (from the pipeline). */
function LeadSearch({ onPick }: { onPick: (p: LeadPick) => void }) {
  const [term, setTerm] = useState('');
  const [list, setList] = useState<LeadPick[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!term.trim()) {
      setList([]);
      return;
    }
    let alive = true;
    setBusy(true);
    const t = setTimeout(() => {
      searchLeads(term)
        .then((r) => alive && setList(r))
        .catch(() => alive && setList([]))
        .finally(() => alive && setBusy(false));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term]);
  return (
    <div className="sched-search">
      <label className="sched-field">
        <span>Lead</span>
        <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search by name" autoComplete="off" aria-describedby="sched-search-hint" />
      </label>
      <p id="sched-search-hint" className="muted small">
        {term.trim() && !busy && !list.length ? 'No lead with that name in the pipeline.' : 'Type part of the name, then pick the lead.'}
      </p>
      {list.length > 0 && (
        <ul className="sched-results">
          {list.map((p) => (
            <li key={p.lead_key}>
              <button type="button" className="sched-result" onClick={() => onPick(p)}>
                <strong>{p.name}</strong>
                {p.brand && <span className="muted"> · {p.brand}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
