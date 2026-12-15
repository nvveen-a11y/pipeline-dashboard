import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { hubspotUrl } from '../data/api';
import type { MailItem } from '../data/types';
import { outcomeLabel } from '../data/types';
import { fmtDateTime } from '../lib/format';
import { fmtNoteDate, mailContextLabel, mailCopyText, mailKind, useMails } from '../lib/mails';
import { useToast } from '../lib/toast';
import { PhoneLink } from './Contact';
import { LeadDrawerByKey } from './LeadDrawerByKey';
import { MailPrompts } from './MailPrompts';

export function ContextChip({ context }: { context: string | null }) {
  const label = mailContextLabel(context);
  const k = mailKind(context);
  const cls = k === 'sale' ? 'mail-ctx-sale' : label === 'Personal callback' ? 'mail-ctx-personal' : k === 'callback' ? 'mail-ctx-general' : 'mail-ctx-other';
  return <span className={`mail-ctx ${cls}`}>{label}</span>;
}

export function Waiting({ days }: { days: number }) {
  return <span className={`mail-wait ${days >= 2 ? 'is-late' : ''}`}>{days <= 0 ? 'Waiting since today' : `Waiting ${days} ${days === 1 ? 'day' : 'days'}`}</span>;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Email with copy button and mailto link, plus inline edit. */
function EmailLine({ m, editing, setEditing }: { m: MailItem; editing: boolean; setEditing: (on: boolean) => void }) {
  const { editEmail } = useMails();
  const toast = useToast();
  const [value, setValue] = useState(m.email ?? '');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return toast.show('Enter a valid email address.');
    if (await editEmail(m, v)) setEditing(false);
  };
  if (editing) {
    return (
      <form className="mail-email-edit" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}>
        <label className="sr-only" htmlFor={`mail-email-${m.id}`}>
          Email address for {m.lead_name}
        </label>
        <input id={`mail-email-${m.id}`} type="email" value={value} autoFocus onChange={(e) => setValue(e.target.value)} placeholder="name@company.nl" />
        <button type="submit" className="btn btn-small btn-primary">
          Save
        </button>
        <button type="button" className="btn btn-small" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    );
  }
  if (!m.email) return <span className="mail-noemail">No email address yet</span>;
  return (
    <span className="mail-email">
      <a href={`mailto:${m.email}`}>{m.email}</a>
      <button
        type="button"
        className="mail-copy-mini"
        onClick={async () => toast.show((await copy(m.email!)) ? `Copied ${m.email}` : 'Copying is blocked in this browser.')}
        aria-label={`Copy ${m.email}`}
        title="Copy email address"
      >
        ⧉
      </button>
    </span>
  );
}

/** ✓ Mail sent, ✕ Not needed, Edit email, Copy for mail. */
export function MailButtons({ m, compact = false, onEditEmail }: { m: MailItem; compact?: boolean; onEditEmail?: () => void }) {
  const { sent, notNeeded } = useMails();
  const toast = useToast();
  return (
    <div className="mail-buttons">
      <button type="button" className="btn btn-small mail-sent-btn" onClick={() => void sent(m)} aria-label={`Mail to ${m.lead_name} sent`}>
        ✓ Mail sent
      </button>
      {!compact && (
        <>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => notNeeded(m)} aria-label={`Mail to ${m.lead_name} not needed`}>
            ✕ Not needed
          </button>
          {onEditEmail && (
            <button type="button" className="btn btn-small btn-ghost" onClick={onEditEmail}>
              Edit email
            </button>
          )}
          <button
            type="button"
            className="btn btn-small mail-copy-btn"
            onClick={async () => toast.show((await copy(mailCopyText(m))) ? `Copied the details for ${m.lead_name}` : 'Copying is blocked in this browser.')}
          >
            Copy for mail
          </button>
        </>
      )}
    </div>
  );
}

