import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  errorMessage,
  fetchCommissionReport,
  fetchCommissionShare,
  hubspotUrl,
  setCommissionPassword,
  setCommissionSharing,
  setSaleConfirmation,
} from '../data/api';
import type { CommissionItem, CommissionMonth, CommissionReport, CommissionReportError, CommissionShareState, CommissionStatus } from '../data/types';
import { COMMISSION_STATUSES, COMMISSION_STATUS_LABEL } from '../data/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Loading } from '../components/ui';
import { fmtInt, fmtMonth as fmtMonthRaw, fmtPhone, telHref } from '../lib/format';
import { useRefreshAll } from '../lib/useRefreshAll';

/** Password lives in memory and sessionStorage only (gone when the tab closes). */
const PW_KEY = 'commissions.pw';
const ss = {
  get: () => {
    try {
      return sessionStorage.getItem(PW_KEY);
    } catch {
      return null;
    }
  },
  set: (v: string) => {
    try {
      sessionStorage.setItem(PW_KEY, v);
    } catch {
      /* private mode: memory only */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(PW_KEY);
    } catch {
      /* ignore */
    }
  },
};

/** The static platform tour, published beside the app (public/tour.html). */
export const TOUR_URL = `${import.meta.env.BASE_URL}tour.html`;

const CompassIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
    <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path d="M10.6 5.4 9.1 9.1 5.4 10.6 6.9 6.9z" fill="currentColor" />
  </svg>
);

function TourLink({ className = '' }: { className?: string }) {
  return (
    <a className={`pbtn pbtn-ghost cm-tour-btn ${className}`} href={TOUR_URL}>
      <CompassIcon />
      Take the tour
    </a>
  );
}

const ERROR_TEXT: Record<CommissionReportError, string> = {
  wrong_password: "That password isn't right.",
  locked: 'Too many attempts. Try again in 15 minutes.',
  password_required: 'Enter the password to open this page.',
};

const eurFmt = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Always with cents, as on the commission sheet: "€ 1.310,40". */
const fmtEur = (n: number, _precise?: boolean) => eurFmt.format(n || 0);
const fmtMonth = (key: string) => {
  const s = fmtMonthRaw(key);
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const dayFmt = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', year: 'numeric' });
const fmtDay = (d: string | null) => (d ? dayFmt.format(new Date(`${d}T12:00:00Z`)) : '—');
const monthKeyOf = (m: CommissionMonth) => m.month.slice(0, 7);
const sortItems = (items: CommissionItem[]) =>
  [...items].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.customer.localeCompare(b.customer));

/** Keeps search engines away while the commissions route is open. */
function useNoIndex() {
  useEffect(() => {
    const m = document.createElement('meta');
    m.name = 'robots';
    m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => m.remove();
  }, []);
}

// ---- Report --------------------------------------------------------------------------------

interface OwnerTools {
  onStatus: (item: CommissionItem, status: CommissionStatus) => Promise<void>;
  /** Sale ids shared by different sales (old database grouping); their status can't be set one by one. */
  ambiguous: Set<string>;
}

function Tiles({ total, confirmed, open, cancelled, sales }: { total: number; confirmed: number; open: number; cancelled: number; sales: number }) {
  return (
    <div className="cm-tiles">
      <div className="cm-tile cm-tile-main">
        <span className="cm-tile-label">Total commission</span>
        <span className="cm-tile-num num">{fmtEur(total, true)}</span>
      </div>
      <div className="cm-tile">
        <span className="cm-tile-label">Confirmed</span>
        <span className="cm-tile-num num cm-ok">{fmtEur(confirmed, true)}</span>
      </div>
      <div className="cm-tile">
        <span className="cm-tile-label">Open</span>
        <span className="cm-tile-num num">{fmtEur(open, true)}</span>
        <span className="cm-tile-sub">in progress + pending</span>
      </div>
      <div className="cm-tile cm-tile-muted">
        <span className="cm-tile-label">Cancelled</span>
        <span className="cm-tile-num num">
          <s>{fmtEur(cancelled, true)}</s>
        </span>
      </div>
      <div className="cm-tile">
        <span className="cm-tile-label">Sales</span>
        <span className="cm-tile-num num">{fmtInt(sales)}</span>
      </div>
    </div>
  );
}

