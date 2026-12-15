import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dashboardUrl, errorMessage, fetchExtraWork, fetchWorkProjects } from '../data/api';
import type { ExtraWork, ShareError, WorkProjectRow, WorkProjectView } from '../data/types';
import { WORK_CATEGORIES } from '../data/types';
import { Empty, Loading } from '../components/ui';
import { forgetReportFiles, reportFiles, ReportViewer } from '../components/ReportViewer';
import { safeKey } from '../lib/reportViewer';
import { useAccount } from '../lib/account';
import { ProjectForm, UploadDialog } from './ExtraWorkOwner';
import { ManagerTabs } from '../components/ManagerTabs';

export const AI_TEXT =
  'AI automatic estimation: reconstructed from dated files, screenshots and changes, not from time tracking. Each project explains its method.';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const parts = (d: string) => {
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  return { y, m, d: dd };
};
/** "10 sep – 26 nov 2026", "since 30 nov 2026". */
export function fmtPeriod(start: string | null, end: string | null): string {
  if (!start && !end) return '';
  const f = (d: string, year = true) => {
    const p = parts(d);
    return `${p.d} ${MONTHS[p.m - 1]}${year ? ` ${p.y}` : ''}`;
  };
  if (start && !end) return `since ${f(start)}`;
  if (!start && end) return `until ${f(end)}`;
  const sameYear = parts(start!).y === parts(end!).y;
  return `${f(start!, !sameYear)} – ${f(end!)}`;
}

const hFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });
export const fmtHours = (n: number | null | undefined) => (n == null ? '–' : hFmt.format(Number(n)));
const monthName = (m: string) => {
  const p = parts(m);
  return `${MONTHS[p.m - 1].charAt(0).toUpperCase()}${MONTHS[p.m - 1].slice(1)} ${p.y}`;
};
const fmtMins = (n: number) => (n ? `${Math.floor(n / 60)} h${n % 60 ? ` ${String(n % 60).padStart(2, '0')}` : ''}` : '—');
const workCat = (k: string) => WORK_CATEGORIES.find((c) => c.key === k)?.label ?? k;

const STATUS: Record<WorkProjectView['status'], { label: string; cls: string }> = {
  done: { label: 'Done', cls: 'xw-st-done' },
  live: { label: 'Live', cls: 'xw-st-live' },
  in_progress: { label: 'In progress', cls: 'xw-st-progress' },
};

/** "AI estimate" pill: the explanation on hover, focus and tap, kept inside the screen. */
export function AiPill({ basis = 'AI estimate', small = false }: { basis?: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const shown = open || pinned;
  useEffect(() => {
    if (!pinned) return;
    const off = (e: Event) => ref.current && !ref.current.contains(e.target as Node) && setPinned(false);
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [pinned]);
  useLayoutEffect(() => {
    const el = tip.current;
    if (!shown || !el) return;
    el.style.transform = '';
    const r = el.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 12);
    const shift = over > 0 ? Math.min(over, r.left - 12) : 0;
    if (shift > 0) el.style.transform = `translateX(${-shift}px)`;
  }, [shown]);
  if (basis !== 'AI estimate') return <span className={`xw-basis ${small ? 'is-small' : ''}`}>{basis}</span>;
  return (
    <span className="xw-ai" ref={ref} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className={`xw-basis xw-basis-ai ${small ? 'is-small' : ''}`}
        aria-expanded={shown}
        onClick={() => setPinned((p) => !p)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        AI estimate <span aria-hidden="true">ⓘ</span>
      </button>
      {shown && (
        <span className="xw-ai-tip" role="tooltip" ref={tip}>
          {AI_TEXT}
        </span>
      )}
    </span>
  );
}

/** Cover image, fetched (signed link) only when the card scrolls into view. */
function Cover({ project, password }: { project: WorkProjectView; password: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) return setVisible(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !project.cover_path || !project.has_report) return;
    let alive = true;
    void reportFiles(project.id, password).then((f) => {
      if (alive && typeof f !== 'string') setSrc(f.files[safeKey(project.cover_path!)] ?? null);
    });
    return () => {
      alive = false;
    };
  }, [visible, project.id, project.cover_path, project.has_report, password]);
  if (!project.cover_path || !project.has_report) return null;
  return (
    <div className="xw-cover" ref={ref}>
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="skeleton xw-cover-ph" />}
    </div>
  );
}