function Notes({ m }: { m: MailItem }) {
  const recent = m.recent_notes.filter((r) => r.note?.trim() && r.note.trim() !== m.note?.trim());
  return (
    <div className="mail-notes">
      {m.note?.trim() ? <p className="mail-note">{m.note.trim()}</p> : <p className="mail-note mail-note-empty">No note with this {mailKind(m.context) === 'sale' ? 'sale' : 'callback'}.</p>}
      {recent.length > 0 && (
        <ul className="mail-recent" aria-label="Recent call notes">
          {recent.map((r, i) => (
            <li key={i}>
              <span className="mail-recent-at">
                {fmtNoteDate(r.at)}
                {r.outcome ? ` · ${outcomeLabel(r.outcome)}` : ''}
              </span>
              <span className="mail-recent-note">{r.note.trim()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One card per lead on the Mails to send page. */
export function MailCard({ m, onOpenLead }: { m: MailItem; onOpenLead: (key: string, name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [prompts, setPrompts] = useState(false);
  const hs = hubspotUrl(m.hubspot_record_id);
  return (
    <li className="card mail-card">
      <div className="mail-top">
        <button type="button" className="link-button mail-name" onClick={() => onOpenLead(m.lead_key, m.lead_name)}>
          {m.lead_name}
        </button>
        {hs && (
          <a className="mail-hs" href={hs} target="_blank" rel="noopener noreferrer" aria-label={`Open ${m.lead_name} in HubSpot (new tab)`}>
            HubSpot
          </a>
        )}
        <ContextChip context={m.context} />
        <Waiting days={m.days_waiting} />
      </div>
      <div className="mail-contact">
        <EmailLine m={m} editing={editing} setEditing={setEditing} />
        {m.phone && <PhoneLink phone={m.phone} name={m.lead_name} />}
        {m.next_follow_up_at && <span className="mail-next">Next follow-up {fmtDateTime(m.next_follow_up_at)}</span>}
      </div>
      <Notes m={m} />
      {prompts && <MailPrompts m={m} />}
      <div className="mail-actions-row">
        <button
          type="button"
          className={`btn btn-small mp-toggle ${prompts ? 'on' : ''}`}
          aria-expanded={prompts}
          onClick={() => setPrompts((v) => !v)}
        >
          ✨ Prompts
        </button>
        <MailButtons m={m} onEditEmail={() => setEditing(true)} />
      </div>
    </li>
  );
}

/** Home: the 5 oldest. Hidden when empty. */
export function MailsHomeCard() {
  const { list } = useMails();
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  if (!list.length) return null;
  return (
    <section className="card mail-home" aria-labelledby="mail-home-title">
      <header className="card-head">
        <h2 id="mail-home-title">
          <span aria-hidden="true">✉ </span>Mails to send <span className="mail-count">{list.length}</span>
        </h2>
        <Link className="mail-all" to="/mails">
          See all
        </Link>
      </header>
      <ul className="mail-home-list">
        {list.slice(0, 5).map((m) => (
          <li key={m.id}>
            <button type="button" className="link-button mail-name" onClick={() => setLead({ key: m.lead_key, name: m.lead_name })}>
              {m.lead_name}
            </button>
            <ContextChip context={m.context} />
            <Waiting days={m.days_waiting} />
            {m.email ? <a className="mail-home-email" href={`mailto:${m.email}`}>{m.email}</a> : <span className="mail-noemail">no email</span>}
          </li>
        ))}
      </ul>
      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} />}
    </section>
  );
}

/** Lead detail: purple banner when the lead has an open mail. */
export function MailBanner({ leadKey }: { leadKey: string }) {
  const { map } = useMails();
  const [editing, setEditing] = useState(false);
  const m = map.get(leadKey);
  if (!m) return null;
  return (
    <section className="mail-banner" aria-label="Mail still to send">
      <div className="mail-banner-head">
        <strong>✉ Mail still to send</strong>
        <ContextChip context={m.context} />
        <Waiting days={m.days_waiting} />
      </div>
      <div className="mail-contact">
        <EmailLine m={m} editing={editing} setEditing={setEditing} />
      </div>
      <Notes m={m} />
      <MailButtons m={m} onEditEmail={() => setEditing(true)} />
    </section>
  );
}

/** End of the day: open mails on top of the close-the-day report, or "All mails sent". */
export function MailsReminder() {
  const { list, sentToday, loaded } = useMails();
  if (!loaded) return null;
  if (!list.length) {
    // Nothing was queued and nothing sent (a quiet day, or a new colleague): no section at all.
    if (!sentToday) return null;
    return (
      <section className="mail-remind mail-remind-done rsec" aria-label="Mails">
        <p>
          All mails sent today ✓ <span className="num">({sentToday})</span>
        </p>
      </section>
    );
  }
  return (
    <section className="mail-remind rsec" aria-labelledby="mail-remind-title">
      <h2 id="mail-remind-title">
        <span aria-hidden="true">✉ </span>Don't forget these mails <span className="mail-count">{list.length}</span>
      </h2>
      <ul className="mail-remind-list">
        {list.map((m) => (
          <li key={m.id}>
            <div className="mail-remind-main">
              <span className="mail-remind-name">{m.lead_name}</span>
              <ContextChip context={m.context} />
              {m.email ? <a href={`mailto:${m.email}`}>{m.email}</a> : <span className="mail-noemail">no email</span>}
              {m.note?.trim() && <span className="mail-remind-note">{m.note.trim().replace(/\s*\n\s*/g, ' / ')}</span>}
            </div>
            <span className="no-print">
              <MailButtons m={m} compact />
            </span>
          </li>
        ))}
      </ul>
      <p className="no-print mail-remind-foot">
        <Link to="/mails">Open Mails to send →</Link>
      </p>
    </section>
  );
}
