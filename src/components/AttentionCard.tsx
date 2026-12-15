import { GapMark } from '../lib/gaps';
import { outcomeLabel } from '../data/types';
import { useState } from 'react';
import { hubspotUrl } from '../data/api';
import { RemindMenu, ReminderText, useAttention } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { ScheduleButton } from '../lib/schedule';
import { PhoneLink } from './Contact';
import { LeadDrawerByKey } from './LeadDrawerByKey';
import { PriorityPill } from './Priority';
import { ScorePill } from './ui';

/** "vandaag", "gisteren", "3 dagen geleden". */
export function dagenGeleden(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return 'vandaag';
  if (d === 1) return 'gisteren';
  return `${d} dagen geleden`;
}

/** Home card: leads flagged ⚑ in the HubSpot card. Hidden when empty. */
export function AttentionCard() {
  const { list, remove } = useAttention();
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  if (!list.length) return null;
  return (
    <section className="card att-card" aria-labelledby="att-card-title">
      <header className="card-head">
        <h2 id="att-card-title">
          <span className="att-flag" aria-hidden="true">
            ⚑
          </span>
          Needs attention <span className="att-count">{list.length}</span>
        </h2>
      </header>
      <ul className="att-list">
        {list.map((a) => {
          const hs = hubspotUrl(a.hubspot_record_id);
          const leadRef = { lead_name: a.lead_name, lead_key: a.lead_key, hubspot_record_id: a.hubspot_record_id };
          return (
            <li key={a.lead_key} className="att-row">
              <div className="att-main">
                <div className="att-line">
                  <span className="att-flag" aria-hidden="true">
                    ⚑
                  </span>
                  <GapMark leadKey={a.lead_key} />
                  <button type="button" className="link-button att-name" onClick={() => setLead({ key: a.lead_key, name: a.lead_name })}>
                    {a.lead_name}
                  </button>
                  <ImportantMark leadKey={a.lead_key} />
                  {hs && (
                    <a className="att-hs" href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${a.lead_name} in HubSpot (new tab)`}>
                      HubSpot
                    </a>
                  )}
                  {a.priority && <PriorityPill priority={a.priority} />}
                  {a.score10 != null && <ScorePill score={a.score10} />}
                </div>
                <div className="att-meta">
                  <ReminderText iso={a.remind_at} />
                  {(a.last_outcome_text || a.last_activity_at) && (
                    <span className="muted">
                      {a.last_outcome_text ? outcomeLabel(a.last_outcome_text, a.last_outcome_text) : 'Laatste activiteit'}
                      {a.last_activity_at ? ` · ${dagenGeleden(a.last_activity_at)}` : ''}
                    </span>
                  )}
                  {a.phone && <PhoneLink phone={a.phone} name={a.lead_name} />}
                </div>
                {a.reason && <p className="att-reason">{a.reason}</p>}
              </div>
              <div className="att-actions">
                <RemindMenu lead={leadRef} current={a.remind_at} />
                <ScheduleButton variant="small" lead={leadRef} />
                <button type="button" className="btn btn-small btn-ghost att-remove" onClick={() => void remove(a)} aria-label={`Remove ${a.lead_name} from Needs attention`}>
                  Remove ⚑
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} />}
    </section>
  );
}
