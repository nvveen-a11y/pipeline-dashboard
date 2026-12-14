import { GapMark } from '../lib/gaps';
import { useState } from 'react';
import { hubspotUrl } from '../data/api';
import { daysAgo, useImportant } from '../lib/important';
import { fmtDateTime } from '../lib/format';
import { LeadDrawerByKey } from './LeadDrawerByKey';

/** Home card: open important notes, newest first. Hidden when there are none. */
export function ImportantNotesCard() {
  const { list, clear } = useImportant();
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  if (!list.length) return null;
  return (
    <section className="card imp-card" aria-labelledby="imp-card-title">
      <header className="card-head">
        <h2 id="imp-card-title">
          Important notes <span className="imp-count">{list.length}</span>
        </h2>
      </header>
      <ul className="imp-list">
        {list.map((n) => {
          const hs = hubspotUrl(n.hubspot_record_id);
          return (
            <li key={n.lead_key} className="imp-row">
              <span className="imp-mark" aria-hidden="true">
                !
              </span>
              <div className="imp-main">
                <div className="imp-lead">
                  <GapMark leadKey={n.lead_key} />
                  <button type="button" className="link-button" onClick={() => setLead({ key: n.lead_key, name: n.lead_name })}>
                    {n.lead_name}
                  </button>
                  {hs && (
                    <a className="imp-hs" href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${n.lead_name} in HubSpot (new tab)`}>
                      HubSpot
                    </a>
                  )}
                  <time className="muted small" dateTime={n.noted_at} title={fmtDateTime(n.noted_at)}>
                    {daysAgo(n.noted_at)}
                  </time>
                </div>
                <p className="imp-note" title={n.note}>
                  {n.note}
                </p>
              </div>
              <button type="button" className="btn btn-small imp-handled" onClick={() => void clear(n)} aria-label={`Mark the note for ${n.lead_name} as handled`}>
                Handled ✓
              </button>
            </li>
          );
        })}
      </ul>
      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} />}
    </section>
  );
}
