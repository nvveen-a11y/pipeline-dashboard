import { KeyboardEvent, ReactNode, useEffect, useRef } from 'react';

/** Open drawers, innermost last: only the top one reacts to Escape. */
const stack: symbol[] = [];

/** Right-side panel: focus moves in on open and back on close; Escape closes; Tab stays inside. */
export function Drawer({
  labelledBy,
  onClose,
  children,
  wide = false,
}: {
  labelledBy: string;
  onClose: () => void;
  children: (closeButtonRef: React.RefObject<HTMLButtonElement>, panelRef: React.RefObject<HTMLDivElement>) => ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const me = Symbol('drawer');
    stack.push(me);
    (closeBtn.current ?? panel.current)?.focus();
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && stack[stack.length - 1] === me) {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onEsc);
    return () => {
      stack.splice(stack.indexOf(me), 1);
      document.removeEventListener('keydown', onEsc);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const focusable = panel.current.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={`drawer ${wide ? 'drawer-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        ref={panel}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children(closeBtn, panel)}
      </div>
    </div>
  );
}
