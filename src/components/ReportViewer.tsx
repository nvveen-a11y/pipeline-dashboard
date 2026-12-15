import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchReportFiles, ReportFiles } from '../data/api';
import { rewriteHtml, safeKey } from '../lib/reportViewer';

/** Signed links last one hour; fetch the list again after 50 minutes. */
const MAX_AGE = 50 * 60_000;
const cache = new Map<string, { at: number; files: ReportFiles }>();

export type FilesError = 'wrong_password' | 'locked' | 'not_found' | 'password_required' | 'error';

/** The signed file list of a project's report, cached for 50 minutes. */
export async function reportFiles(projectId: string, password: string | null, force = false): Promise<ReportFiles | FilesError> {
  const hit = cache.get(projectId);
  if (!force && hit && Date.now() - hit.at < MAX_AGE) return hit.files;
  const r = await fetchReportFiles(projectId, password);
  if ('error' in r) return r.error;
  cache.set(projectId, { at: Date.now(), files: r.ok });
  return r.ok;
}

export function forgetReportFiles(projectId?: string) {
  if (projectId) cache.delete(projectId);
  else cache.clear();
}

export const FILES_ERROR_TEXT: Record<FilesError, string> = {
  wrong_password: "That password isn't right.",
  locked: 'Too many attempts. Try again in 15 minutes.',
  password_required: 'Enter the password to open this page.',
  not_found: 'This report has not been uploaded yet, or it is no longer shared.',
  error: 'The report could not be opened. Try again in a moment.',
};

const isPage = (p: string) => /\.html?$/i.test(p);

/**
 * Full-screen viewer for an uploaded report. The page is rewritten to signed links and shown
 * in a sandboxed iframe (scripts and pop-ups allowed, no same-origin), so the report can never
 * reach the dashboard's session. Internal page links come back as messages; Back walks them.
 */
export function ReportViewer({
  projectId,
  title,
  password,
  onClose,
}: {
  projectId: string;
  title: string;
  password: string | null;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<string[]>([]);
  const [html, setHtml] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'loading' | 'error'; text: string } | null>({ kind: 'loading', text: 'Opening the report…' });
  const [missing, setMissing] = useState<string[]>([]);
  const frame = useRef<HTMLIFrameElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openedAt = useRef(Date.now());
  const seq = useRef(0);

  const load = useCallback(
    async (path: string | null) => {
      const my = ++seq.current;
      setStatus({ kind: 'loading', text: 'Opening the report…' });
      // Viewer open for more than 50 minutes: the signed links are about to expire.
      const stale = Date.now() - openedAt.current > MAX_AGE;
      if (stale) openedAt.current = Date.now();
      const files = await reportFiles(projectId, password, stale);
      if (my !== seq.current) return;
      if (typeof files === 'string') return setStatus({ kind: 'error', text: FILES_ERROR_TEXT[files] });
      const target = path ?? files.entry;
      const key = safeKey(target);
      const url = files.files[key];
      if (!url) {
        return setStatus({
          kind: 'error',
          text: `“${target}” is not in the uploaded report. ${path ? 'Go back, or open the report again.' : 'Upload the report again, or pick another start page.'}`,
        });
      }
      if (!isPage(key)) {
        // A PDF or image as the start page: open it directly.
        window.open(url, '_blank', 'noopener');
        setStatus({ kind: 'error', text: 'The report opened in a new tab.' });
        return;
      }
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const size = Number(res.headers.get('content-length') || 0);
        if (size > 1_000_000) setStatus({ kind: 'loading', text: `Loading a big page (${(size / 1_048_576).toFixed(1).replace('.', ',')} MB)…` });
        const text = await res.text();
        const out = await rewriteHtml(text, key, files.files, async (u) => {
          const r = await fetch(u);
          if (!r.ok) throw new Error(String(r.status));
          return r.text();
        });
        if (my !== seq.current) return;
        setHtml(out.html);
        setMissing(out.missing);
        setStack((s) => (path === null ? [key] : s[s.length - 1] === key ? s : [...s, key]));
        setStatus(null);
      } catch {
        if (my === seq.current) setStatus({ kind: 'error', text: 'This page could not be loaded. Try again in a moment.' });
      }
    },
    [projectId, password],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  // Messages from the report: only from this iframe's own window.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as { xw?: string; path?: string } | null;
      if (d?.xw === 'close') return onClose();
      if (!d || d.xw !== 'page' || typeof d.path !== 'string') return;
      const path = d.path.split('#')[0];
      if (path) void load(path);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [load, onClose]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [onClose]);

  const back = () => {
    if (stack.length < 2) return;
    const prevPath = stack[stack.length - 2];
    setStack((s) => s.slice(0, -2));
    void load(prevPath);
  };

  const openTab = () => {
    if (!html) return;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <div className="xw-viewer" role="dialog" aria-modal="true" aria-labelledby="xw-viewer-title">
      <div className="xw-viewer-bar">
        <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={back} disabled={stack.length < 2}>
          ← Back
        </button>
        <h2 id="xw-viewer-title" className="xw-viewer-title" title={title}>
          {title}
        </h2>
        <button type="button" className="pbtn pbtn-ghost pbtn-small xw-viewer-tab" onClick={openTab} disabled={!html}>
          Open in new tab
        </button>
        <button ref={closeRef} type="button" className="pbtn pbtn-primary pbtn-small" onClick={onClose}>
          Close
        </button>
      </div>
      {missing.length > 0 && !status && (
        <p className="xw-viewer-missing" role="status">
          {missing.length === 1 ? '1 file' : `${missing.length} files`} of this page {missing.length === 1 ? 'is' : 'are'} missing from the upload
          {missing.length <= 3 ? `: ${missing.join(', ')}` : ''}.
        </p>
      )}
      <div className="xw-viewer-body">
        {html && (
          <iframe
            ref={frame}
            title={title}
            className="xw-viewer-frame"
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            srcDoc={html}
          />
        )}
        {status && (
          <div className={`xw-viewer-status ${status.kind === 'error' ? 'is-error' : ''}`} role={status.kind === 'error' ? 'alert' : 'status'}>
            {status.kind === 'loading' && <span className="xw-spinner" aria-hidden="true" />}
            <span>{status.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