function StatusCell({ item, owner }: { item: CommissionItem; owner?: OwnerTools }) {
  const chip = <span className={`cm-chip cm-chip-${item.status}`}>{COMMISSION_STATUS_LABEL[item.status]}</span>;
  if (!owner) return chip;
  const locked = owner.ambiguous.has(item.sale_id);
  return (
    <label className={`cm-chip-select cm-chip-${item.status}`} title={locked ? 'This sale shares its id with other sales: apply the database fix to change it on its own.' : undefined}>
      <span className="sr-only">Status of {item.customer}</span>
      <select value={item.status} disabled={locked} onChange={(e) => void owner.onStatus(item, e.target.value as CommissionStatus)}>
        {COMMISSION_STATUSES.map((s) => (
          <option key={s} value={s}>
            {COMMISSION_STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </label>
  );
}

function SalesTable({ items, owner }: { items: CommissionItem[]; owner?: OwnerTools }) {
  if (!items.length) return <p className="cm-empty">No sales this month.</p>;
  return (
    <table className="cm-table">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Customer</th>
          <th scope="col">Product</th>
          <th scope="col" className="num">
            Commission
          </th>
          <th scope="col">Phone</th>
          <th scope="col">Status</th>
          <th scope="col">
            <span className="sr-only">HubSpot</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sortItems(items).map((i, n) => {
          const hs = hubspotUrl(i.hubspot_record_id);
          return (
            <tr key={`${i.sale_id}-${n}`} className={i.status === 'cancelled' ? 'is-cancelled' : ''}>
              <td data-label="Date" className="nowrap">
                {fmtDay(i.date)}
              </td>
              <td data-label="Customer" className="cm-customer">
                {i.customer}
              </td>
              <td data-label="Product">
                {i.product}
                {i.qty > 1 && <span className="cm-qty"> ×{i.qty}</span>}
              </td>
              <td data-label="Commission" className="num cm-amount">
                {i.status === 'cancelled' ? <s>{fmtEur(i.commission_eur, true)}</s> : fmtEur(i.commission_eur, true)}
              </td>
              <td data-label="Phone" className="nowrap">
                {i.phone ? <a href={telHref(i.phone)}>{fmtPhone(i.phone)}</a> : <span className="cm-faint">—</span>}
              </td>
              <td data-label="Status">
                <StatusCell item={i} owner={owner} />
              </td>
              <td data-label="HubSpot" className={hs ? '' : 'cm-no-hs'}>
                {hs && (
                  <a className="cm-hs" href={hs} target="_blank" rel="noreferrer">
                    HubSpot<span className="sr-only"> record of {i.customer}</span>
                  </a>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Report({ report, owner, onLock }: { report: CommissionReport; owner?: OwnerTools; onLock?: () => void }) {
  const [params, setParams] = useSearchParams();
  const months = report.months; // newest first
  const view = params.get('view') === 'all' ? 'all' : 'month';
  const wanted = params.get('month');
  const idx = Math.max(0, months.findIndex((m) => monthKeyOf(m) === wanted));
  const cur = months[idx] as CommissionMonth | undefined;

  const goMonth = useCallback((key: string) => setParams({ month: key }, { replace: true }), [setParams]);
  const goAll = () => setParams({ view: 'all' }, { replace: true });
  const backToMonth = () => cur && goMonth(monthKeyOf(cur));
  const older = idx < months.length - 1 ? months[idx + 1] : null;
  const newer = idx > 0 ? months[idx - 1] : null;

  // ←/→ flick through months (not while typing or choosing in a field).
  useEffect(() => {
    if (view !== 'month') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('input, select, textarea, [role="dialog"]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' && older) goMonth(monthKeyOf(older));
      else if (e.key === 'ArrowRight' && newer) goMonth(monthKeyOf(newer));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [view, older, newer, goMonth]);

  // Print / Save as PDF gets a meaningful file name.
  useEffect(() => {
    const name = report.title.replace(/\s*·\s*/, ' ');
    const suffix = view === 'all' ? 'all sales' : cur ? fmtMonth(monthKeyOf(cur)) : '';
    let previous = document.title;
    const before = () => {
      previous = document.title;
      document.title = `${name} — ${suffix}`;
    };
    const after = () => {
      document.title = previous;
    };
    addEventListener('beforeprint', before);
    addEventListener('afterprint', after);
    return () => {
      removeEventListener('beforeprint', before);
      removeEventListener('afterprint', after);
    };
  }, [report.title, view, cur]);

  const grand = useMemo(
    () =>
      months.reduce(
        (t, m) => ({
          total: t.total + m.total_eur,
          confirmed: t.confirmed + m.confirmed_eur,
          open: t.open + m.open_eur,
          cancelled: t.cancelled + m.cancelled_eur,
          sales: t.sales + m.sales,
        }),
        { total: 0, confirmed: 0, open: 0, cancelled: 0, sales: 0 },
      ),
    [months],
  );

  return (
    <div className="cm-report">
      <header className="cm-head">
        <div>
          <p className="cm-eyebrow">Commission statement</p>
          <h1 className="cm-title serif">{report.title}</h1>
        </div>
        <div className="cm-head-actions no-print">
          <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => window.print()}>
            Download PDF
          </button>
          {onLock && (
            <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={onLock}>
              Lock
            </button>
          )}
        </div>
      </header>

      {!months.length ? (
        <p className="cm-empty">No sales yet.</p>
      ) : view === 'month' && cur ? (
        <>
          <nav className="cm-switch no-print" aria-label="Month">
            <button type="button" className="cm-arrow" onClick={() => older && goMonth(monthKeyOf(older))} disabled={!older} aria-label={older ? `Previous month: ${fmtMonth(monthKeyOf(older))}` : 'No earlier month'}>
              ‹
            </button>
            <h2 className="cm-month serif" aria-live="polite">
              {fmtMonth(monthKeyOf(cur))}
            </h2>
            <button type="button" className="cm-arrow" onClick={() => newer && goMonth(monthKeyOf(newer))} disabled={!newer} aria-label={newer ? `Next month: ${fmtMonth(monthKeyOf(newer))}` : 'No later month'}>
              ›
            </button>
            <label className="cm-pick">
              <span className="sr-only">Choose a month</span>
              <select value={monthKeyOf(cur)} onChange={(e) => goMonth(e.target.value)}>
                {months.map((m) => (
                  <option key={m.month} value={monthKeyOf(m)}>
                    {fmtMonth(monthKeyOf(m))}
                  </option>
                ))}
              </select>
            </label>
            <span className="cm-switch-end">
              <TourLink />
              <button type="button" className="pbtn pbtn-primary cm-all-btn" onClick={goAll}>
                See all sales
              </button>
            </span>
          </nav>
          <h2 className="cm-month serif print-only">{fmtMonth(monthKeyOf(cur))}</h2>
          <Tiles total={cur.total_eur} confirmed={cur.confirmed_eur} open={cur.open_eur} cancelled={cur.cancelled_eur} sales={cur.sales} />
          <SalesTable items={cur.items} owner={owner} />
        </>
      ) : (
        <>
          <div className="cm-switch no-print">
            <button type="button" className="pbtn pbtn-ghost" onClick={backToMonth}>
              ‹ Back to {cur ? fmtMonth(monthKeyOf(cur)) : 'the month view'}
            </button>
            <span className="cm-switch-end">
              <TourLink />
            </span>
          </div>
          <h2 className="cm-month cm-all-title serif">All sales</h2>
          <Tiles {...grand} />
          {months.map((m) => (
            <section key={m.month} className="cm-month-block">
              <div className="cm-month-head">
                <h3 className="serif">{fmtMonth(monthKeyOf(m))}</h3>
                <p className="num">
                  {fmtEur(m.total_eur, true)} · confirmed {fmtEur(m.confirmed_eur, true)}
                  {m.open_eur > 0 && <> · open {fmtEur(m.open_eur, true)}</>}
                  {m.cancelled_eur > 0 && <> · cancelled {fmtEur(m.cancelled_eur, true)}</>} · {fmtInt(m.sales)} {m.sales === 1 ? 'sale' : 'sales'}
                </p>
              </div>
              <SalesTable items={m.items} owner={owner} />
            </section>
          ))}
        </>
      )}
      <p className="cm-foot">
        Confirmed and open sales count towards the total; cancelled sales are shown struck through and are not counted.
      </p>
    </div>
  );
}

// ---- Public page (signed out) -------------------------------------------------------------

export function CommissionsPublic() {
  useNoIndex();
  const [password, setPassword] = useState<string | null>(() => ss.get());
  const [report, setReport] = useState<CommissionReport | null>(null);
  const [title, setTitle] = useState('Commissions');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (pw: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetchCommissionReport(pw);
      if ('error' in r) {
        setError(ERROR_TEXT[r.error]);
        ss.clear();
        setPassword(null);
        setReport(null);
      } else {
        ss.set(pw);
        setPassword(pw);
        setReport(r.report);
        setTitle(r.report.title);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }, []);

  // Reopen with the password kept for this tab.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    if (password) void open(password);
  }, [password, open]);

  const lock = () => {
    ss.clear();
    setPassword(null);
    setReport(null);
  };

  if (report) {
    return (
      <div className="cm-page">
        <main id="main" className="cm-wrap" tabIndex={-1}>
          <Report report={report} onLock={lock} />
        </main>
      </div>
    );
  }
  return (
    <div className="cm-page cm-gate-page">
      <main id="main" className="cm-gate">
        {busy && password ? (
          <Loading lines={3} label="Opening the report" />
        ) : (
          <>
            <PasswordForm title={title} busy={busy} error={error} onSubmit={open} />
            <div className="cm-gate-tour">
              <p>See how the platform behind these numbers works.</p>
              <TourLink />
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function PasswordForm({ title, busy, error, onSubmit }: { title: string; busy: boolean; error: string | null; onSubmit: (pw: string) => void }) {
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (error) input.current?.select();
  }, [error]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value) onSubmit(value);
  };
  return (
    <form className="cm-card" onSubmit={submit} noValidate>
      <p className="cm-eyebrow">Private report</p>
      <h1 className="cm-title serif">{title}</h1>
      <div className="gold-rule" />
      <label htmlFor="cm-pw" className="cm-label">
        Password
      </label>
      <div className="cm-pw-row">
        <input
          id="cm-pw"
          ref={input}
          type={show ? 'text' : 'password'}
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'cm-pw-err' : undefined}
        />
        <button type="button" className="cm-show" onClick={() => setShow((s) => !s)} aria-pressed={show}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      <p id="cm-pw-err" className="cm-error" role="alert">
        {error ?? ''}
      </p>
      <button type="submit" className="pbtn pbtn-primary cm-open" disabled={busy || !value}>
        {busy ? 'Opening…' : 'Open'}
      </button>
    </form>
  );
}

// ---- Owner page (signed in) -------------------------------------------------------------------

export function CommissionsOwnerPage() {
  useNoIndex();
  const refreshAll = useRefreshAll();
  const [report, setReport] = useState<CommissionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ item: CommissionItem; status: CommissionStatus } | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetchCommissionReport();
      if ('error' in r) setError(ERROR_TEXT[r.error]);
      else setReport(r.report);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // A sale id that appears on different customers or days belongs to several sales.
  const ambiguous = useMemo(() => {
    const seen = new Map<string, string>();
    const out = new Set<string>();
    for (const m of report?.months ?? [])
      for (const i of m.items) {
        const sig = `${i.customer}|${i.date ?? ''}`;
        const prev = seen.get(i.sale_id);
        if (prev != null && prev !== sig) out.add(i.sale_id);
        seen.set(i.sale_id, sig);
      }
    return out;
  }, [report]);

  const apply = async (item: CommissionItem, status: CommissionStatus) => {
    await setSaleConfirmation(item.sale_id, status);
    await load();
    refreshAll(); // Earned and Sales this month leave out cancelled sales
  };

  const owner: OwnerTools = {
    ambiguous,
    onStatus: async (item, status) => {
      if (status === item.status) return;
      setStatusErr(null);
      if (status === 'cancelled') return setPending({ item, status });
      try {
        await apply(item, status);
      } catch (e) {
        setStatusErr(errorMessage(e));
      }
    },
  };

  return (
    <div className="cm-page cm-owner">
      <div className="cm-wrap">
        {error && (
          <div className="error-box" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-small" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {statusErr && (
          <div className="error-box" role="alert">
            <span>{statusErr}</span>
          </div>
        )}
        {!report && !error ? <Loading lines={8} label="Loading commissions" /> : report && <Report report={report} owner={owner} />}
        {report && <SharePanel title={report.title} />}
      </div>
      {pending && (
        <ConfirmDialog
          title={`Cancel the sale to ${pending.item.customer}?`}
          confirmLabel="Mark as cancelled"
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            await apply(pending.item, pending.status);
            setPending(null);
          }}
        >
          <p>Cancelled sales no longer count as earned.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function SharePanel({ title }: { title: string }) {
  const link = `${location.origin}${location.pathname}#/commissions`;
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<CommissionShareState | null | undefined>(undefined);
  const [known, setKnown] = useState<boolean | null>(null);
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'pw' | 'share' | null>(null);
  const [shareErr, setShareErr] = useState<string | null>(null);

  useEffect(() => {
    fetchCommissionShare().then((s) => {
      setState(s);
      setKnown(s ? s.enabled : null);
    });
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (pw1.length < 10) return setPwMsg({ ok: false, text: 'Use at least 10 characters.' });
    if (pw1 !== pw2) return setPwMsg({ ok: false, text: "The two passwords don't match." });
    setBusy('pw');
    try {
      await setCommissionPassword(pw1, state?.title || title);
      setPw1('');
      setPw2('');
      setPwMsg({ ok: true, text: 'Password changed. The old one no longer works.' });
    } catch (err) {
      setPwMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (enabled: boolean) => {
    setShareErr(null);
    setBusy('share');
    try {
      await setCommissionSharing(enabled);
      setKnown(enabled);
    } catch (err) {
      setShareErr(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="cm-share no-print" aria-labelledby="cm-share-title">
      <h2 id="cm-share-title" className="serif">
        Share with your manager
      </h2>
      <p className="cm-share-note">Send the password separately from the link.</p>
      <div className="cm-share-grid">
        <div className="cm-share-block">
          <span className="cm-label">Share link</span>
          <div className="cm-link-row">
            <input readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />
            <button type="button" className="pbtn pbtn-primary pbtn-small" onClick={copy}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <span className="cm-label">Sharing</span>
          <div className="cm-switch-row">
            <button
              type="button"
              role="switch"
              aria-checked={known === true}
              className={`cm-toggle ${known ? 'is-on' : ''}`}
              disabled={busy === 'share'}
              onClick={() => void toggle(!(known ?? false))}
            >
              <span aria-hidden="true" />
              <span className="sr-only">Shared link</span>
            </button>
            <span>
              {known === null ? 'Current state unknown' : known ? 'On: the link opens with the password' : 'Off: the link opens nothing, even with the password'}
            </span>
          </div>
          {shareErr && <p className="cm-error">{shareErr}</p>}
        </div>
        <form className="cm-share-block" onSubmit={changePw} noValidate>
          <span className="cm-label">Change password</span>
          <label className="sr-only" htmlFor="cm-new1">
            New password
          </label>
          <input id="cm-new1" type="password" autoComplete="new-password" placeholder="New password (at least 10 characters)" value={pw1} onChange={(e) => setPw1(e.target.value)} />
          <label className="sr-only" htmlFor="cm-new2">
            Repeat new password
          </label>
          <input id="cm-new2" type="password" autoComplete="new-password" placeholder="Repeat new password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          <button type="submit" className="pbtn pbtn-ghost pbtn-small" disabled={busy === 'pw' || !pw1 || !pw2}>
            {busy === 'pw' ? 'Saving…' : 'Change password'}
          </button>
          {pwMsg && (
            <p className={pwMsg.ok ? 'cm-ok-text' : 'cm-error'} role="status">
              {pwMsg.text}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
