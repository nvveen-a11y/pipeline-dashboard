import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/** How often everything on screen re-reads while the tab is visible. */
export const REFRESH_MS = 60_000;
/** Coming back to the tab refreshes at once if the data is older than this. */
const STALE_ON_RETURN_MS = 15_000;

interface Live {
  /** Bumps on every refresh; live queries re-run when it changes. */
  tick: number;
  lastRefresh: Date;
  /** True when the last background refresh failed (shown in the header). */
  failing: boolean;
  refreshNow: () => void;
  reportResult: (ok: boolean) => void;
}

const Ctx = createContext<Live>({
  tick: 0,
  lastRefresh: new Date(),
  failing: false,
  refreshNow: () => undefined,
  reportResult: () => undefined,
});

/**
 * One shared clock for the whole dashboard: every minute while the tab is visible,
 * straight away when the tab or window comes back, paused while hidden.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [tick, setTick] = useState(0);
  const [lastRefresh, setLastRefresh] = useState(() => new Date());
  const [failing, setFailing] = useState(false);
  const last = useRef(Date.now());

  const refreshNow = useCallback(() => {
    last.current = Date.now();
    setLastRefresh(new Date());
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearInterval(timer);
      if (document.visibilityState === 'visible') timer = window.setInterval(refreshNow, REFRESH_MS);
    };
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return schedule();
      if (Date.now() - last.current >= STALE_ON_RETURN_MS) refreshNow();
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', refreshNow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', refreshNow);
    };
  }, [refreshNow]);

  const reportResult = useCallback((ok: boolean) => setFailing(!ok), []);

  const value = useMemo(
    () => ({ tick, lastRefresh, failing, refreshNow, reportResult }),
    [tick, lastRefresh, failing, refreshNow, reportResult],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLive = () => useContext(Ctx);
