import { MailBanner } from './Mails';
import { ScheduleButton } from '../lib/schedule';
import { GapMark } from '../lib/gaps';
import { AttentionFlag, AttentionToggle } from '../lib/attention';
import { ImportantBox, ImportantMark, useImportant } from '../lib/important';
import { useState } from 'react';
import { ReadBlock } from './ReadBlock';
import { PriorityBlock } from './PriorityBlock';
import { contactTitle, fmtMailDay, useMailsOf } from '../lib/leadMails';
import { fetchLeadSales, fetchOpportunity } from '../data/api';
import { SalesList } from './Sales';
import { RemoveOpportunityDialog } from './OpportunityActions';
import type { PipelineRow } from '../data/types';
import { OPP_STAGE_LABEL } from '../data/types';
import { fmtDate, fmtDateTime, fmtEur, fmtInt } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { DealDrawer, lineLabel, lineTotals } from './DealDrawer';
import { Drawer } from './Drawer';
import { Timeline } from './Timeline';
import { BrandChip, ErrorBox, LeadLinks, Loading, ScorePill, StageBadge } from './ui';

function DealBlock({ leadName, onOpen }: { leadName: string; onOpen: () => void }) {
  const opp = useAsync(() => fetchOpportunity(leadName), [leadName], { live: true });
  const [removing, setRemoving] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (opp.loading && !opp.data) return <Loading lines={2} />;
  if (opp.error) return <ErrorBox message={opp.error} onRetry={opp.reload} />;
  const o = hidden ? null : opp.data;
  // Kept outside the branches so it stays open while the block hides optimistically.
  const dialog = removing ? (
    <RemoveOpportunityDialog
      leadName={leadName}
      onCancel={() => setRemoving(false)}
      onRemoved={() => setHidden(true)}
      onFailed={() => setHidden(false)}
      onRestored={() => {
        setHidden(false);
        opp.reload();
      }}
    />
  ) : null;
  if (!o) {
    return (
      <div className="deal-block deal-block-empty">
        <p className="muted">No opportunity for this lead yet.</p>
        <button type="button" className="btn btn-primary btn-small" onClick={onOpen}>
          Start opportunity
        </button>
        {dialog}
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
        <span className="row-gap">
          <button type="button" className="btn btn-primary btn-small" onClick={onOpen}>
            Edit
          </button>
          <button type="button" className="btn btn-ghost btn-small btn-danger" onClick={() => setRemoving(true)} aria-label={`Remove the opportunity for ${leadName}`}>
            Remove
          </button>
        </span>
      </div>
      {dialog}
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

/** "4 calls · 2 emails · last email 9 Dec". */
function ContactSummary({ leadKey, attempts }: { leadKey: string; attempts: number | null | undefined }) {
  const m = useMailsOf(leadKey);
  const a = Number(attempts ?? 0);
  const n = m?.mails_sent ?? 0;
  const parts = [`${fmtInt(a)} ${a === 1 ? 'call' : 'calls'}`, `${fmtInt(n)} ${n === 1 ? 'email' : 'emails'}`];
  if (n && m?.last_mail_at) parts.push(`last email ${fmtMailDay(m.last_mail_at)}`);
  return (
    <p className="drawer-contacts num" title={contactTitle(attempts, m)}>
      <span aria-hidden="true">📞 </span>
      {parts[0]} · <span aria-hidden="true">✉ </span>
      {parts.slice(1).join(' · ')}
    </p>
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
  const sales = useAsync(() => fetchLeadSales(lead.lead_key), [lead.lead_key], { live: true });
  const { map: importantMap, clear: clearImportant } = useImportant();
  const importantNote = importantMap.get(lead.lead_key);
  const [dealOpen, setDealOpen] = useState(false);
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
          sales.reload();
          onChanged?.();
        }}
      />
    );
  }

  return (
    <Drawer labelledBy="drawer-title" onClose={onClose}>
      {(closeRef) => (
        <>
          <div className="drawer-head">
            <div>
              <h2 id="drawer-title">
                <GapMark leadKey={lead.lead_key} />
                <AttentionFlag leadKey={lead.lead_key} />
                {lead.name}
                <ImportantMark leadKey={lead.lead_key} />
              </h2>
              <div className="drawer-meta">
                <BrandChip brand={lead.brand} />
                <StageBadge stage={lead.stage} />
                <ScorePill score={lead.effective_score10 ?? lead.score10} mine={lead.my_score10 != null} batchScore={lead.score10} />
                {lead.label && <span className="pill pill-muted">{lead.label}</span>}
              </div>
              <ContactSummary leadKey={lead.lead_key} attempts={lead.attempts} />
              <div className="drawer-attention">
                <AttentionToggle lead={{ lead_name: lead.name, lead_key: lead.lead_key, hubspot_record_id: lead.hubspot_record_id }} />
                <ScheduleButton
                  lead={{ lead_name: lead.name, lead_key: lead.lead_key, hubspot_record_id: lead.hubspot_record_id, last_note: lead.last_note ?? lead.last_outcome_text ?? null, planned_at: lead.next_follow_up_at }}
                />
              </div>
              <div className="drawer-contact">
                <LeadLinks hubspotId={lead.hubspot_record_id} website={lead.website} name={lead.name} phone={lead.phone} />
              </div>
            </div>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close lead details">
              Close
            </button>
          </div>

          <MailBanner leadKey={lead.lead_key} />
          {importantNote && <ImportantBox note={importantNote} onHandled={() => void clearImportant(importantNote)} />}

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
            {sales.loading && !sales.data ? (
              <Loading lines={1} />
            ) : sales.error ? (
              <ErrorBox message={sales.error} onRetry={sales.reload} />
            ) : (
              <SalesList sales={sales.data ?? []} showLead={false} empty="Nothing sold to this lead yet. Use Mark as sold in the deal to record a sale." />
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
