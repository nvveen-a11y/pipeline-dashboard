import { MouseEvent, useState } from 'react';
import { hubspotUrl, websiteUrl } from '../data/api';
import { fmtPhone, telHref } from '../lib/format';

const PhoneIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">
    <path
      fill="currentColor"
      d="M3.6 1.2c.4-.2.9-.1 1.2.3l1.6 2.2c.3.4.3.9 0 1.3l-.8 1c.6 1.3 1.6 2.4 2.9 3l1-.8c.4-.3.9-.3 1.3 0l2.2 1.6c.4.3.5.8.3 1.2l-.6 1.3c-.3.6-.9.9-1.6.9C6.1 13.2 2.8 9.9 2.8 4.4c0-.7.3-1.3.9-1.6l-.1-1.6z"
    />
  </svg>
);
const CopyIcon = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <path fill="none" stroke="currentColor" strokeWidth="1.5" d="M5.5 5.5h7v8h-7zM3.5 10.5v-8h7" />
  </svg>
);
const LinkIcon = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <path fill="none" stroke="currentColor" strokeWidth="1.5" d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5" />
  </svg>
);

const stop = (e: MouseEvent | React.KeyboardEvent) => e.stopPropagation();

/** Phone as a tel: link with a copy button that shows on hover / focus. */
export function PhoneLink({ phone, name }: { phone: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async (e: MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(fmtPhone(phone));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };
  return (
    <span className="phone">
      <a href={telHref(phone)} className="phone-link" aria-label={`Call ${name}: ${fmtPhone(phone)}`} onClick={stop}>
        <PhoneIcon />
        <span className="contact-label">{fmtPhone(phone)}</span>
      </a>
      <button type="button" className="copy-btn" onClick={copy} aria-label={`Copy phone number of ${name}`} title="Copy">
        {copied ? <span className="copied">Copied</span> : <CopyIcon />}
      </button>
    </span>
  );
}

/** HubSpot record button; disabled with an explanation when the lead isn't linked yet. */
export function HubSpotButton({ hubspotId, name }: { hubspotId: string | null | undefined; name: string }) {
  const url = hubspotUrl(hubspotId);
  if (!url) {
    return (
      <span className="hs-btn is-disabled" role="link" aria-disabled="true" tabIndex={0} title="Not linked yet — open the lead in HubSpot once while the scripts run" onClick={stop}>
        <LinkIcon />
        <span className="contact-label">HubSpot</span>
        <span className="sr-only"> (not linked yet: open the lead in HubSpot once while the scripts run)</span>
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="hs-btn" aria-label={`Open ${name} in HubSpot (new tab)`} onClick={stop} onKeyDown={stop}>
      <LinkIcon />
      <span className="contact-label">HubSpot</span>
    </a>
  );
}

/**
 * Phone, HubSpot and (optionally) website for a lead. `compact` collapses to icon
 * buttons on narrow screens.
 */
export function ContactLinks({
  hubspotId,
  website,
  name,
  phone,
  compact = false,
}: {
  hubspotId: string | null | undefined;
  website?: string | null;
  name: string;
  phone?: string | null;
  compact?: boolean;
}) {
  const site = websiteUrl(website);
  return (
    <span className={`contact ${compact ? 'contact-compact' : ''}`} onClick={stop} onKeyDown={stop}>
      {phone ? <PhoneLink phone={phone} name={name} /> : null}
      <HubSpotButton hubspotId={hubspotId} name={name} />
      {site && (
        <a href={site} target="_blank" rel="noopener noreferrer" className="site-link" aria-label={`Open website of ${name} (new tab)`}>
          <span className="contact-label">Website</span>
        </a>
      )}
    </span>
  );
}
