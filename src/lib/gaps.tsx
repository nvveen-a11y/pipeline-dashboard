import { createContext, ReactNode, useContext, useMemo } from 'react';
import { fetchFollowUpGaps } from '../data/api';
import type { FollowUpGap } from '../data/types';
import { useLive } from './live';
import { useAsync } from './useAsync';

/**
 * Needs follow-up: leads you spoke to (callback booked or a deal) that no longer
 * have any visible follow-up. Read every 2 minutes with the other pipeline data.
 * A lead drops out by itself as soon as a callback or next step is booked.
 */
interface GapsCtx {
  /** In the database's order: priority, then the latest conversation first. */
  list: FollowUpGap[];
  map: Map<string, FollowUpGap>;
  keys: Set<string>;
  loaded: boolean;
  error: string | null;
  reload: () => void;
}

const Ctx = createContext<GapsCtx>({ list: [], map: new Map(), keys: new Set(), loaded: false, error: null, reload: () => undefined });

export function GapsProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / 2);
  const q = useAsync(() => fetchFollowUpGaps(), [slowTick]);
  const value = useMemo<GapsCtx>(() => {
    const list = q.data ?? [];
    const map = new Map(list.map((g) => [g.lead_key, g]));
    return { list, map, keys: new Set(map.keys()), loaded: q.data !== undefined, error: q.error, reload: q.reload };
  }, [q.data, q.error, q.reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useGaps = () => useContext(Ctx);

/** Small ↻ before a lead's name when it needs a follow-up; the reason as tooltip. */
export function GapMark({ leadKey }: { leadKey: string | null | undefined }) {
  const { map } = useGaps();
  const g = leadKey ? map.get(leadKey) : undefined;
  if (!g) return null;
  const title = `Needs follow-up · ${g.gap_reason}`;
  return (
    <span className="gap-mark" title={title} aria-label={title} role="img">
      ↻
    </span>
  );
}

/** "today", "yesterday", "3 days ago". */
export function daysAgoText(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}
