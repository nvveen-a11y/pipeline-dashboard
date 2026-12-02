import { DependencyList, useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../data/api';
import { useLive } from './live';

export interface AsyncState<T> {
  data: T | undefined;
  error: string | null;
  /** True only for a visible (re)load; background refreshes keep this false. */
  loading: boolean;
  reload: () => void;
}

export interface AsyncOptions {
  /**
   * Re-run on the dashboard's shared refresh (every minute, and when the tab comes
   * back). The refresh happens in the background: old data stays on screen, no
   * loading state, and a failed refresh keeps the last good data.
   */
  live?: boolean;
}

/** Runs a data-module call and tracks loading / error. Keeps old data while reloading. */
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList, opts: AsyncOptions = {}): AsyncState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const { tick: liveTick, reportResult } = useLive();
  const effectiveLiveTick = opts.live ? liveTick : 0;
  const lastLiveTick = useRef(effectiveLiveTick);
  const hasData = useRef(false);

  useEffect(() => {
    let alive = true;
    // Only the shared refresh changed: refresh quietly in the background.
    const silent = effectiveLiveTick !== lastLiveTick.current && hasData.current;
    lastLiveTick.current = effectiveLiveTick;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    fn().then(
      (d) => {
        if (!alive) return;
        hasData.current = true;
        setData(d);
        setError(null);
        setLoading(false);
        if (silent) reportResult(true);
      },
      (e: unknown) => {
        if (!alive) return;
        if (silent) {
          reportResult(false); // keep the last good data; the header says it is retrying
          return;
        }
        setError(errorMessage(e));
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, effectiveLiveTick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}
