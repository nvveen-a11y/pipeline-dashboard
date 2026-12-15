import { fetchLeadEvents, TimelineEvent } from '../data/api';
import type { Json } from '../data/types';
import { OPP_STAGE_LABEL, OppStage, outcomeLabel } from '../data/types';
import { fmtDateTime, fmtDuration, fmtEur } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorBox, Loading } from './ui';

/** A call log whose note says a mail went out (the same rule as v_lead_mails). */
const MAIL_NOTE = [/^\s*mail sent/i, /(^|[^\p{L}\p{N}])(e-?mail|mail)\s+(sent|verstuurd|gestuurd|verzonden)(?![\p{L}\p{N}])/iu];
export const isMail = (e: Pick<TimelineEvent, 'kind' | 'tile' | 'note'>) =>
  e.kind === 'outcome' && (e.tile?.toLowerCase() === 'mail sent' || MAIL_NOTE.some((r) => r.test(e.note ?? '')));

type MetaLine = { tier?: string; group?: string; qty?: number; commission_eur?: number };

function metaObj(meta: Json | null): Record<string, Json> {
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, Json>) : {};
}

function linesText(meta: Json | null): { text: string; commission: number } | null {
  const lines = metaObj(meta).lines;
  if (!Array.isArray(lines) || !lines.length) return null;
  const ls = lines as unknown as MetaLine[];
  return {
    text: ls
      .map((l) => `${[l.group, l.tier].filter(Boolean).join(' ')}${Number(l.qty ?? 1) > 1 ? ` ×${l.qty}` : ''}`)
      .join(', '),
    commission: ls.reduce((s, l) => s + Number(l.commission_eur ?? 0) * Number(l.qty ?? 1), 0),
  };
}

function TimelineItem({ e }: { e: TimelineEvent }) {
  // Flagged in the HubSpot card with "!": meta.important = true; handled once meta.important_cleared_at is set.
  const meta = metaObj(e.meta);
  const important =
    e.kind === 'outcome' && (meta.important === true || meta.important === 'true')
      ? { cleared: typeof meta.important_cleared_at === 'string' ? meta.important_cleared_at : null }
      : null;
  let title: string;
  let tone = '';
  const lines = e.kind === 'opportunity' || e.kind === 'sale' ? linesText(e.meta) : null;
  if (e.kind === 'call_start') {
    title = 'Call started';
    tone = 'dim';
  } else if (e.kind === 'call_end') {
    title = e.duration_s != null ? `Call ended · ${fmtDuration(e.duration_s)}` : 'Call ended';
  } else if (e.kind === 'opportunity') {
    const m = metaObj(e.meta);
    const stage = typeof m.stage === 'string' ? OPP_STAGE_LABEL[m.stage as OppStage] ?? m.stage : null;
    const prob = m.probability != null && m.probability !== '' ? ` (${m.probability} %)` : '';
    title = `Opportunity${stage ? ` · ${stage}${prob}` : prob}`;
    tone = 'opp';
  } else if (e.kind === 'plan') {
    // Planned from the dashboard (schedule_follow_up): not a call and not an outcome.
    title = e.follow_up_at ? `📅 Callback planned for ${fmtDateTime(e.follow_up_at)}` : '📅 Callback planned';
    tone = 'plan';
  } else if (e.kind === 'sale') {
    title = lines ? `Sale · ${fmtEur(lines.commission)} commission` : 'Sale';
    tone = 'good';
  } else {
    title = outcomeLabel(e.outcome, e.outcome_text);
    if (!title || title === '–') title = e.tile || 'Logged';
    if (e.outcome === 'successful_sale') tone = 'good';
    if (e.outcome === 'not_interested') tone = 'bad';
  }
  return (
    <li className={`tl-item ${tone ? `tl-${tone}` : ''} tl-${e.kind} ${e.voided_at ? 'tl-voided' : ''} ${important && !important.cleared ? 'tl-important' : ''}`}>
      <div className="tl-head">
        {important && (
          <span
            className={`imp-mark ${important.cleared ? 'is-cleared' : ''}`}
            role="img"
            aria-label={important.cleared ? `Important note, handled ${fmtDateTime(important.cleared)}` : 'Important note'}
            title={important.cleared ? `Important note, handled ${fmtDateTime(important.cleared)}` : 'Important note'}
          >
            !
          </span>
        )}
        <strong>{title}</strong>
        {important?.cleared && <span className="imp-handled-tag">handled {fmtDateTime(important.cleared)}</span>}
        {e.voided_at && (
          <span className="voided-tag" title={`Removed ${fmtDateTime(e.voided_at)}`}>
            {e.kind === 'plan' ? 'Moved or cancelled' : 'Sale removed'}
          </span>
        )}
        {e.kind === 'plan' && <span className="pill pill-muted tl-plan-type">{e.outcome === 'personal_callback' ? 'Personal callback · 30 min' : 'General callback · 15 min'}</span>}
        {isMail(e) && !e.voided_at && (
          <span className="pill pill-mid tl-mail" title="An email went out with this call">
            <span aria-hidden="true">✉ </span>Mail sent
          </span>
        )}
        <time className="muted num" dateTime={e.occurred_at}>
          {fmtDateTime(e.occurred_at)}
        </time>
      </div>
      {lines && <div className="tl-line">{lines.text}</div>}
      {e.reason_text && <div className="tl-line">Reason: {e.reason_text}</div>}
      {e.note && <div className="tl-line tl-note">{e.note}</div>}
      {e.follow_up_at && e.kind !== 'plan' && <div className="tl-line due-text">Follow-up {fmtDateTime(e.follow_up_at)}</div>}
    </li>
  );
}

/** The lead's full timeline from `events`, newest first. Change `reloadKey` to refetch. */
export function Timeline({ leadKey, reloadKey = 0 }: { leadKey: string; reloadKey?: number }) {
  const events = useAsync(() => fetchLeadEvents(leadKey), [leadKey, reloadKey], { live: true });
  if (events.loading && !events.data) return <Loading lines={5} />;
  if (events.error) return <ErrorBox message={events.error} onRetry={events.reload} />;
  if (!events.data?.length) {
    return <Empty>No activity logged for this lead yet: calls appear here as soon as you log them with the HubSpot card.</Empty>;
  }
  return (
    <ol className="timeline">
      {events.data.map((e) => (
        <TimelineItem key={e.id} e={e} />
      ))}
    </ol>
  );
}