function ProjectCard({
  p,
  password,
  onOpen,
  owner,
}: {
  p: WorkProjectView;
  password: string | null;
  onOpen: (p: WorkProjectView) => void;
  owner?: { row: WorkProjectRow | undefined; onEdit: () => void; onUpload: () => void };
}) {
  const st = STATUS[p.status] ?? STATUS.done;
  const maxB = Math.max(1, ...p.breakdown.map((b) => Number(b.hours) || 0));
  const hidden = owner?.row && !owner.row.visible_to_manager;
  return (
    <article className={`card xw-card ${hidden ? 'is-hidden' : ''}`} aria-labelledby={`xw-${p.id}`}>
      <Cover project={p} password={password} />
      <div className="xw-card-body">
        <div className="xw-badges">
          <span className={`xw-badge ${st.cls}`}>{st.label}</span>
          <span className={`xw-badge ${p.initiative === 'own' ? 'xw-own' : 'xw-assigned'}`}>{p.initiative === 'own' ? 'Own initiative' : 'Assigned'}</span>
          <span className="xw-badge xw-cat">{p.category}</span>
          {hidden && <span className="xw-badge xw-private">Hidden from manager</span>}
        </div>
        <h3 id={`xw-${p.id}`} className="xw-card-title">
          {p.title}
        </h3>
        {p.subtitle && <p className="xw-card-sub">{p.subtitle}</p>}
        {(p.period_start || p.period_end) && <p className="xw-period num">{fmtPeriod(p.period_start, p.period_end)}</p>}

        {p.hours != null && (
          <div className="xw-hours">
            <span className="xw-hours-num num">≈ {fmtHours(p.hours)} h</span>
            <AiPill basis={p.hours_basis} small />
            {p.hours_low != null && p.hours_high != null && (
              <span className="xw-range num">
                range {fmtHours(p.hours_low)}–{fmtHours(p.hours_high)} h
              </span>
            )}
          </div>
        )}

        {p.highlights.length > 0 && (
          <ul className="xw-highlights">
            {p.highlights.map((h, i) => (
              <li key={i}>
                <strong className="num">{h.value}</strong>
                <span>{h.label}</span>
              </li>
            ))}
          </ul>
        )}

        {p.breakdown.length > 0 && (
          <ul className="xw-breakdown" aria-label="Where the hours went">
            {p.breakdown.map((b, i) => (
              <li key={i}>
                <span className="xw-bd-label">{b.label}</span>
                <span className="xw-bd-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(2, ((Number(b.hours) || 0) / maxB) * 100)}%` }} />
                </span>
                <span className="xw-bd-h num">{fmtHours(b.hours)} h</span>
              </li>
            ))}
          </ul>
        )}

        {p.summary && <p className="xw-summary">{p.summary}</p>}

        {p.hours_note && (
          <details className="xw-method">
            <summary>How the hours were estimated</summary>
            <p>{p.hours_note}</p>
          </details>
        )}

        <div className="xw-card-actions">
          {p.has_report ? (
            <button type="button" className="pbtn pbtn-primary pbtn-small" onClick={() => onOpen(p)}>
              Open full report
            </button>
          ) : owner ? (
            <span className="xw-muted">No report uploaded yet</span>
          ) : null}
          {owner && (
            <>
              <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={owner.onUpload}>
                {p.has_report ? 'Replace report' : 'Upload report'}
              </button>
              <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={owner.onEdit}>
                Edit
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

const LOG = '__log__';

/**
 * Total extra work: the projects (hours are estimates, never tracked unless the basis says so)
 * and the daily work log. password null = the signed-in owner (with the owner tools).
 */
export function ExtraWorkView({
  password,
  owner = false,
  onTitle,
  onDenied,
}: {
  password: string | null;
  owner?: boolean;
  onTitle?: (title: string) => void;
  onDenied?: (code: ShareError) => void;
}) {
  const [data, setData] = useState<ExtraWork | null>(null);
  const [rows, setRows] = useState<WorkProjectRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [viewing, setViewing] = useState<WorkProjectView | null>(null);
  const [editing, setEditing] = useState<WorkProjectRow | 'new' | null>(null);
  const [uploading, setUploading] = useState<WorkProjectRow | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetchExtraWork(password);
      if ('error' in r) {
        if (onDenied) onDenied(r.error);
        else setError('This page could not be opened.');
        return;
      }
      setData(r.data);
      onTitle?.(r.data.title);
      if (owner) setRows(await fetchWorkProjects());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [password, owner, onTitle, onDenied]);
  useEffect(() => {
    void load();
  }, [load]);

  const cats = useMemo(() => {
    const m = new Map<string, { n: number; h: number }>();
    for (const p of data?.projects ?? []) {
      const c = m.get(p.category) ?? { n: 0, h: 0 };
      c.n++;
      c.h += Number(p.hours) || 0;
      m.set(p.category, c);
    }
    return [...m.entries()];
  }, [data]);

  if (error) return <div className="error-box" role="alert">{error}</div>;
  if (!data) return <Loading lines={6} label="Opening Total extra work" />;

  const t = data.totals;
  const logItems = data.daily_log.reduce((s, x) => s + x.items, 0);
  const shown = data.projects.filter((p) => !filter || (filter !== LOG && p.category === filter));
  const showLog = !filter || filter === LOG;
  const rowOf = (id: string) => rows.find((r) => r.id === id);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${dashboardUrl()}#/extra-work`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      window.prompt('Copy this link', `${dashboardUrl()}#/extra-work`);
    }
  };

  return (
    <div className="xw">
      <section className="card xw-top" aria-label="Total extra work">
        <div className="xw-total">
          <span className="xw-total-num num">≈ {fmtHours(t.project_hours)} h</span>
          <AiPill />
        </div>
        <dl className="xw-stats">
          <div>
            <dt>Projects</dt>
            <dd className="num">{t.projects}</dd>
          </div>
          <div>
            <dt>Daily work log</dt>
            <dd className="num">{Number(t.log_hours) > 0 ? `${fmtHours(t.log_hours)} h` : '—'}</dd>
            {!(Number(t.log_hours) > 0) && <dd className="xw-muted xw-stat-note">{logItems ? 'minutes not filled in yet' : 'nothing logged yet'}</dd>}
          </div>
        </dl>
        {owner && (
          <div className="xw-owner-bar">
            <button type="button" className="pbtn pbtn-primary pbtn-small" onClick={() => setEditing('new')}>
              + Add project
            </button>
            <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => void share()}>
              Share with manager
            </button>
            {copied && (
              <span className="xw-copied" role="status">
                Link copied. The password is the same as for Commissions.
              </span>
            )}
          </div>
        )}
      </section>

      {(cats.length > 0 || logItems > 0) && (
        <div className="xw-chips" role="group" aria-label="Filter by category">
          <button type="button" className={`chip ${!filter ? 'on' : ''}`} aria-pressed={!filter} onClick={() => setFilter(null)}>
            All
          </button>
          {cats.map(([c, v]) => (
            <button key={c} type="button" className={`chip ${filter === c ? 'on' : ''}`} aria-pressed={filter === c} onClick={() => setFilter(filter === c ? null : c)}>
              {c} <span className="chip-count num">{v.n} · {fmtHours(v.h)} h</span>
            </button>
          ))}
          {logItems > 0 && (
            <button type="button" className={`chip ${filter === LOG ? 'on' : ''}`} aria-pressed={filter === LOG} onClick={() => setFilter(filter === LOG ? null : LOG)}>
              Daily work log{' '}
              <span className="chip-count num">
                {logItems}
                {Number(t.log_hours) > 0 ? ` · ${fmtHours(t.log_hours)} h` : ''}
              </span>
            </button>
          )}
        </div>
      )}

      {filter !== LOG &&
        (shown.length ? (
          <div className="xw-cards">
            {shown.map((p) => (
              <ProjectCard
                key={p.id}
                p={p}
                password={password}
                onOpen={setViewing}
                owner={
                  owner
                    ? {
                        row: rowOf(p.id),
                        onEdit: () => setEditing(rowOf(p.id) ?? null),
                        onUpload: () => setUploading(rowOf(p.id) ?? null),
                      }
                    : undefined
                }
              />
            ))}
          </div>
        ) : (
          <Empty>{owner ? 'No projects yet. Add your first one with “+ Add project”.' : 'No projects shared yet.'}</Empty>
        ))}

      {showLog && (
        <section className="card xw-log" aria-labelledby="xw-log-title">
          <h2 id="xw-log-title" className="xw-h2">
            Daily work log
          </h2>
          {data.daily_log.length ? (
            <div className="table-wrap">
              <table className="xw-log-table">
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Category</th>
                    <th scope="col" className="num">
                      Items
                    </th>
                    <th scope="col" className="num">
                      Time
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily_log.map((r, i) => (
                    <tr key={i}>
                      <td>{monthName(r.month)}</td>
                      <td>{workCat(r.category)}</td>
                      <td className="num">{r.items}</td>
                      <td className="num">{fmtMins(r.minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>Nothing in the daily work log yet: extra tasks added on Daily performance show up here per month.</Empty>
          )}
        </section>
      )}

      {viewing && <ReportViewer projectId={viewing.id} title={viewing.title} password={password} onClose={() => setViewing(null)} />}
      {owner && editing && (
        <ProjectForm
          row={editing === 'new' ? null : editing}
          categories={cats.map(([c]) => c)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {owner && uploading && (
        <UploadDialog
          row={uploading}
          onClose={() => setUploading(null)}
          onDone={() => {
            forgetReportFiles(uploading.id);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Signed in: the same page with the owner tools. */
export function ExtraWorkOwnerPage() {
  const { name } = useAccount();
  return (
    <div className="page xw-owner">
      <ManagerTabs />
      <h1 className="page-title">Total extra work · {name}</h1>
      <ExtraWorkView password={null} owner />
    </div>
  );
}
