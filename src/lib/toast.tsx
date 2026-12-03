import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../data/api';

interface ToastAction {
  label: string;
  run: () => Promise<void> | void;
}

interface Toast {
  id: number;
  text: string;
  action?: ToastAction;
  /** ms */
  duration: number;
}

const Ctx = createContext<{ show: (text: string, opts?: { action?: ToastAction; duration?: number }) => void }>({
  show: () => undefined,
});

/** Bottom toasts; an action (Undo) stays available for the toast's duration (10 s by default). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((text: string, opts: { action?: ToastAction; duration?: number } = {}) => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-2), { id, text, action: opts.action, duration: opts.duration ?? (opts.action ? 10_000 : 4_000) }]);
  }, []);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDone={() => dismiss(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastItem({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [left, setLeft] = useState(Math.ceil(toast.duration / 1000));

  useEffect(() => {
    if (busy) return;
    const t = window.setTimeout(onDone, toast.duration);
    const i = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(i);
    };
  }, [busy, onDone, toast.duration]);

  const run = async () => {
    if (!toast.action) return;
    setBusy(true);
    setErr(null);
    try {
      await toast.action.run();
      onDone();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="toast" role="status">
      <span>{err ? `Undo failed: ${err}` : toast.text}</span>
      {toast.action && (
        <button type="button" className="toast-action" onClick={() => void run()} disabled={busy}>
          {busy ? 'Undoing…' : `${toast.action.label} (${left})`}
        </button>
      )}
      <button type="button" className="toast-close" onClick={onDone} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

export const useToast = () => useContext(Ctx);
