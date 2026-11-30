import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  createDeal,
  deleteDeal,
  errorMessage,
  fetchLeadDeals,
  fetchLeadEvents,
  fetchProducts,
  TimelineEvent,
} from '../data/api';
import type { PipelineRow } from '../data/types';
import { outcomeLabel } from '../data/types';
import { fmtDateTime, fmtDuration, fmtEur, parseNumber, toInputNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorBox, LeadLinks, Loading, ScorePill, StageBadge } from './ui';

const isMail = (e: TimelineEvent) =>
  e.tile?.toLowerCase() === 'mail sent' || /^mail sent/i.test(e.note ?? '');

function TimelineItem({ e }: { e: TimelineEvent }) {
  let title: string;
  let tone = '';
  if (e.kind === 'call_start') {
    title = 'Call started';
    tone = 'dim';
  } else if (e.kind === 'call_end') {
    title = e.duration_s != null ? `Call ended · ${fmtDuration(e.duration_s)}` : 'Call ended';
  } else {
    title = outcomeLabel(e.outcome, e.outcome_text);
    if (e.outcome === 'successful_sale') tone = 'good';
    if (e.outcome === 'not_interested') tone = 'bad';
  }
  return (
    <li className={`tl-item ${tone ? `tl-${tone}` : ''} tl-${e.kind}`}>
      <div className="tl-head">
        <strong>{title}</strong>
        {isMail(e) && <span className="pill pill-mid">Mail sent</span>}
        <time className="muted num" dateTime={e.occurred_at}>
          {fmtDateTime(e.occurred_at)}
        </time>
      </div>
      {e.reason_text && <div className="tl-line">Reason: {e.reason_text}</div>}
      {e.note && <div className="tl-line tl-note">{e.note}</div>}
      {e.follow_up_at && <div className="tl-line due-text">Follow-up {fmtDateTime(e.follow_up_at)}</div>}
    </li>
  );
}

