import { MailsReminder } from '../components/Mails';
import { overdueFirst, ReminderText, useAttention } from '../lib/attention';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchBriefing } from '../data/api';
import type { Briefing, NeedsAttentionItem } from '../data/types';
import { StatusMark, statusLabel } from '../components/BriefingParts';
import { ErrorBox, Loading } from '../components/ui';
import { fmtDateTime, fmtEur, fmtInt, fmtLongDate, fmtTalk, fmtTime } from '../lib/format';
import { displayName, getProfile, storageGet, storageSet } from '../lib/profile';
import { useSession } from '../lib/session';
import { amsDate } from '../lib/time';
import { useAsync } from '../lib/useAsync';

interface ResultLine {
  key: string;
  label: string;
  done: number;
  goal: number | null;
  format: (n: number) => string;
}

function results(b: Briefing): ResultLine[] {
  const g = b.goals;
  const n = (v: number | null | undefined) => (v != null && Number(v) > 0 ? Number(v) : null);
  return [
    { key: 'calls', label: 'Calls', done: b.done.calls, goal: n(g?.calls), format: fmtInt },
    { key: 'conversations', label: 'Conversations', done: b.done.conversations, goal: null, format: fmtInt },
    { key: 'follow_ups', label: 'Follow-ups', done: b.done.follow_ups, goal: n(g?.follow_ups), format: fmtInt },
    { key: 'opportunities', label: 'Opportunities', done: b.done.opportunities, goal: n(g?.opportunities), format: fmtInt },
    { key: 'sales', label: 'Sales (units)', done: b.done.sales, goal: n(g?.sales), format: fmtInt },
    { key: 'commission', label: 'Commission', done: b.done.commission_eur, goal: n(g?.commission_eur), format: (v) => fmtEur(v) },
  ];
}

function allGoalsReached(b: Briefing): boolean {
  const set = results(b).filter((r) => r.goal != null);
  return set.length > 0 && set.every((r) => r.done >= (r.goal ?? 0));
}

/** Plain-text summary for email and clipboard. */
function summaryText(b: Briefing, name: string, comment: string, flagged: NeedsAttentionItem[] = []): string {
  const lines: string[] = [];
  lines.push(`Day report ${b.day} — ${name}`);
  if (b.goals?.focus) lines.push(`Focus: ${b.goals.focus}`);
  lines.push('', 'RESULTS VS GOALS');
  for (const r of results(b)) {
    const goal = r.goal != null ? ` / goal ${r.format(r.goal)} ${r.done >= r.goal ? '✓' : `(${r.format(r.goal - r.done)} short)`}` : '';
    lines.push(`- ${r.label}: ${r.format(r.done)}${goal}`);
  }
  lines.push(`- Talk time: ${fmtTalk(b.done.talk_seconds)}`);
  lines.push('', 'HIGHLIGHTS');
  if (b.sales_items.length) {
    for (const s of b.sales_items) lines.push(`- Sale: ${s.lead_name} · ${s.product}${s.qty > 1 ? ` ×${s.qty}` : ''} · ${fmtEur(s.commission_eur, true)}`);
  } else lines.push('- No sales today');
  lines.push(`- Opportunities worked: ${b.done.opportunities} · conversations: ${b.done.conversations}`);
  const handled = b.agenda.filter((a) => a.done).length;
  lines.push('', `AGENDA: handled ${handled} of ${b.agenda.length}`);
  for (const a of b.agenda) lines.push(`- ${fmtTime(a.due_at)} ${a.lead_name}: ${statusLabel(a)}`);
  lines.push('', 'TOMORROW');
  if (b.tomorrow.length) for (const t of b.tomorrow) lines.push(`- ${fmtTime(t.due_at)} ${t.lead_name}${t.note ? `: ${t.note}` : ''}`);
  else lines.push('- Nothing planned yet');
  if (flagged.length) {
    lines.push('', '⚑ NEEDS ATTENTION (flagged)');
    for (const a of flagged)
      lines.push(`- ${a.lead_name}${a.remind_at ? ` · herinnering ${fmtDateTime(a.remind_at)}${new Date(a.remind_at).getTime() < Date.now() ? ' (te laat)' : ''}` : ''}${a.reason ? ` · ${a.reason}` : ''}`);
  }
  lines.push('', 'NEEDS ATTENTION');
  if (b.attention.length) for (const a of b.attention) lines.push(`- ${a.lead_name}: ${a.reason}`);
  else lines.push('- Nothing slipping');
  if (comment.trim()) lines.push('', 'COMMENT', comment.trim());
  return lines.join('\n');
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.4,
        rot: Math.random() * 360,
        dur: 1.4 + Math.random() * 0.8,
        shade: i % 3,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`cf cf-${p.shade}`}
          style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, transform: `rotate(${p.rot}deg)` }}
        />
      ))}
    </div>
  );
}

