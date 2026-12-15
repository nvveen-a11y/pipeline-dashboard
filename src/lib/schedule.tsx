import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { cancelFollowUp, errorMessage, fetchUpcoming, scheduleFollowUp } from '../data/api';
import type { FollowUpType, UpcomingItem } from '../data/types';
import { SchedulePanel } from '../components/SchedulePanel';
import { useGaps } from './gaps';
import { useLive } from './live';
import { useRefreshAll } from './useRefreshAll';
import { useToast } from './toast';
import { useAsync } from './useAsync';
import { amsDate, amsMinutes, startOfDayInstant } from './time';

/**
 * Schedule a callback from the dashboard (Update 18).
 * schedule_follow_up writes a 'plan' event: it moves next_follow_up_at, shows in the
 * calendar and in the HubSpot card, and does not count as a call or an outcome.
 */

export interface ScheduleLead {
  lead_name: string;
  lead_key: string;
  hubspot_record_id?: string | null;
  /** Prefills the note; read from the lead when left out. */
  last_note?: string | null;
  /** next_follow_up_at as the caller knows it (used when it is beyond the 45-day list). */
  planned_at?: string | null;
}

export interface Plan {
  at: string;
  type: FollowUpType;
  note: string | null;
}

export const UPCOMING_DAYS = 45;
export const DAY_LAST_MIN = 19 * 60;

/** Minutes a slot takes: general callback 15, personal callback 30, deal next step 30. */
export function slotMinutes(i: Pick<UpcomingItem, 'kind' | 'outcome'>): number {
  if (i.outcome === 'personal_callback') return 30;
  if (i.kind === 'next_step' && i.outcome !== 'generic_callback') return 30;
  return 15;
}
export const typeMinutes = (t: FollowUpType) => (t === 'personal_callback' ? 30 : 15);
export const TYPE_LABEL: Record<FollowUpType, string> = { generic_callback: 'General callback', personal_callback: 'Personal callback' };

const planFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "Tue 16 Dec 10:00" (Amsterdam). */
export function fmtPlan(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${planFmt.format(d).replace(',', '')} ${hmFmt.format(d)}`;
}
export const fmtHm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Instant for an Amsterdam day and minutes since midnight. */
export const atInstant = (day: string, min: number) => new Date(startOfDayInstant(day).getTime() + min * 60_000);

const isPlanOutcome = (o: string | null): o is FollowUpType => o === 'generic_callback' || o === 'personal_callback';

interface ScheduleCtx {
  upcoming: UpcomingItem[];
  loaded: boolean;
  /** The lead's planned callback still to come, if any. */
  planOf: (leadKey: string, fallbackAt?: string | null) => Plan | null;
  /** Opens the panel; lead null = pick a lead first (calendar slot). */
  open: (lead: ScheduleLead | null, opts?: { at?: Date }) => void;
  save: (lead: ScheduleLead, at: Date, type: FollowUpType, note: string | null) => Promise<void>;
  remove: (lead: ScheduleLead) => Promise<void>;
  /** Changes after every save or removal (the calendar refetches on it). */
  version: number;
}

const Ctx = createContext<ScheduleCtx>({
  upcoming: [],
  loaded: false,
  planOf: () => null,
  open: () => undefined,
  save: async () => undefined,
  remove: async () => undefined,
  version: 0,
});

export function ScheduleProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / 2);
  const [version, setVersion] = useState(0);
  const q = useAsync(() => fetchUpcoming(UPCOMING_DAYS), [slowTick, version]);
  // Optimistic: lead_key → item (null = removed) until the next read comes back.
  const [local, setLocal] = useState<{ base: unknown; map: Map<string, UpcomingItem | null> }>({ base: null, map: new Map() });
  const overrides = local.base === q.data ? local.map : new Map<string, UpcomingItem | null>();
  const upcoming = useMemo(() => {
    const base = (q.data ?? []).filter((i) => !overrides.has(i.lead_key));
    for (const v of overrides.values()) if (v) base.push(v);
    return base.sort((a, b) => a.due_at.localeCompare(b.due_at));
  }, [q.data, overrides]);
  const byKey = useMemo(() => new Map(upcoming.map((i) => [i.lead_key, i])), [upcoming]);

  const refreshAll = useRefreshAll();
  const gaps = useGaps();
  const toast = useToast();
  const [panel, setPanel] = useState<{ lead: ScheduleLead | null; at?: Date; n: number } | null>(null);

  const planOf = useCallback(
    (leadKey: string, fallbackAt?: string | null): Plan | null => {
      const now = Date.now();
      const i = byKey.get(leadKey);
      if (i && new Date(i.due_at).getTime() > now && (i.kind === 'callback' || isPlanOutcome(i.outcome))) {
        return { at: i.due_at, type: isPlanOutcome(i.outcome) ? i.outcome : 'generic_callback', note: i.note };
      }
      if (!i && fallbackAt && new Date(fallbackAt).getTime() > now) return { at: fallbackAt, type: 'generic_callback', note: null };
      return null;
    },
    [byKey],
  );

  const changed = useCallback(
    (leadKey: string, item: UpcomingItem | null) => {
      setLocal((l) => {
        const map = new Map(l.base === q.data ? l.map : []);
        map.set(leadKey, item);
        return { base: q.data, map };
      });
      refreshAll();
      gaps.reload();
      setVersion((v) => v + 1);
    },
    [q.data, refreshAll, gaps],
  );

  const save = useCallback(
    async (lead: ScheduleLead, at: Date, type: FollowUpType, note: string | null) => {
      const prev = byKey.get(lead.lead_key);
      await scheduleFollowUp(lead.lead_name, at, type, note, lead.hubspot_record_id ?? prev?.hubspot_record_id ?? null);
      changed(lead.lead_key, {
        key: `${lead.lead_key}|${Math.floor(at.getTime() / 1000)}`,
        lead_name: lead.lead_name,
        lead_key: lead.lead_key,
        kind: prev?.kind === 'next_step' ? 'next_step' : 'callback',
        due_at: at.toISOString(),
        overdue: false,
        note: note && note.trim() ? note.trim() : null,
        phone: prev?.phone ?? null,
        brand: prev?.brand ?? null,
        hubspot_record_id: lead.hubspot_record_id ?? prev?.hubspot_record_id ?? null,
        potential_eur: prev?.potential_eur ?? null,
        outcome: type,
        important_note: prev?.important_note ?? null,
        important_at: prev?.important_at ?? null,
      });
      toast.show(`📅 Callback planned for ${lead.lead_name} — ${fmtPlan(at)} (shows in HubSpot)`);
    },
    [byKey, changed, toast],
  );

  const remove = useCallback(
    async (lead: ScheduleLead) => {
      const n = await cancelFollowUp(lead.lead_name);
      if (n > 0) {
        changed(lead.lead_key, null);
        toast.show(`📅 Planned callback for ${lead.lead_name} removed`);
      } else {
        toast.show(`Nothing removed: the callback for ${lead.lead_name} was planned in the HubSpot card. Plan a new time to replace it.`);
      }
    },
    [changed, toast],
  );

  const open = useCallback((lead: ScheduleLead | null, opts?: { at?: Date }) => {
    setPanel((p) => ({ lead, at: opts?.at, n: (p?.n ?? 0) + 1 }));
  }, []);

  const value = useMemo<ScheduleCtx>(
    () => ({ upcoming, loaded: q.data !== undefined, planOf, open, save, remove, version }),
    [upcoming, q.data, planOf, open, save, remove, version],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {panel && <SchedulePanel key={panel.n} lead={panel.lead} at={panel.at} onClose={() => setPanel(null)} />}
    </Ctx.Provider>
  );
}

export function useSchedule(): ScheduleCtx {
  return useContext(Ctx);
}

/** "📅 Schedule callback", or "📅 Tue 16 Dec 10:00" when one is planned (opens the panel to move or cancel). */
export function ScheduleButton({
  lead,
  variant = 'full',
  className = '',
  onOpen,
}: {
  lead: ScheduleLead;
  variant?: 'full' | 'small' | 'icon';
  className?: string;
  /** Called after the panel opens (the calendar closes its drawer). */
  onOpen?: () => void;
}) {
  const { planOf, open } = useSchedule();
  const plan = planOf(lead.lead_key, lead.planned_at);
  const label = plan
    ? `Callback for ${lead.lead_name} planned ${fmtPlan(plan.at)}: move or cancel`
    : `Schedule a callback for ${lead.lead_name}`;
  const cls = `btn ${variant === 'full' ? 'btn-small' : 'btn-small btn-ghost'} sched-btn sched-${variant} ${plan ? 'is-planned' : ''} ${className}`;
  return (
    <button
      type="button"
      className={cls}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        open(lead);
        onOpen?.();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <span aria-hidden="true">📅</span>
      {variant !== 'icon' && <span className="sched-btn-text">{plan ? fmtPlan(plan.at) : 'Schedule callback'}</span>}
    </button>
  );
}

// ---- Slot maths (shared with the panel and its tests) ----

export interface Slot {
  lead_key: string;
  lead_name: string;
  start: number;
  end: number;
  label: string;
}

/** The day's planned items as [start, end) minutes, without the lead itself. */
export function daySlots(upcoming: UpcomingItem[], day: string, exceptKey: string | null): Slot[] {
  return upcoming
    .filter((i) => i.lead_key !== exceptKey && amsDate(new Date(i.due_at)) === day)
    .map((i) => {
      const start = amsMinutes(new Date(i.due_at));
      const label = i.kind === 'next_step' && !isPlanOutcome(i.outcome) ? 'Deal next step' : i.outcome === 'personal_callback' ? 'Personal callback' : 'General callback';
      return { lead_key: i.lead_key, lead_name: i.lead_name, start, end: start + slotMinutes(i), label };
    })
    .sort((a, b) => a.start - b.start);
}

export const overlapsWith = (slots: Slot[], start: number, end: number) => slots.filter((s) => s.start < end && start < s.end);

/** First free 15-minute start at or after `from` that ends by 19:00, or null. */
export function nextFree(slots: Slot[], from: number, dur: number): number | null {
  for (let t = Math.ceil(from / 15) * 15; t + dur <= DAY_LAST_MIN; t += 15) {
    if (!overlapsWith(slots, t, t + dur).length) return t;
  }
  return null;
}

export { errorMessage };
