import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearImportantNote, errorMessage, fetchImportantNotes, hubspotUrl } from '../data/api';
import type { ImportantNote } from '../data/types';
import { fmtDateTime } from './format';
import { useLive } from './live';
import { useToast } from './toast';
import { useAsync } from './useAsync';
import { useRefreshAll } from './useRefreshAll';

/** How often the important notes are re-read (with the other pipeline data). */
const IMPORTANT_REFRESH_TICKS = 2; // the shared clock ticks every minute → every 2 minutes

interface ImportantCtx {
  /** lead_key → open important note. */
  map: Map<string, ImportantNote>;
  /** Newest first. */
  list: ImportantNote[];
  loading: boolean;
  error: string | null;
  /** Marks the lead's note as handled: optimistic everywhere, refetch, rollback + toast on error. */
  clear: (note: ImportantNote) => Promise<void>;
  /** Opens the note panel for a lead. */
  openPanel: (leadKey: string) => void;
  reload: () => void;
}

const Ctx = createContext<ImportantCtx>({
  map: new Map(),
  list: [],
  loading: false,
  error: null,
  clear: async () => undefined,
  openPanel: () => undefined,
  reload: () => undefined,
});

export function ImportantProvider({ children, onOpenLead }: { children: ReactNode; onOpenLead?: (leadKey: string, name: string) => void }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / IMPORTANT_REFRESH_TICKS);
  const q = useAsync(() => fetchImportantNotes(), [slowTick]);
  const { reload } = q;
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [panelKey, setPanelKey] = useState<string | null>(null);
  const toast = useToast();
  const refreshAll = useRefreshAll();

  // Stop hiding a lead once the server no longer lists its note. (A refresh that lands
  // while "Handled" is still saving keeps it hidden instead of flashing it back.)
  useEffect(() => {
    const present = new Set((q.data ?? []).map((n) => n.lead_key));
    setHidden((h) => {
      const next = new Set([...h].filter((k) => present.has(k)));
      return next.size === h.size ? h : next;
    });
  }, [q.data]);

  const list = useMemo(() => (q.data ?? []).filter((n) => !hidden.has(n.lead_key)), [q.data, hidden]);
  const map = useMemo(() => new Map(list.map((n) => [n.lead_key, n])), [list]);

  const clear = useCallback(
    async (note: ImportantNote) => {
      setHidden((h) => new Set(h).add(note.lead_key)); // optimistic, everywhere
      try {
        await clearImportantNote(note.lead_name);
        reload();
        refreshAll(); // timelines show it as handled
      } catch (e) {
        setHidden((h) => {
          const n = new Set(h);
          n.delete(note.lead_key);
          return n;
        });
        toast.show(`Could not mark the note for ${note.lead_name} as handled: ${errorMessage(e)}`);
      }
    },
    [reload, refreshAll, toast],
  );

  const value = useMemo(
    () => ({ map, list, loading: q.loading, error: q.error, clear, openPanel: setPanelKey, reload }),
    [map, list, q.loading, q.error, clear, reload],
  );

  const panelNote = panelKey ? map.get(panelKey) : undefined;

  return (
    <Ctx.Provider value={value}>
      {children}
      {panelNote && (
        <NotePanel
          note={panelNote}
          onClose={() => setPanelKey(null)}
          onHandled={() => {
            setPanelKey(null);
            void clear(panelNote);
          }}
          onOpenLead={
            onOpenLead
              ? () => {
                  setPanelKey(null);
                  onOpenLead(panelNote.lead_key, panelNote.lead_name);
                }
              : undefined
          }
        />
      )}
    </Ctx.Provider>
  );
}

export const useImportant = () => useContext(Ctx);

/** "3 days ago", "today", "yesterday". */
export function daysAgo(iso: string, now = new Date()): string {
  const d = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

/**
 * Small round red "!" next to a lead name when the lead has an open important note.
 * Hover shows the note; click opens the note panel. Inside another button (calendar
 * chips, list rows that are buttons) pass `inert` so it is only a marker.
 */
export function ImportantMark({ leadKey, inert = false }: { leadKey: string | null | undefined; inert?: boolean }) {
  const { map, openPanel } = useImportant();
  const n = leadKey ? map.get(leadKey) : undefined;
  if (!n) return null;
  const title = `Important note: ${n.note}`;
  if (inert) {
    return (
      <span className="imp-mark" title={title} aria-label={title} role="img">
        !
      </span>
    );
  }
  return (
    <button
      type="button"
      className="imp-mark"
      title={title}
      aria-label={`Important note for ${n.lead_name}: ${n.note}`}
      onClick={(e) => {
        e.stopPropagation();
        openPanel(n.lead_key);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      !
    </button>
  );
}

/** The red-bordered box with the full note and Handled ✓ (lead drawer, note panel). */
export function ImportantBox({ note, onHandled }: { note: ImportantNote; onHandled: () => void }) {
  return (
    <section className="imp-box" aria-label="Important note">
      <p className="imp-box-label">
        <span className="imp-mark" aria-hidden="true">
          !
        </span>
        Important note · {fmtDateTime(note.noted_at)}
      </p>
      <p className="imp-box-note">{note.note}</p>
      <button type="button" className="btn btn-small imp-handled" onClick={onHandled}>
        Handled ✓
      </button>
    </section>
  );
}

function NotePanel({ note, onClose, onHandled, onOpenLead }: { note: ImportantNote; onClose: () => void; onHandled: () => void; onOpenLead?: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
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
  const hs = hubspotUrl(note.hubspot_record_id);
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="confirm imp-panel" role="dialog" aria-modal="true" aria-labelledby="imp-panel-title" ref={panel} tabIndex={-1}>
        <div className="imp-panel-head">
          <h2 id="imp-panel-title">{note.lead_name}</h2>
          <button type="button" className="toast-close imp-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <ImportantBox note={note} onHandled={onHandled} />
        <div className="row-gap">
          {onOpenLead && (
            <button type="button" className="btn btn-small" onClick={onOpenLead}>
              Open lead
            </button>
          )}
          {hs && (
            <a className="hs-btn" href={hs} target="_blank" rel="noopener noreferrer">
              HubSpot
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