function WonForm({ lead, onDone, onCancel }: { lead: PipelineRow; onDone: () => void; onCancel: () => void }) {
  const products = useAsync(() => fetchProducts(true), []);
  const [productId, setProductId] = useState('');
  const [commission, setCommission] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = (id: string) => {
    setProductId(id);
    const p = products.data?.find((x) => x.id === id);
    if (p) setCommission(toInputNumber(Number(p.commission_eur)));
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const amount = parseNumber(commission);
    if (!productId) return setErr('Pick a product.');
    if (amount == null || amount < 0) return setErr('Enter the commission as a number, e.g. 125 or 125,50.');
    setBusy(true);
    setErr(null);
    try {
      await createDeal({
        lead_name: lead.name,
        lead_key: lead.lead_key,
        hubspot_record_id: lead.hubspot_record_id,
        brand: lead.brand,
        product_id: productId,
        commission_eur: amount,
        note: note.trim() || null,
      });
      onDone();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  if (products.loading) return <Loading lines={2} />;
  if (products.error) return <ErrorBox message={products.error} onRetry={products.reload} />;
  if (!products.data?.length) return <Empty>No active products yet: add one under Settings first.</Empty>;

  return (
    <form className="won-form" onSubmit={submit}>
      <label className="field">
        <span>Product</span>
        <select value={productId} onChange={(e) => pick(e.target.value)} required autoFocus>
          <option value="" disabled>
            Choose a product
          </option>
          {products.data.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({fmtEur(Number(p.commission_eur))})
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Commission (€)</span>
        <input inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} />
      </label>
      <label className="field">
        <span>Note (optional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {err && <ErrorBox message={err} />}
      <div className="row-gap">
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save deal'}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function LeadDrawer({
  lead,
  onClose,
  onChanged,
}: {
  lead: PipelineRow;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const events = useAsync(() => fetchLeadEvents(lead.lead_key), [lead.lead_key]);
  const deals = useAsync(() => fetchLeadDeals(lead.lead_key), [lead.lead_key]);
  const [winning, setWinning] = useState(false);
  const [dealErr, setDealErr] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // Focus in on open, back to the row on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => setWinning(false), [lead.lead_key]);

  // Escape closes from anywhere, even when focus fell back to <body> after a form closed.
  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const focusable = panel.current.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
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

  const removeDeal = async (id: string) => {
    if (!window.confirm('Delete this deal?')) return;
    setDealErr(null);
    try {
      await deleteDeal(id);
      deals.reload();
      onChanged?.();
    } catch (e) {
      setDealErr(errorMessage(e));
    }
  };

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        ref={panel}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="drawer-head">
          <div>
            <h2 id="drawer-title">{lead.name}</h2>
            <div className="drawer-meta">
              {lead.brand && <span>{lead.brand}</span>}
              <StageBadge stage={lead.stage} />
              <ScorePill score={lead.score10} />
              {lead.label && <span className="pill pill-muted">{lead.label}</span>}
            </div>
          </div>
          <button ref={closeBtn} type="button" className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close lead details">
            Close
          </button>
        </div>

        <dl className="drawer-facts">
          {lead.angle && (
            <>
              <dt>Angle</dt>
              <dd>{lead.angle}</dd>
            </>
          )}
          {lead.phone && (
            <>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${lead.phone.replace(/\s/g, '')}`}>{lead.phone}</a>
              </dd>
            </>
          )}
          {lead.locality && (
            <>
              <dt>Locality</dt>
              <dd>{lead.locality}</dd>
            </>
          )}
          {lead.batch && (
            <>
              <dt>Batch</dt>
              <dd>{lead.batch}</dd>
            </>
          )}
          <dt>Links</dt>
          <dd>
            <LeadLinks hubspotId={lead.hubspot_record_id} website={lead.website} name={lead.name} />
            {!lead.hubspot_record_id && !lead.website && <span className="muted">None</span>}
          </dd>
        </dl>

        <section className="drawer-section">
          <div className="section-head">
            <h3>Deals</h3>
            {!winning && (
              <button type="button" className="btn btn-primary btn-small" onClick={() => setWinning(true)}>
                Mark as won
              </button>
            )}
          </div>
          {winning && (
            <WonForm
              lead={lead}
              onCancel={() => setWinning(false)}
              onDone={() => {
                setWinning(false);
                panel.current?.focus();
                deals.reload();
                onChanged?.();
              }}
            />
          )}
          {dealErr && <ErrorBox message={dealErr} />}
          {deals.loading && !deals.data ? (
            <Loading lines={1} />
          ) : deals.error ? (
            <ErrorBox message={deals.error} onRetry={deals.reload} />
          ) : deals.data?.length ? (
            <ul className="deal-list">
              {deals.data.map((d) => (
                <li key={d.id}>
                  <strong className="num">{fmtEur(Number(d.commission_eur), true)}</strong>
                  <span className="muted">{fmtDateTime(d.won_at)}</span>
                  {d.note && <span>{d.note}</span>}
                  <button
                    type="button"
                    className="btn btn-link btn-danger"
                    onClick={() => void removeDeal(d.id)}
                    aria-label={`Delete deal of ${fmtDateTime(d.won_at)}`}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !winning && <Empty>No deals for this lead yet.</Empty>
          )}
        </section>

        <section className="drawer-section">
          <h3>Timeline</h3>
          {events.loading && !events.data ? (
            <Loading lines={5} />
          ) : events.error ? (
            <ErrorBox message={events.error} onRetry={events.reload} />
          ) : events.data?.length ? (
            <ol className="timeline">
              {events.data.map((e) => (
                <TimelineItem key={e.id} e={e} />
              ))}
            </ol>
          ) : (
            <Empty>No activity logged for this lead yet: the browser scripts send calls as you make them.</Empty>
          )}
        </section>
      </div>
    </div>
  );
}
