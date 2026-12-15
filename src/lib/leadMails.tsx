import { createContext, ReactNode, useContext, useMemo } from 'react';
import { fetchLeadMails } from '../data/api';
import type { LeadMails } from '../data/types';
import { fmtInt } from './format';
import { useLive } from './live';
import { useAsync } from './useAsync';

/**
 * Emails sent per lead (v_lead_mails), read every 2 minutes with the other pipeline
 * data and kept as a Map on lead_key. A lead without a row has 0.
 */
interface LeadMailsCtx {
  map: Map<string, LeadMails>;
  /** Leads with at least one email. */
  keys: Set<string>;
  loaded: boolean;
  /** Changes whenever the data changes (for effect and fetch dependencies). */
  version: string;
}

const EMPTY: LeadMailsCtx = { map: new Map(), keys: new Set(), loaded: false, version: '' };
const Ctx = createContext<LeadMailsCtx>(EMPTY);

export function LeadMailsProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / 2);
  const q = useAsync(() => fetchLeadMails(), [slowTick]);
  const value = useMemo<LeadMailsCtx>(() => {
    const rows = (q.data ?? []).filter((r) => r.mails_sent > 0);
    const map = new Map(rows.map((r) => [r.lead_key, r]));
    return {
      map,
      keys: new Set(map.keys()),
      loaded: q.data !== undefined,
      version: rows.map((r) => `${r.lead_key}:${r.mails_sent}`).join('|'),
    };
  }, [q.data]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLeadMails = () => useContext(Ctx);

export function useMailsOf(leadKey: string | null | undefined): LeadMails | null {
  const { map } = useLeadMails();
  return (leadKey && map.get(leadKey)) || null;
}

/** "9 Dec" in Amsterdam. */
export function fmtMailDay(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
}

const plural = (n: number, one: string, many: string) => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** "4 call attempts · 2 emails sent (last 9 Dec)". */
export function contactTitle(attempts: number | null | undefined, m: LeadMails | null): string {
  const a = Number(attempts ?? 0);
  const n = m?.mails_sent ?? 0;
  const mails = n ? `${plural(n, 'email', 'emails')} sent (last ${fmtMailDay(m?.last_mail_at)})` : 'no emails sent yet';
  return `${plural(a, 'call attempt', 'call attempts')} · ${mails}`;
}

/** Compact "📞 4 · ✉ 2" with the full text as tooltip. */
export function ContactCount({ leadKey, attempts }: { leadKey: string; attempts: number | null | undefined }) {
  const m = useMailsOf(leadKey);
  const n = m?.mails_sent ?? 0;
  const title = contactTitle(attempts, m);
  return (
    <span className="contact-count num" title={title} aria-label={title}>
      <span aria-hidden="true">📞 {fmtInt(Number(attempts ?? 0))}</span>
      <span aria-hidden="true" className={n ? '' : 'muted'}>
        {' · ✉ '}
        {fmtInt(n)}
      </span>
    </span>
  );
}

/** The Emails cell of a table: the count, or a muted 0. */
export function MailsCell({ leadKey }: { leadKey: string }) {
  const m = useMailsOf(leadKey);
  if (!m) return <span className="muted">0</span>;
  return <span title={`${plural(m.mails_sent, 'email', 'emails')} sent · last ${fmtMailDay(m.last_mail_at)}`}>{fmtInt(m.mails_sent)}</span>;
}
