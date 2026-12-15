import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  addManualWorkLine,
  approveWorkDay,
  deleteWorkItem,
  errorMessage,
  fetchWorkDayDraft,
  fetchWorkLines,
  saveWorkDayField,
  updateWorkLine,
  type WorkLineInput,
} from '../data/api';
import type { WorkCategory, WorkDayDraft, WorkLine } from '../data/types';
import { WORK_CATEGORIES } from '../data/types';
import { useAsync } from '../lib/useAsync';
import { useToast } from '../lib/toast';
import { amsDate } from '../lib/time';
import { ConfirmDialog } from './ConfirmDialog';

const AI_ESTIMATE = 'AI estimate';
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "15 Dec". */
export const fmtShortDay = (day: string) => shortDay.format(new Date(`${day}T12:00:00Z`));

/** The day's work_log lines (drafts included) and the work_days draft fields. */
export function useCloseDay(day: string, enabled = true) {
  const live = enabled && day === amsDate();
  const lines = useAsync(() => (enabled ? fetchWorkLines(day) : Promise.resolve([] as WorkLine[])), [day, enabled], { live });
  const draft = useAsync(
    () => (enabled ? fetchWorkDayDraft(day) : Promise.resolve<WorkDayDraft>({ summary: null, summary_draft: null, draft_at: null, notes: null })),
    [day, enabled],
    { live },
  );
  return { lines, draft };
}
export type CloseDayData = ReturnType<typeof useCloseDay>;

