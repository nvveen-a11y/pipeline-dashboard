import { ReactNode } from 'react';
import type { Stage } from '../data/types';
import { displayBrand, STAGE_LABEL } from '../data/types';
import { hubspotUrl, PAGE_SIZE, websiteUrl } from '../data/api';
import { fmtInt } from '../lib/format';
import type { GoalStatus } from '../lib/metrics';

export function Card({
  title,
  action,
  children,
  className = '',
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Skeleton({ lines = 3, height }: { lines?: number; height?: number }) {
  if (height) return <div className="skeleton" style={{ height }} aria-hidden="true" />;
  return (
    <div aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton skeleton-line" style={{ width: `${90 - (i % 3) * 15}%` }} />
      ))}
    </div>
  );
}

export function Loading({ lines, height, label = 'Loading' }: { lines?: number; height?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      <Skeleton lines={lines} height={height} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Score as x/10: green 7–10, amber 4–6, grey 1–3. A dot marks the user's own read. */
export function ScorePill({ score, mine = false, batchScore }: { score: number | null; mine?: boolean; batchScore?: number | null }) {
  if (score == null) return <span className="pill pill-muted">–</span>;
  const cls = score >= 7 ? 'pill-good' : score >= 4 ? 'pill-warn' : 'pill-muted';
  const title = mine
    ? `Your read${batchScore != null ? ` (batch: ${batchScore}/10)` : ' (no batch score)'}`
    : `Score ${score} out of 10`;
  return (
    <span className={`pill ${cls} ${mine ? 'pill-mine' : ''}`} title={title}>
      {mine && <span className="mine-dot" aria-hidden="true" />}
      {score}/10
      {mine && <span className="sr-only"> (your read)</span>}
    </span>
  );
}

/** Brand as a quiet chip; legacy names shown as Online Essentials EU. */
export function BrandChip({ brand }: { brand: string | null | undefined }) {
  const b = displayBrand(brand);
  if (!b) {
    return (
      <span className="muted" title="Set it in the lead drawer or in HubSpot's Lead intel panel">
        –<span className="sr-only">No brand</span>
      </span>
    );
  }
  return <span className="brand-chip">{b}</span>;
}

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`stage stage-${stage}`}>{STAGE_LABEL[stage] ?? stage}</span>;
}

export function Progress({ value, target, status }: { value: number; target: number; status: GoalStatus }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div
      className="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={status === 'good' ? 'On target' : status === 'warn' ? 'Behind target' : 'Well behind target'}
    >
      <div className={`progress-fill progress-${status}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function LeadLinks({
  hubspotId,
  website,
  name,
  phone,
}: {
  hubspotId: string | null;
  website: string | null;
  name: string;
  phone?: string | null;
}) {
  const hs = hubspotUrl(hubspotId);
  const site = websiteUrl(website);
  if (!hs && !site && !phone) return null;
  // Links sit inside clickable rows: don't let a click also open the drawer.
  const stop = (e: React.MouseEvent | React.KeyboardEvent) => e.stopPropagation();
  return (
    <span className="lead-links" onClick={stop} onKeyDown={stop}>
      {phone && (
        <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="phone-link" aria-label={`Call ${name}: ${phone}`}>
          {phone}
        </a>
      )}
      {hs && (
        <a href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name} in HubSpot (new tab)`}>
          HubSpot
        </a>
      )}
      {site && (
        <a href={site} target="_blank" rel="noopener noreferrer" aria-label={`Open website of ${name} (new tab)`}>
          Website
        </a>
      )}
    </span>
  );
}

export function Pagination({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  return (
    <nav className="pagination" aria-label="Pages">
      <span className="muted">
        {fmtInt(from)}–{fmtInt(to)} of {fmtInt(total)}
      </span>
      <button type="button" className="btn btn-ghost btn-small" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="muted">
        Page {page + 1} of {pages}
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-small"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
