import { useState } from 'react';
import { ReadBlock } from './ReadBlock';
import { PriorityBlock } from './PriorityBlock';
import { deleteDeal, errorMessage, fetchLeadDeals, fetchOpportunity } from '../data/api';
import type { PipelineRow } from '../data/types';
import { OPP_STAGE_LABEL } from '../data/types';
import { fmtDate, fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { DealDrawer, lineLabel, lineTotals } from './DealDrawer';
import { Drawer } from './Drawer';
import { Timeline } from './Timeline';
import { BrandChip, Empty, ErrorBox, LeadLinks, Loading, ScorePill, StageBadge } from './ui';

function DealBlock({ leadName, onOpen }: { leadName: string; onOpen: () => void }) {
  const opp = useAsync(() => fetchOpportunity(leadName), [leadName], { live: true });
  if (opp.loading && !opp.data) return <Loading lines={2} />;
  if (opp.error) return <ErrorBox message={opp.error} onRetry={opp.reload} />;
  const o = opp.data;
  if (!o) {
    return (
      <div className="deal-block deal-block-empty">
        <p className="muted">No opportunity for this lead yet.</p>
        <button type="button" className="btn btn-primary btn-small" onClick={onOpen}>
          Start opportunity
        </button>
      </div>
    );
  }
  const t = lineTotals(o.lines, o.probability);
  return (
    <div className="deal-block">
      <div className="section-head">
        <div className="row-gap">
          <span className={`opp-pill opp-${o.stage}`}>{OPP_STAGE_LABEL[o.stage]}</span>
          <span className="muted num">{o.probability} %</span>
        </div>
        <button type="button" className="btn btn-primary btn-small" onClick={onOpen}>
          Open deal
        </button>
      </div>
      {o.lines.length ? (
        <ul className="plain-list">
          {o.lines.map((l, i) => (
            <li key={i}>
              {lineLabel(l)}
              {l.qty > 1 ? ` ×${l.qty}` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No products on this deal yet.</p>
      )}
      <dl className="totals">
        <div>
          <dt>Value</dt>
          <dd className="num">{fmtEur(t.value, true)}</dd>
        </div>
        <div>
          <dt>Commission</dt>
          <dd className="num money">{fmtEur(t.commission, true)}</dd>
        </div>
        <div>
          <dt>Weighted</dt>
          <dd className="num">{fmtEur(t.weighted, true)}</dd>
        </div>
      </dl>
      <p className="small">
        Expected close <strong>{fmtDate(o.expected_close)}</strong>
        {o.next_step && (
          <>
            {' · '}Next: {o.next_step}
            {o.next_step_at ? ` (${fmtDateTime(o.next_step_at)})` : ''}
          </>
        )}
      </p>
    </div>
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
  const deals = useAsync(() => fetchLeadDeals(lead.lead_key), [lead.lead_key], { live: true });
  const [dealOpen, setDealOpen] = useState(false);
  const [dealErr, setDealErr] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  if (dealOpen) {
    return (
      <DealDrawer
        leadName={lead.name}
        brand={lead.brand}
        hubspotId={lead.hubspot_record_id}
        onClose={onClose}
        onBack={() => setDealOpen(false)}
        onChanged={() => {
          setVersion((v) => v + 1);
          deals.reload();
          onChanged?.();
        }}
      />
    );
  }

  const removeDeal = async (id: string) => {
    if (!window.confirm('Delete this deal line?')) return;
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
    <Drawer labelledBy="drawer-title" onClose={onClose}>
      {(closeRef) => (
        <>
          <div className="drawer-head">
            <div>
              <h2 id="drawer-title">{lead.name}</h2>
              <div className="drawer-meta">
                <BrandChip brand={lead.brand} />
                <StageBadge stage={lead.stage} />
                <ScorePill score={lead.effective_score10 ?? lead.score10} mine={lead.my_score10 != null} batchScore={lead.score10} />
                {lead.label && <span className="pill pill-muted">{lead.label}</span>}
              </div>
              <div className="drawer-contact">
                <LeadLinks hubspotId={lead.hubspot_record_id} website={lead.website} name={lead.name} phone={lead.phone} />
              </div>
            </div>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close lead details">
              Close
            </button>
          </div>

          <section className="drawer-section drawer-section-first">
            <h3>Priority</h3>
            <PriorityBlock leadName={lead.name} leadKey={lead.lead_key} onChanged={onChanged} />
          </section>

          <section className="drawer-section">
            <h3>Deal</h3>
            <DealBlock key={version} leadName={lead.name} onOpen={() => setDealOpen(true)} />
          </section>

          <section className="drawer-section">
            <h3>Your read</h3>
            <ReadBlock lead={lead} onChanged={onChanged} />
          </section>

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
            <h3>Sold</h3>
            {dealErr && <ErrorBox message={dealErr} />}
            {deals.loading && !deals.data ? (
              <Loading lines={1} />
            ) : deals.error ? (
              <ErrorBox message={deals.error} onRetry={deals.reload} />
            ) : deals.data?.length ? (
              <ul className="deal-list">
                {deals.data.map((d) => (
                  <li key={d.id}>
                    <span>
                      {[d.product_group, d.tier_name].filter(Boolean).join(' ') || 'Deal'}
                      {d.qty && d.qty > 1 ? ` ×${fmtInt(d.qty)}` : ''}
                    </span>
                    <strong className="num money">{fmtEur(Number(d.commission_eur), true)}</strong>
                    <span className="muted">{fmtDate(d.won_at)}</span>
                    <button
                      type="button"
                      className="btn btn-link btn-danger"
                      onClick={() => void removeDeal(d.id)}
                      aria-label={`Delete deal line of ${fmtDate(d.won_at)}`}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Nothing sold to this lead yet. Use Mark as sold in the deal to record a sale.</Empty>
            )}
          </section>

          <section className="drawer-section">
            <h3>Timeline</h3>
            <Timeline leadKey={lead.lead_key} reloadKey={version} />
          </section>
        </>
      )}
    </Drawer>
  );
}
