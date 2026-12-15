import { useState } from 'react';
import { Link } from 'react-router-dom';
import { hubspotUrl } from '../data/api';
import { OPP_STAGE_LABEL, outcomeLabel } from '../data/types';
import { useAttention } from '../lib/attention';
import { fmtEur } from '../lib/format';
import { daysAgoText, useGaps } from '../lib/gaps';
import { ImportantMark } from '../lib/important';
import { ScheduleButton } from '../lib/schedule';
import { PhoneLink } from './Contact';
import { LeadDrawerByKey } from './LeadDrawerByKey';
import { PriorityPill } from './Priority';

const SHOW = 8;
export const GAPS_FILTER_URL = '/pipeline?filter=needs-follow-up';

/** Home card: spoken-to leads with no follow-up left. Hidden when empty. */
export function FollowUpCard() {
  const { list } = useGaps();
  const { map: flagged, add } = useAttention();
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  if (!list.length) return null;
  return (
    <section className="card gap-card" aria-labelledby="gap-card-title">
      <header className="card-head">
        <h2 id="gap-card-title">
          <span className="gap-mark" aria-hidden="true">
            ↻
          </span>
          Needs follow-up <span className="gap-count">{list.length}</span>
        </h2>
        {list.length > SHOW && (
          <Link className="gap-all" to={GAPS_FILTER_URL}>
            See all ({list.length})
          </Link>
        )}
      </header>
      <ul className="gap-list">
        {list.slice(0, SHOW).map((g) => {
          const hs = hubspotUrl(g.hubspot_record_id);
          const isFlagged = flagged.has(g.lead_key);
          return (
            <li key={g.lead_key} className="gap-row">
              <div className="gap-main">
                <div className="gap-line">
                  <button type="button" className="link-button gap-name" onClick={() => setLead({ key: g.lead_key, name: g.name })}>
                    {g.name}
                  </button>
                  <ImportantMark leadKey={g.lead_key} />
                  {hs && (
                    <a className="gap-hs" href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${g.name} in HubSpot (new tab)`}>
                      HubSpot
                    </a>
                  )}
                  {g.priority && <PriorityPill priority={g.priority} />}
                  {g.deal_open && (
                    <span className="gap-deal" title={g.opportunity_stage ? `Deal: ${OPP_STAGE_LABEL[g.opportunity_stage as keyof typeof OPP_STAGE_LABEL] ?? g.opportunity_stage}` : 'Open deal'}>
                      Deal{g.opportunity_commission_eur ? ` · ${fmtEur(g.opportunity_commission_eur)}` : ''}
                    </span>
                  )}
                </div>
                <div className="gap-meta">
                  <span className="gap-reason">{g.gap_reason}</span>
                  <span className="muted">spoken {daysAgoText(g.last_conversation_at)}</span>
                  {g.last_outcome && (
                    <span className="muted">
                      {outcomeLabel(g.last_outcome, g.last_outcome_text)}
                      {g.last_activity_at ? ` · ${daysAgoText(g.last_activity_at)}` : ''}
                    </span>
                  )}
                  {g.phone && <PhoneLink phone={g.phone} name={g.name} />}
                </div>
              </div>
              <div className="gap-actions">
                <ScheduleButton variant="small" lead={{ lead_name: g.name, lead_key: g.lead_key, hubspot_record_id: g.hubspot_record_id }} />
                <button
                  type="button"
                  className="btn btn-small btn-ghost gap-flag"
                  disabled={isFlagged}
                  onClick={() => void add({ lead_name: g.name, lead_key: g.lead_key, hubspot_record_id: g.hubspot_record_id })}
                  aria-label={isFlagged ? `${g.name} is on Needs attention` : `Flag ${g.name}: add to Needs attention`}
                >
                  {isFlagged ? '⚑ Flagged' : '⚑ Flag'}
                </button>
                {hs && (
                  <a className="btn btn-small gap-open" href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${g.name} in HubSpot (new tab)`}>
                    Open in HubSpot
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {list.length > SHOW && (
        <p className="gap-foot">
          <Link to={GAPS_FILTER_URL}>See all ({list.length}) in the pipeline →</Link>
        </p>
      )}
      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} />}
    </section>
  );
}

/** Briefing line: "↻ 18 leads need a follow-up", linking to the filtered pipeline. Hidden at 0. */
export function GapsLine({ onNavigate }: { onNavigate?: () => void }) {
  const { list } = useGaps();
  if (!list.length) return null;
  const n = list.length;
  return (
    <p className="gap-line-brief">
      <Link to={GAPS_FILTER_URL} onClick={onNavigate}>
        <span aria-hidden="true">↻ </span>
        {n} {n === 1 ? 'lead needs' : 'leads need'} a follow-up <span aria-hidden="true">→</span>
      </Link>
    </p>
  );
}
