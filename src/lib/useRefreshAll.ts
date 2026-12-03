import { useCallback } from 'react';
import { useBriefing } from './briefing';
import { useLive } from './live';

/**
 * After an edit: re-read everything that depends on it (pipeline / priority,
 * sales, deals per day, the board, the briefing and the Sales this month hero).
 * All of those are live queries, so one shared refresh covers them.
 */
export function useRefreshAll(): () => void {
  const { refreshNow } = useLive();
  const { reload } = useBriefing();
  return useCallback(() => {
    refreshNow();
    reload();
  }, [refreshNow, reload]);
}
