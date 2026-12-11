import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, fetchAttention, setAttention } from '../data/api';
import type { NeedsAttentionItem } from '../data/types';
import { PRIORITIES } from '../data/types';
import { fmtDateTime } from './format';
import { useLive } from './live';
import { addDays, amsDate, amsLocalToIso, isoToAmsLocal, weekday } from './time';
import { useToast } from './toast';
import { useAsync } from './useAsync';
import { useRefreshAll } from './useRefreshAll';

/** A lead as the actions need it. */
export interface AttentionLead {
  lead_name: string;
  lead_key: string;
  hubspot_record_id?: string | null;
}

interface AttentionCtx {
  /** lead_key → flagged lead (with optimistic changes applied). */
  map: Map<string, NeedsAttentionItem>;
  /** Soonest reminder first, none last, then priority. */
  list: NeedsAttentionItem[];
  loading: boolean;
  error: string | null;
  add: (lead: AttentionLead) => Promise<void>;
  /** Off the list; Undo for 5 s re-adds it with the same reminder and reason. */
  remove: (item: NeedsAttentionItem) => Promise<void>;
  /** Set, move or clear (null) the reminder. Flags the lead too. */
  remind: (lead: AttentionLead, iso: string | null) => Promise<void>;
}

const Ctx = createContext<AttentionCtx>({
  map: new Map(),
  list: [],
  loading: false,
  error: null,
  add: async () => undefined,
  remove: async () => undefined,
  remind: async () => undefined,
});

const RANK = Object.fromEntries(PRIORITIES.map((p) => [p.key, p.rank])) as Record<string, number>;

export function sortAttention(a: NeedsAttentionItem, b: NeedsAttentionItem): number {
  if (a.remind_at && b.remind_at) return a.remind_at.localeCompare(b.remind_at);
  if (a.remind_at) return -1;
  if (b.remind_at) return 1;
  return (RANK[a.priority ?? ''] ?? 9) - (RANK[b.priority ?? ''] ?? 9) || a.lead_name.localeCompare(b.lead_name);
}

function blank(lead: AttentionLead): NeedsAttentionItem {
  return {
    lead_name: lead.lead_name,
    lead_key: lead.lead_key,
    hubspot_record_id: lead.hubspot_record_id ?? null,
    reason: null,
    remind_at: null,
    added_at: new Date().toISOString(),
    priority: null,
    priority_reason: null,
    score10: null,
    phone: null,
    brand: null,
    attempts: null,
    logs: null,
    last_activity_at: null,
    last_outcome_text: null,
    last_reason_text: null,
    last_note: null,
    next_follow_up_at: null,
    stage: null,
    opportunity_stage: null,
    opportunity_next_step: null,
    opportunity_next_step_at: null,
    important_note: null,
    important_at: null,
  };
}

