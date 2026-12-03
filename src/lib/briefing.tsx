import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { fetchBriefing } from '../data/api';
import type { Briefing } from '../data/types';
import { amsDate } from './time';
import { storageGet, storageSet } from './profile';
import { useAsync } from './useAsync';
import { useLive } from './live';

interface BriefingCtx {
  /** Today's briefing, refreshed with the dashboard (every minute). */
  data: Briefing | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
  /** Morning pop-up: null = closed. */
  modalStep: 1 | 2 | null;
  openModal: (step: 1 | 2) => void;
  closeModal: () => void;
}

const Ctx = createContext<BriefingCtx | null>(null);
const seenKey = (day: string) => `briefing-seen:${day}`;

export function BriefingProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  // The briefing is for "today": when the date rolls over (dashboard left open
  // overnight), it re-reads for the new day.
  const today = amsDate();
  const q = useAsync(() => fetchBriefing(), [today], { live: true });
  const { reload } = q;
  const [modalStep, setModalStep] = useState<1 | 2 | null>(null);

  // First dashboard open of the day: show the morning pop-up once. Checked again on
  // every refresh, so a dashboard left open overnight greets you the next morning.
  useEffect(() => {
    if (!storageGet(seenKey(today))) {
      storageSet(seenKey(today), '1');
      setModalStep(1);
    }
  }, [today, tick]);

  // Opening (or restarting) the pop-up re-reads the briefing, so mid-day it shows
  // what is handled, what is still open and the money within reach right now.
  const openModal = useCallback(
    (step: 1 | 2) => {
      reload();
      setModalStep(step);
    },
    [reload],
  );
  const closeModal = useCallback(() => setModalStep(null), []);

  return (
    <Ctx.Provider value={{ data: q.data, error: q.error, loading: q.loading, reload, modalStep, openModal, closeModal }}>
      {children}
    </Ctx.Provider>
  );
}

export function useBriefing(): BriefingCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBriefing outside BriefingProvider');
  return v;
}

/** Agenda items still to do (open or overdue). */
export function openAgendaCount(b: Briefing | undefined): number {
  return b ? b.agenda.filter((a) => a.status === 'open' || a.status === 'overdue').length : 0;
}
