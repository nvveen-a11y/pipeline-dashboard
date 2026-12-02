import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { fetchBriefing } from '../data/api';
import type { Briefing } from '../data/types';
import { amsDate } from './time';
import { storageGet, storageSet } from './profile';
import { useAsync } from './useAsync';

interface BriefingCtx {
  /** Today's briefing, refreshed every 60 seconds. */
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
  const q = useAsync(() => fetchBriefing(), []);
  const { reload } = q;
  const [modalStep, setModalStep] = useState<1 | 2 | null>(null);

  useEffect(() => {
    const id = window.setInterval(reload, 60_000);
    return () => window.clearInterval(id);
  }, [reload]);

  // First dashboard open of the day: show the morning pop-up once.
  useEffect(() => {
    const today = amsDate();
    if (!storageGet(seenKey(today))) {
      storageSet(seenKey(today), '1');
      setModalStep(1);
    }
  }, []);

  const openModal = useCallback((step: 1 | 2) => setModalStep(step), []);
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