/** A textarea saved to work_days with a debounce; a refresh never overwrites typing. */
function AutoSaveText({
  id,
  day,
  field,
  initial,
  rows,
  placeholder,
  label,
  onSaved,
}: {
  id: string;
  day: string;
  field: 'notes' | 'summary_draft';
  initial: string;
  rows: number;
  placeholder?: string;
  label: string;
  onSaved?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const last = useRef(initial);
  const touched = useRef(false);
  const timer = useRef<number>();
  useEffect(() => {
    if (!touched.current) {
      setText(initial);
      last.current = initial;
    }
  }, [initial]);
  const save = async (v: string) => {
    if (v === last.current) return;
    setState('saving');
    try {
      await saveWorkDayField(day, field, v);
      last.current = v;
      setState('saved');
      onSaved?.();
    } catch {
      setState('error');
    }
  };
  useEffect(() => {
    if (!touched.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(text), 800);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  // Save what is typed when leaving the day.
  const latest = useRef(text);
  latest.current = text;
  useEffect(
    () => () => {
      if (touched.current && latest.current !== last.current) void saveWorkDayField(day, field, latest.current).catch(() => undefined);
    },
    [day, field],
  );
  return (
    <div className="cd-text">
      <div className="cd-text-head">
        <label htmlFor={id} className="cd-label">
          {label}
        </label>
        <span className={`cd-saved is-${state}`} role="status" aria-live="polite">
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved · keep typing to retry' : ''}
        </span>
      </div>
      <textarea
        id={id}
        className="cd-textarea"
        rows={rows}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          touched.current = true;
          setState('idle');
          setText(e.target.value);
        }}
        onBlur={() => {
          window.clearTimeout(timer.current);
          void save(text);
        }}
      />
    </div>
  );
}

function catLabel(c: string) {
  return WORK_CATEGORIES.find((x) => x.key === c)?.label ?? c;
}

/** One draft line, every field editable inline; saved on blur / change. */
function DraftRow({ w, onPatch, onDelete }: { w: WorkLine; onPatch: (patch: WorkLineInput) => void; onDelete: () => void }) {
  const [title, setTitle] = useState(w.title);
  const [details, setDetails] = useState(w.details ?? '');
  const [minutes, setMinutes] = useState(w.minutes == null ? '' : String(w.minutes));
  useEffect(() => setTitle(w.title), [w.title]);
  useEffect(() => setDetails(w.details ?? ''), [w.details]);
  useEffect(() => setMinutes(w.minutes == null ? '' : String(w.minutes)), [w.minutes]);
  const commitMinutes = () => {
    const raw = minutes.trim();
    const n = raw === '' ? null : Math.max(0, Math.round(Number(raw.replace(',', '.'))));
    if (n != null && Number.isNaN(n)) return setMinutes(w.minutes == null ? '' : String(w.minutes));
    if (n === w.minutes) return;
    onPatch({ minutes: n, minutes_basis: null }); // his own number now: the AI estimate pill goes
  };
  const p = `cd-${w.id}`;
  return (
    <li className="cd-row">
      <div className="cd-row-main">
        <label className="sr-only" htmlFor={`${p}-t`}>
          Title
        </label>
        <input
          id={`${p}-t`}
          className="cd-in cd-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title.trim() !== w.title ? onPatch({ title: title.trim() }) : setTitle(w.title)}
        />
        <label className="sr-only" htmlFor={`${p}-d`}>
          Details for {w.title}
        </label>
        <textarea
          id={`${p}-d`}
          className="cd-in cd-details"
          rows={2}
          value={details}
          placeholder="Details"
          onChange={(e) => setDetails(e.target.value)}
          onBlur={() => details.trim() !== (w.details ?? '').trim() && onPatch({ details: details.trim() || null })}
        />
      </div>
      <div className="cd-row-meta">
        <label className="sr-only" htmlFor={`${p}-c`}>
          Category for {w.title}
        </label>
        <select id={`${p}-c`} className="cd-in cd-cat" value={w.category} onChange={(e) => onPatch({ category: e.target.value as WorkCategory })} aria-label={`Category for ${w.title}`}>
          {WORK_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="cd-min">
          <label className="sr-only" htmlFor={`${p}-m`}>
            Minutes for {w.title}
          </label>
          <input
            id={`${p}-m`}
            className="cd-in cd-minutes num"
            inputMode="numeric"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            onBlur={commitMinutes}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <span className="cd-min-unit">min</span>
        </span>
        {w.minutes_basis === AI_ESTIMATE && <span className="cd-pill cd-pill-est">AI estimate</span>}
        {w.source === 'ai' && <span className="cd-pill cd-pill-ai">AI draft</span>}
        <button type="button" className="cd-del" onClick={onDelete} aria-label={`Delete ${w.title}`} title="Delete line">
          ✕
        </button>
      </div>
    </li>
  );
}

function AddLine({ onAdd, onCancel }: { onAdd: (v: { title: string; category: WorkCategory; minutes: number | null }) => Promise<boolean>; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WorkCategory>('other');
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const n = minutes.trim() === '' ? null : Math.max(0, Math.round(Number(minutes.replace(',', '.'))));
    setBusy(true);
    const ok = await onAdd({ title: title.trim(), category, minutes: n != null && Number.isNaN(n) ? null : n });
    setBusy(false);
    if (ok) {
      setTitle('');
      setMinutes('');
    }
  };
  return (
    <form className="cd-add" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <label className="sr-only" htmlFor="cd-add-title">
        New line
      </label>
      <input id="cd-add-title" className="cd-in cd-title" placeholder="What did you do?" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
      <select className="cd-in cd-cat" value={category} onChange={(e) => setCategory(e.target.value as WorkCategory)} aria-label="Category">
        {WORK_CATEGORIES.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
      <span className="cd-min">
        <input className="cd-in cd-minutes num" inputMode="numeric" placeholder="0" value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" />
        <span className="cd-min-unit">min</span>
      </span>
      <button type="submit" className="pbtn pbtn-primary pbtn-small" disabled={busy || !title.trim()}>
        Add
      </button>
      <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

/**
 * Close the day (owner only): notes for the 18:00 run, the AI draft lines and summary to
 * review, Approve day, Add line, and the approved lines below.
 */
export function CloseDayCard({
  day,
  data,
  showApproved = true,
  onChanged,
}: {
  day: string;
  data: CloseDayData;
  showApproved?: boolean;
  onChanged?: () => void;
}) {
  const { show } = useToast();
  const { lines, draft } = data;
  const [items, setItems] = useState<WorkLine[] | undefined>(lines.data);
  const [adding, setAdding] = useState(false);
  const [approving, setApproving] = useState(false);
  const [confirmDel, setConfirmDel] = useState<WorkLine | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pending = useRef(0);
  useEffect(() => {
    if (pending.current === 0) setItems(lines.data);
  }, [lines.data]);
  useEffect(() => setDone(null), [day]);

  const drafts = (items ?? []).filter((w) => w.day === day && w.status === 'draft');
  const approved = (items ?? []).filter((w) => w.day === day && w.status === 'approved');
  const d: WorkDayDraft | undefined = draft.data;
  const hasSummaryDraft = d?.summary_draft != null;
  const waiting = drafts.length > 0 || hasSummaryDraft;
  const isToday = day === amsDate();

  const patch = async (w: WorkLine, p: WorkLineInput) => {
    const before = items;
    setItems((xs) => xs?.map((x) => (x.id === w.id ? { ...x, ...p } : x)));
    pending.current++;
    try {
      await updateWorkLine(w.id, p);
      onChanged?.();
    } catch (e) {
      setItems(before);
      show(`Could not save: ${errorMessage(e)}`);
    } finally {
      pending.current--;
    }
  };

  const remove = async (w: WorkLine) => {
    setConfirmDel(null);
    const before = items;
    setItems((xs) => xs?.filter((x) => x.id !== w.id));
    pending.current++;
    try {
      await deleteWorkItem(w.id);
      onChanged?.();
      lines.reload();
    } catch (e) {
      setItems(before);
      show(`Could not delete: ${errorMessage(e)}`);
    } finally {
      pending.current--;
    }
  };

  const add = async (v: { title: string; category: WorkCategory; minutes: number | null }) => {
    const sort = items?.length ? Math.max(...items.map((x) => x.sort)) + 1 : 0;
    pending.current++;
    try {
      const row = await addManualWorkLine(day, v, sort);
      setItems((xs) => [...(xs ?? []), row]);
      onChanged?.();
      return true;
    } catch (e) {
      show(`Could not add: ${errorMessage(e)}`);
      return false;
    } finally {
      pending.current--;
    }
  };

  const approve = async () => {
    // Let a pending blur-save land first.
    (document.activeElement as HTMLElement | null)?.blur?.();
    setApproving(true);
    try {
      await new Promise((r) => window.setTimeout(r, 50));
      await approveWorkDay(day);
      setDone('Approved: your manager can see it now');
      lines.reload();
      draft.reload();
      onChanged?.();
    } catch (e) {
      show(`Could not approve: ${errorMessage(e)}`);
    } finally {
      setApproving(false);
    }
  };

  const badge = drafts.length ? `${drafts.length} ${drafts.length === 1 ? 'draft' : 'drafts'} to approve` : hasSummaryDraft ? 'Draft summary to approve' : null;
  const loadError = (lines.error && !lines.data) || (draft.error && !draft.data) ? lines.error ?? draft.error : null;

  return (
    <section className="card cd-card no-print" aria-labelledby="cd-title">
      <header className="cd-head">
        <h2 id="cd-title">Close the day · {fmtShortDay(day)}</h2>
        {badge && <span className="cd-badge">{badge}</span>}
      </header>

      {loadError ? (
        <div className="error-box" role="alert">
          {loadError}{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              lines.reload();
              draft.reload();
            }}
          >
            Try again
          </button>
        </div>
      ) : !items || !d ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <AutoSaveText
            id={`cd-notes-${day}`}
            day={day}
            field="notes"
            label={isToday ? 'Notes for today' : 'Notes for this day'}
            initial={d.notes ?? ''}
            rows={3}
            placeholder="e.g. Called De Vries from my mobile, 1:1 with my manager about Q1"
          />
          <p className="cd-help">The 18:00 run uses this for anything it can't see, e.g. a call outside HubSpot or a talk with your manager.</p>

          <h3 className="cd-sub">Draft lines</h3>
          {drafts.length === 0 ? (
            <p className="cd-empty">{isToday && !waiting ? 'No drafts yet: the 18:00 run writes them.' : 'No draft lines waiting.'}</p>
          ) : (
            <ul className="cd-rows">
              {drafts.map((w) => (
                <DraftRow key={w.id} w={w} onPatch={(p) => void patch(w, p)} onDelete={() => setConfirmDel(w)} />
              ))}
            </ul>
          )}

          {(hasSummaryDraft || drafts.length > 0) && (
            <AutoSaveText
              key={`sd-${day}`}
              id={`cd-summary-${day}`}
              day={day}
              field="summary_draft"
              label="Draft summary"
              initial={d.summary_draft ?? ''}
              rows={4}
              placeholder="The summary your manager will read"
            />
          )}

          {adding && <AddLine onAdd={add} onCancel={() => setAdding(false)} />}

          <div className="cd-actions">
            <button type="button" className="pbtn pbtn-primary" onClick={() => void approve()} disabled={!waiting || approving}>
              {approving ? 'Approving…' : 'Approve day'}
            </button>
            {!adding && (
              <button type="button" className="pbtn pbtn-ghost" onClick={() => setAdding(true)}>
                + Add line
              </button>
            )}
            <span className="cd-done" role="status" aria-live="polite">
              {done ? `${done} ✓` : ''}
            </span>
          </div>

          {showApproved && approved.length > 0 && (
            <>
              <h3 className="cd-sub">Approved</h3>
              <ul className="cd-approved">
                {approved.map((w) => (
                  <li key={w.id}>
                    <span className={`dp-cat cat-${w.category}`}>{catLabel(w.category)}</span>
                    <span className="cd-ap-title">{w.title}</span>
                    {w.minutes != null && <span className="num cd-ap-min">{w.minutes} min</span>}
                    {w.minutes_basis === AI_ESTIMATE && <span className="cd-pill cd-pill-est">AI estimate</span>}
                    {w.source === 'ai' && <span className="cd-pill cd-pill-ai">AI</span>}
                    <span className="cd-status">Approved</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {confirmDel && (
        <ConfirmDialog title="Delete this line?" confirmLabel="Delete" onConfirm={async () => remove(confirmDel)} onCancel={() => setConfirmDel(null)}>
          <p>“{confirmDel.title}” will be removed.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** Small amber dot: the 18:00 run left drafts on this day. */
export function DraftDot() {
  return (
    <span className="draft-dot" title="drafts waiting">
      <span className="sr-only"> drafts waiting</span>
    </span>
  );
}