export function AttentionProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / 2); // every 2 minutes, with the other pipeline data
  const q = useAsync(() => fetchAttention(), [slowTick]);
  const { reload } = q;
  const toast = useToast();
  const refreshAll = useRefreshAll();

  // Optimistic changes, dropped once fresh data arrives and nothing is still saving.
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<Map<string, NeedsAttentionItem>>(new Map());
  const [reminders, setReminders] = useState<Map<string, string | null>>(new Map());
  const pending = useRef(0);

  useEffect(() => {
    if (pending.current > 0) return;
    setRemoved(new Set());
    setAdded(new Map());
    setReminders(new Map());
  }, [q.data]);

  const list = useMemo(() => {
    const base = (q.data ?? []).filter((i) => !removed.has(i.lead_key));
    for (const [k, v] of added) if (!removed.has(k) && !base.some((i) => i.lead_key === k)) base.push(v);
    return base.map((i) => (reminders.has(i.lead_key) ? { ...i, remind_at: reminders.get(i.lead_key) ?? null } : i)).sort(sortAttention);
  }, [q.data, removed, added, reminders]);
  const map = useMemo(() => new Map(list.map((i) => [i.lead_key, i])), [list]);

  const run = useCallback(
    async (apply: () => void, rollback: () => void, call: () => Promise<void>, what: string) => {
      pending.current += 1;
      apply();
      try {
        await call();
        pending.current -= 1;
        reload();
        refreshAll();
      } catch (e) {
        pending.current -= 1;
        rollback();
        toast.show(`${what}: ${errorMessage(e)}`);
      }
    },
    [reload, refreshAll, toast],
  );

  const add = useCallback(
    (lead: AttentionLead) =>
      run(
        () => {
          setRemoved((s) => {
            const n = new Set(s);
            n.delete(lead.lead_key);
            return n;
          });
          setAdded((m) => new Map(m).set(lead.lead_key, map.get(lead.lead_key) ?? blank(lead)));
        },
        () =>
          setAdded((m) => {
            const n = new Map(m);
            n.delete(lead.lead_key);
            return n;
          }),
        () => setAttention({ p_lead_name: lead.lead_name, p_on: true, p_hubspot_record_id: lead.hubspot_record_id ?? null }),
        `Could not flag ${lead.lead_name}`,
      ),
    [run, map],
  );

  const remove = useCallback(
    (item: NeedsAttentionItem) =>
      run(
        () => setRemoved((s) => new Set(s).add(item.lead_key)),
        () =>
          setRemoved((s) => {
            const n = new Set(s);
            n.delete(item.lead_key);
            return n;
          }),
        async () => {
          await setAttention({ p_lead_name: item.lead_name, p_on: false });
          toast.show(`${item.lead_name} is off Needs attention.`, {
            duration: 5000,
            action: {
              label: 'Undo',
              run: async () => {
                await setAttention({
                  p_lead_name: item.lead_name,
                  p_on: true,
                  p_hubspot_record_id: item.hubspot_record_id,
                  p_remind_at: item.remind_at,
                  p_set_remind: true,
                  p_reason: item.reason,
                });
                setRemoved((s) => {
                  const n = new Set(s);
                  n.delete(item.lead_key);
                  return n;
                });
                setAdded((m) => new Map(m).set(item.lead_key, item));
                reload();
                refreshAll();
              },
            },
          });
        },
        `Could not take ${item.lead_name} off the list`,
      ),
    [run, toast, reload, refreshAll],
  );

  const remind = useCallback(
    (lead: AttentionLead, iso: string | null) => {
      const before = reminders.has(lead.lead_key) ? reminders.get(lead.lead_key) : undefined;
      const wasFlagged = map.has(lead.lead_key);
      return run(
        () => {
          if (!wasFlagged) setAdded((m) => new Map(m).set(lead.lead_key, blank(lead)));
          setReminders((m) => new Map(m).set(lead.lead_key, iso));
        },
        () => {
          setReminders((m) => {
            const n = new Map(m);
            if (before === undefined) n.delete(lead.lead_key);
            else n.set(lead.lead_key, before);
            return n;
          });
          if (!wasFlagged)
            setAdded((m) => {
              const n = new Map(m);
              n.delete(lead.lead_key);
              return n;
            });
        },
        () =>
          setAttention({
            p_lead_name: lead.lead_name,
            p_on: true,
            p_hubspot_record_id: lead.hubspot_record_id ?? null,
            p_remind_at: iso,
            p_set_remind: true,
          }),
        `Could not set the reminder for ${lead.lead_name}`,
      );
    },
    [run, map, reminders],
  );

  const value = useMemo(() => ({ map, list, loading: q.loading, error: q.error, add, remove, remind }), [map, list, q.loading, q.error, add, remove, remind]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAttention = () => useContext(Ctx);

// ---- Small pieces -------------------------------------------------------------------------

export const isLate = (iso: string | null | undefined, now = Date.now()) => !!iso && new Date(iso).getTime() < now;

/** "⏰ ma 14 dec 09:00" (+ "te laat" when past). */
export function ReminderText({ iso }: { iso: string | null | undefined }) {
  if (!iso) return null;
  const late = isLate(iso);
  return (
    <span className={`att-remind ${late ? 'is-late' : ''}`}>
      <span aria-hidden="true">⏰</span> {fmtDateTime(iso)}
      {late && <strong className="att-late"> te laat</strong>}
    </span>
  );
}

/** Small amber ⚑ before the name of a flagged lead (marker only). */
export function AttentionFlag({ leadKey }: { leadKey: string | null | undefined }) {
  const { map } = useAttention();
  const a = leadKey ? map.get(leadKey) : undefined;
  if (!a) return null;
  const title = `Needs attention${a.remind_at ? ` · herinnering ${fmtDateTime(a.remind_at)}${isLate(a.remind_at) ? ' (te laat)' : ''}` : ''}${a.reason ? ` · ${a.reason}` : ''}`;
  return (
    <span className="att-flag" title={title} aria-label={title} role="img">
      ⚑
    </span>
  );
}

/** The reminder presets, in Amsterdam time. */
export function reminderPresets(now = new Date()): { label: string; iso: string }[] {
  const today = amsDate(now);
  const tomorrow = addDays(today, 1);
  const wd = weekday(today); // 0 = Monday
  const monday = addDays(today, wd === 0 ? 7 : 7 - wd);
  return [
    { label: 'In 1 uur', iso: new Date(now.getTime() + 3600_000).toISOString() },
    { label: 'In 3 uur', iso: new Date(now.getTime() + 3 * 3600_000).toISOString() },
    { label: 'Morgen 9:00', iso: amsLocalToIso(tomorrow, '09:00') },
    { label: 'Morgen 14:00', iso: amsLocalToIso(tomorrow, '14:00') },
    { label: 'Maandag 9:00', iso: amsLocalToIso(monday, '09:00') },
  ];
}

/** Remind menu: presets, "Kies datum & tijd…" and "Geen herinnering" when one is set. */
export function RemindMenu({ lead, current, compact = false }: { lead: AttentionLead; current: string | null | undefined; compact?: boolean }) {
  const { remind } = useAttention();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [value, setValue] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const pick = (iso: string | null) => {
    setOpen(false);
    setPicking(false);
    void remind(lead, iso);
  };

  return (
    <div className="att-menu-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="btn btn-small att-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Herinnering voor ${lead.lead_name}`}
        onClick={() => {
          setOpen((o) => !o);
          const l = isoToAmsLocal(current ?? new Date(Date.now() + 3600_000).toISOString());
          setValue(`${l.date}T${l.time}`);
        }}
      >
        ⏰ {compact ? '' : 'Remind'}
      </button>
      {open && (
        <div className="menu att-menu" role="menu">
          {reminderPresets().map((p) => (
            <button key={p.label} type="button" role="menuitem" onClick={() => pick(p.iso)}>
              {p.label}
            </button>
          ))}
          {picking ? (
            <form
              className="att-pick"
              onSubmit={(e) => {
                e.preventDefault();
                if (!value) return;
                const [d, t] = value.split('T');
                pick(amsLocalToIso(d, t));
              }}
            >
              <label className="sr-only" htmlFor={`att-dt-${lead.lead_key}`}>
                Datum en tijd
              </label>
              <input id={`att-dt-${lead.lead_key}`} type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
              <button type="submit" className="btn btn-small btn-primary">
                Zet
              </button>
            </form>
          ) : (
            <button type="button" role="menuitem" onClick={() => setPicking(true)}>
              Kies datum &amp; tijd…
            </button>
          )}
          {current && (
            <button type="button" role="menuitem" className="danger" onClick={() => pick(null)}>
              Geen herinnering
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Lead detail header: ⚑ Needs attention toggle, with the reminder control next to it. */
export function AttentionToggle({ lead }: { lead: AttentionLead }) {
  const { map, add, remove } = useAttention();
  const item = map.get(lead.lead_key);
  return (
    <span className="att-toggle-wrap">
      <button
        type="button"
        className={`btn btn-small att-toggle ${item ? 'on' : ''}`}
        aria-pressed={!!item}
        onClick={() => (item ? void remove(item) : void add(lead))}
      >
        ⚑ Needs attention
      </button>
      {item && (
        <>
          <RemindMenu lead={lead} current={item.remind_at} />
          <ReminderText iso={item.remind_at} />
        </>
      )}
    </span>
  );
}

/** For the briefing and the day report: overdue reminders first, then the list order. */
export function overdueFirst(list: NeedsAttentionItem[], now = Date.now()): NeedsAttentionItem[] {
  const late = list.filter((a) => isLate(a.remind_at, now));
  return [...late, ...list.filter((a) => !isLate(a.remind_at, now))];
}