export function CloseDayPage() {
  const [params, setParams] = useSearchParams();
  const today = amsDate();
  const dayParam = params.get('day');
  const day = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) && dayParam <= today ? dayParam : today;
  // Today's report keeps updating; earlier days are final.
  const q = useAsync(() => fetchBriefing(day), [day], { live: day === today });
  const { session } = useSession();
  const name = displayName(session?.user.email) || 'Account manager';
  const managerEmail = getProfile().managerEmail.trim();
  const commentKey = `day-report-comment:${day}`;
  const [comment, setComment] = useState(() => storageGet(commentKey) ?? '');
  const [copied, setCopied] = useState(false);
  const [party, setParty] = useState(false);
  // ⚑ flagged leads are a now-list: shown on today's report only.
  const attentionList = useAttention().list;
  const flagged = day === today ? overdueFirst(attentionList) : [];

  useEffect(() => setComment(storageGet(commentKey) ?? ''), [commentKey]);
  useEffect(() => {
    const id = window.setTimeout(() => storageSet(commentKey, comment), 300);
    return () => window.clearTimeout(id);
  }, [comment, commentKey]);

  useEffect(() => {
    if (!q.data || !allGoalsReached(q.data)) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setParty(true);
    const t = window.setTimeout(() => setParty(false), 2600);
    return () => window.clearTimeout(t);
  }, [q.data]);

  const b = q.data;
  const title = `Day report ${day} — ${name}`;

  const print = () => {
    const before = document.title;
    document.title = title;
    const restore = () => {
      document.title = before;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  };

  const text = b ? summaryText(b, name, comment, flagged) : '';
  const mailto = `mailto:${encodeURIComponent(managerEmail)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className="prestige-page report-page">
      {party && <Confetti />}
      <div className="report-bar no-print" role="toolbar" aria-label="Report actions">
        <label className="report-date">
          <span className="eyebrow">Day</span>
          <input type="date" value={day} max={today} onChange={(e) => e.target.value && setParams(e.target.value === today ? {} : { day: e.target.value })} />
        </label>
        <div className="report-actions">
          <button type="button" className="pbtn pbtn-primary" onClick={print} disabled={!b}>
            Download PDF
          </button>
          {managerEmail ? (
            <a className={`pbtn pbtn-ghost ${!b ? 'is-disabled' : ''}`} href={b ? mailto : undefined} aria-disabled={!b}>
              Email to manager
            </a>
          ) : (
            <Link className="pbtn pbtn-ghost" to="/settings" title="Add your manager's email under Settings">
              Email to manager: set address
            </Link>
          )}
          <button type="button" className="pbtn pbtn-ghost" onClick={() => void copy()} disabled={!b}>
            {copied ? 'Copied' : 'Copy summary'}
          </button>
          <Link className="pbtn pbtn-ghost" to={`/daily/${today}`}>
            Open Daily performance
          </Link>
        </div>
      </div>

      <article className="report prestige" aria-label={title}>
        {q.error && !b ? (
          <ErrorBox message={q.error} onRetry={q.reload} />
        ) : !b ? (
          <Loading lines={14} label="Loading the day report" />
        ) : (
          <>
            <header className="report-head rsec">
              <p className="eyebrow">Day report</p>
              <h1 className="serif report-title">{fmtLongDate(b.day)}</h1>
              <p className="report-by">{name} · Online Essentials</p>
              {b.goals?.focus && <p className="report-focus serif">“{b.goals.focus}”</p>}
            </header>

            {day === today && <MailsReminder />}

            <section className="rsec" aria-labelledby="r-results">
              <h2 id="r-results" className="eyebrow">
                Results vs goals
              </h2>
              <div className="results">
                {results(b).map((r) => {
                  const reached = r.goal != null && r.done >= r.goal;
                  return (
                    <div key={r.key} className={`result ${reached ? 'is-reached' : ''}`}>
                      <span className="result-num serif num">{r.format(r.done)}</span>
                      <span className="result-label">{r.label}</span>
                      {r.goal != null ? (
                        <span className={`result-goal ${reached ? 'ok' : 'gap'}`}>
                          {reached ? `✓ goal ${r.format(r.goal)}` : `${r.format(r.goal - r.done)} short of ${r.format(r.goal)}`}
                        </span>
                      ) : (
                        <span className="result-goal">no goal</span>
                      )}
                    </div>
                  );
                })}
                <div className="result">
                  <span className="result-num serif num">{fmtTalk(b.done.talk_seconds)}</span>
                  <span className="result-label">Talk time</span>
                  <span className="result-goal">{fmtInt(b.done.leads_touched)} leads touched</span>
                </div>
              </div>
            </section>

            <section className="rsec" aria-labelledby="r-high">
              <h2 id="r-high" className="eyebrow">
                Highlights
              </h2>
              {b.sales_items.length ? (
                <table className="rtable">
                  <thead>
                    <tr>
                      <th scope="col">Sale</th>
                      <th scope="col">Product</th>
                      <th scope="col" className="num">Qty</th>
                      <th scope="col" className="num">Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.sales_items.map((s, i) => (
                      <tr key={i}>
                        <td>{s.lead_name}</td>
                        <td>{s.product}</td>
                        <td className="num">{fmtInt(s.qty)}</td>
                        <td className="num">{fmtEur(s.commission_eur, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="r-muted">No sales today.</p>
              )}
              <p>
                <strong className="num">{fmtInt(b.done.opportunities)}</strong> opportunities worked ·{' '}
                <strong className="num">{fmtInt(b.done.conversations)}</strong> conversations had ·{' '}
                <strong className="num">{fmtInt(b.done.mails_sent)}</strong> mails sent
              </p>
            </section>

            <section className="rsec" aria-labelledby="r-agenda">
              <h2 id="r-agenda" className="eyebrow">
                Today's agenda · handled {fmtInt(b.agenda.filter((a) => a.done).length)} of {fmtInt(b.agenda.length)}
              </h2>
              {b.agenda.length ? (
                <ul className="rlist">
                  {b.agenda.map((a) => (
                    <li key={`${a.lead_key}-${a.due_at}`}>
                      <span className="num">{fmtTime(a.due_at)}</span>
                      <span>{a.lead_name}</span>
                      <StatusMark item={a} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="r-muted">Nothing was on the agenda.</p>
              )}
            </section>

            <section className="rsec" aria-labelledby="r-tom">
              <h2 id="r-tom" className="eyebrow">
                Tomorrow
              </h2>
              {b.tomorrow.length ? (
                <ul className="rlist">
                  {b.tomorrow.map((t) => (
                    <li key={`${t.lead_key}-${t.due_at}`}>
                      <span className="num">{fmtTime(t.due_at)}</span>
                      <span>{t.lead_name}</span>
                      <span className="r-muted">{t.note || (t.item === 'callback' ? 'Call back' : 'Next step')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="r-muted">Nothing planned yet.</p>
              )}
            </section>

            {flagged.length > 0 && (
              <section className="rsec" aria-labelledby="r-flag">
                <h2 id="r-flag" className="eyebrow">
                  ⚑ Needs attention
                </h2>
                <ul className="rlist">
                  {flagged.map((a) => (
                    <li key={a.lead_key}>
                      <span>{a.lead_name}</span>
                      <span>
                        {a.remind_at ? <ReminderText iso={a.remind_at} /> : <span className="r-muted">no reminder</span>}
                        {a.reason ? <span className="r-muted"> · {a.reason}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rsec" aria-labelledby="r-att">
              <h2 id="r-att" className="eyebrow">
                Needs attention
              </h2>
              {b.attention.length ? (
                <ul className="rlist">
                  {b.attention.map((a) => (
                    <li key={a.lead_key}>
                      <span>{a.lead_name}</span>
                      <strong>{a.reason}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="r-muted">Nothing slipping.</p>
              )}
            </section>

            <section className="rsec">
              <h2 id="r-comment" className="eyebrow">
                <label htmlFor="comment">Comment for my manager</label>
              </h2>
              <textarea
                id="comment"
                className="comment no-print"
                rows={4}
                value={comment}
                placeholder="Anything your manager should know about today"
                onChange={(e) => setComment(e.target.value)}
              />
              <p className="comment-print print-only">{comment.trim() || '—'}</p>
            </section>
          </>
        )}
      </article>
    </div>
  );
}
