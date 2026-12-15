import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, fetchMailQueue, setMail } from '../data/api';
import type { MailItem, MailKind } from '../data/types';
import { outcomeLabel } from '../data/types';
import { useLive } from './live';
import { useToast } from './toast';
import { useAsync } from './useAsync';

/**
 * Mails to send: leads marked "Send mail later" in the HubSpot card (or after a sale).
 * Read every 2 minutes with the other pipeline data. Ticking a mail off here, or the
 * card's "Mail sent" tile, takes it off the list.
 */
interface MailsCtx {
  /** Open mails, oldest first, with optimistic changes applied. */
  list: MailItem[];
  map: Map<string, MailItem>;
  sentToday: number;
  loaded: boolean;
  error: string | null;
  reload: () => void;
  sent: (m: MailItem) => Promise<void>;
  /** Off the list at once; the database cancel runs when the 5 s Undo has passed. */
  notNeeded: (m: MailItem) => void;
  editEmail: (m: MailItem, email: string) => Promise<boolean>;
}

const Ctx = createContext<MailsCtx>({
  list: [],
  map: new Map(),
  sentToday: 0,
  loaded: false,
  error: null,
  reload: () => undefined,
  sent: async () => undefined,
  notNeeded: () => undefined,
  editEmail: async () => false,
});

export function mailKind(context: string | null | undefined): MailKind {
  const c = (context ?? '').toLowerCase();
  if (c.includes('sale')) return 'sale';
  if (c.includes('callback')) return 'callback';
  return 'other';
}

/** "General callback", "Personal callback", "Sale", or the context as stored. */
export function mailContextLabel(context: string | null | undefined): string {
  const c = (context ?? '').toLowerCase();
  if (c.includes('personal')) return 'Personal callback';
  if (c.includes('generic') || c.includes('general') || c.includes('callback')) return 'General callback';
  if (c.includes('sale')) return 'Sale';
  return context || 'Mail';
}

export function MailsProvider({ children }: { children: ReactNode }) {
  const { tick } = useLive();
  const slowTick = Math.floor(tick / 2);
  const q = useAsync(() => fetchMailQueue(), [slowTick]);
  const { reload } = q;
  const toast = useToast();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [emails, setEmails] = useState<Map<string, string>>(new Map());
  const [extraSent, setExtraSent] = useState(0);
  const pending = useRef(0);
  const timers = useRef(new Map<string, number>());

  // Fresh data replaces the optimistic changes once nothing is still on its way.
  useEffect(() => {
    if (pending.current > 0) return;
    setHidden((h) => new Set([...h].filter((id) => timers.current.has(id))));
    setEmails(new Map());
    setExtraSent(0);
  }, [q.data]);

  const hide = (id: string, on: boolean) =>
    setHidden((h) => {
      const n = new Set(h);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const sent = useCallback(
    async (m: MailItem) => {
      pending.current++;
      hide(m.id, true);
      setExtraSent((n) => n + 1);
      try {
        await setMail(m.lead_name, 'sent', { hubspot_record_id: m.hubspot_record_id });
        toast.show(`✉ Mail to ${m.lead_name} ticked off`);
      } catch (e) {
        hide(m.id, false);
        setExtraSent((n) => n - 1);
        toast.show(`Could not tick off the mail: ${errorMessage(e)}`);
      } finally {
        pending.current--;
        reload();
      }
    },
    [toast, reload],
  );

  const notNeeded = useCallback(
    (m: MailItem) => {
      hide(m.id, true);
      const t = window.setTimeout(async () => {
        timers.current.delete(m.id);
        pending.current++;
        try {
          await setMail(m.lead_name, 'cancel');
        } catch (e) {
          hide(m.id, false);
          toast.show(`Could not remove the mail: ${errorMessage(e)}`);
        } finally {
          pending.current--;
          reload();
        }
      }, 5000);
      timers.current.set(m.id, t);
      toast.show(`Mail to ${m.lead_name} not needed`, {
        duration: 5000,
        action: {
          label: 'Undo',
          run: () => {
            window.clearTimeout(timers.current.get(m.id));
            timers.current.delete(m.id);
            hide(m.id, false);
          },
        },
      });
    },
    [toast, reload],
  );

  const editEmail = useCallback(
    async (m: MailItem, email: string) => {
      pending.current++;
      setEmails((e) => new Map(e).set(m.id, email));
      try {
        await setMail(m.lead_name, 'todo', { email });
        return true;
      } catch (e) {
        setEmails((x) => {
          const n = new Map(x);
          n.delete(m.id);
          return n;
        });
        toast.show(`Could not save the email address: ${errorMessage(e)}`);
        return false;
      } finally {
        pending.current--;
        reload();
      }
    },
    [toast, reload],
  );

  const value = useMemo<MailsCtx>(() => {
    const list = (q.data?.open ?? []).filter((m) => !hidden.has(m.id)).map((m) => (emails.has(m.id) ? { ...m, email: emails.get(m.id) ?? m.email } : m));
    return {
      list,
      map: new Map(list.map((m) => [m.lead_key, m])),
      sentToday: (q.data?.sent_today ?? 0) + extraSent,
      loaded: q.data !== undefined,
      error: q.error,
      reload,
      sent,
      notNeeded,
      editEmail,
    };
  }, [q.data, q.error, hidden, emails, extraSent, reload, sent, notNeeded, editEmail]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useMails = () => useContext(Ctx);

/** The block "Copy for mail" puts on the clipboard: to paste into a mail tool or an AI. */
export function mailCopyText(m: MailItem): string {
  const lines = [`Name: ${m.lead_name}`, `Email: ${m.email || '—'}`, `Context: ${mailContextLabel(m.context)}`];
  if (m.phone) lines.push(`Phone: ${m.phone}`);
  if (m.note?.trim()) lines.push('', 'Note:', m.note.trim());
  const recent = m.recent_notes.filter((r) => r.note?.trim() && r.note.trim() !== m.note?.trim());
  if (recent.length) {
    lines.push('', 'Recent call notes:');
    for (const r of recent) lines.push(`- ${fmtNoteDate(r.at)}${r.outcome ? ` (${outcomeLabel(r.outcome)})` : ''}: ${r.note.trim().replace(/\s*\n\s*/g, ' / ')}`);
  }
  return lines.join('\n');
}

const noteFmt = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function fmtNoteDate(iso: string): string {
  return noteFmt.format(new Date(iso)).replace(/\./g, '');
}
