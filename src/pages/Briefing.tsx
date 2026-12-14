import { GapMark } from '../lib/gaps';
import { GapsLine } from '../components/FollowUpCard';
import { overdueFirst, ReminderText, useAttention } from '../lib/attention';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage, setDailyGoals } from '../data/api';
import type { AgendaItem } from '../data/types';
import { OPP_STAGE_LABEL } from '../data/types';
import { BriefRow, GoalRing, StatusMark } from '../components/BriefingParts';
import { ContactLinks } from '../components/Contact';
import { LeadDrawerByKey } from '../components/LeadDrawerByKey';
import { PriorityDot } from '../components/Priority';
import { ErrorBox, Loading } from '../components/ui';
import { useBriefing } from '../lib/briefing';
import { fmtDate, fmtDateTime, fmtEur, fmtInt, fmtLongDate, fmtTime } from '../lib/format';
import { firstName } from '../lib/profile';
import { useSession } from '../lib/session';
import { amsDate, amsHour, greetingFor, isWorkingDay } from '../lib/time';

type Filter = 'all' | 'open' | 'done';

function FocusLine({ focus, onSaved }: { focus: string | null; onSaved: () => void }) {
  const [value, setValue] = useState(focus ?? '');
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => setValue(focus ?? ''), [focus]);
  const save = async () => {
    if (value.trim() === (focus ?? '').trim()) return;
    setStatus('Saving…');
    try {
      await setDailyGoals({ day: amsDate(), focus: value.trim() || null });
      setStatus('Saved');
      onSaved();
    } catch (e) {
      setStatus(errorMessage(e));
    }
  };
  return (
    <div className="focus-line">
      <label htmlFor="focus" className="eyebrow">
        Focus
      </label>
      <input
        id="focus"
        className="focus-input serif"
        value={value}
        maxLength={160}
        placeholder="What would make today a win?"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span className="focus-status" role="status" aria-live="polite">
        {status ?? ''}
      </span>
    </div>
  );
}

function AgendaRow({ a, onOpen }: { a: AgendaItem; onOpen: () => void }) {
  return (
    <li className={`agenda-row ${a.done ? 'is-done' : ''} ${a.status === 'overdue' ? 'is-overdue' : ''}`}>
      <span className="agenda-time num">{fmtTime(a.due_at)}</span>
      <div className="agenda-main">
        <span className="name-line">
        <button type="button" className="brow-name" onClick={onOpen}>
          <PriorityDot priority={a.priority} />
          <GapMark leadKey={a.lead_key} />
          <AttentionFlag leadKey={a.lead_key} />
          {a.lead_name}
        </button>
        <ImportantMark leadKey={a.lead_key} />
        </span>
        <span className="agenda-plan">
          {a.plan_note || a.planned_as || (a.item === 'callback' ? 'Call back' : 'Next step')}
          {a.planned_same_day && <span className="tag-gold">Planned this morning</span>}
        </span>
        {a.result_text && a.done && <span className="agenda-result">{a.result_text}</span>}
      </div>
      <StatusMark item={a} />
      {a.potential_eur ? <span className="brow-money num">{fmtEur(a.potential_eur)}</span> : <span />}
      <ContactLinks hubspotId={a.hubspot_record_id} name={a.lead_name} phone={a.phone} compact />
    </li>
  );
}

export function BriefingPage() {
  const { data: b, error, loading, reload, openModal } = useBriefing();
  const { session } = useSession();
  const [filter, setFilter] = useState<Filter>('all');
  const flagged = overdueFirst(useAttention().list);
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const today = amsDate(now);
  const closeTime = isWorkingDay(today) && (amsHour(now) > 16 || (amsHour(now) === 16 && now.getMinutes() >= 30));
  const open = (key: string, name: string) => setLead({ key, name });

  if (error && !b) {
    return (
      <div className="page prestige-page">
        <ErrorBox message={error} onRetry={reload} />
      </div>
    );
  }
  if (!b) {
    return (
      <div className="page prestige-page">
        <Loading lines={12} label="Loading your briefing" />
      </div>
    );
  }

  const g = b.goals;
  const hasGoals = !!g && [g.calls, g.follow_ups, g.opportunities, g.sales, g.commission_eur].some((v) => v != null && Number(v) > 0);
  const handled = b.agenda.filter((a) => a.done).length;
  const list = b.agenda.filter((a) => (filter === 'all' ? true : filter === 'done' ? a.done : !a.done));

  return (
    <div className="prestige-page">
      {closeTime && (
        <Link to="/close" className="close-banner">
          Ready to close the day? <span aria-hidden="true">→</span>
        </Link>
      )}
      <div className="page prestige">
        <header className="pb-head">
          <p className="eyebrow">{fmtLongDate(b.day)}</p>
          <div className="pb-head-actions">
            <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => openModal(1)}>
              Restart briefing
            </button>
            <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => openModal(2)}>
              Set goals
            </button>
          </div>
          <h1 className="serif pb-title">
            {greetingFor(now)}
            {firstName(session?.user.email) ? `, ${firstName(session?.user.email)}` : ''}
          </h1>
          <FocusLine focus={g?.focus ?? null} onSaved={reload} />
        </header>

        <section className="pb-goals" aria-label="Goals today">
          {hasGoals && g ? (
            <div className="rings">
              {g.calls ? <GoalRing label="Calls" done={b.done.calls} goal={g.calls} /> : null}
              {g.follow_ups ? <GoalRing label="Follow-ups" done={b.done.follow_ups} goal={g.follow_ups} /> : null}
              {g.opportunities ? <GoalRing label="Opportunities" done={b.done.opportunities} goal={g.opportunities} /> : null}
              {g.sales ? <GoalRing label="Sales" done={b.done.sales} goal={g.sales} /> : null}
              {g.commission_eur ? (
                <GoalRing label="Commission" done={b.done.commission_eur} goal={Number(g.commission_eur)} format={(n) => fmtEur(n)} />
              ) : null}
              <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => openModal(2)}>
                Edit goals
              </button>
            </div>
          ) : (
            <div className="no-goals">
              <p>No goals set for today yet.</p>
              <button type="button" className="pbtn pbtn-primary" onClick={() => openModal(2)}>
                Set today's goals
              </button>
            </div>
          )}
        </section>

        <GapsLine />

        <div className="gold-rule" />

        <section className="pb-section" aria-labelledby="agenda-title">
          <div className="pb-section-head">
            <h2 id="agenda-title" className="serif">
              Today's agenda
            </h2>
            <div className="seg-gold" role="radiogroup" aria-label="Show">
              {(['all', 'open', 'done'] as Filter[]).map((f) => (
                <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'All' : f === 'open' ? 'Open' : 'Done'}
                </button>
              ))}
            </div>
          </div>
          {b.agenda.length > 0 && (
            <div className="handled">
              <div className="handled-bar" role="progressbar" aria-valuemin={0} aria-valuemax={b.agenda.length} aria-valuenow={handled} aria-label="Agenda handled">
                <div style={{ width: `${(handled / b.agenda.length) * 100}%` }} />
              </div>
              <span className="num">
                {fmtInt(handled)} of {fmtInt(b.agenda.length)} handled
              </span>
              {loading && <span className="small muted">Refreshing…</span>}
            </div>
          )}
          {b.agenda.length === 0 ? (
            <p className="pb-empty">Nothing on today's agenda: a clean slate.</p>
          ) : list.length === 0 ? (
            <p className="pb-empty">{filter === 'open' ? 'Everything is handled. Well done.' : 'Nothing handled yet.'}</p>
          ) : (
            <ol className="agenda">
              {list.map((a) => (
                <AgendaRow key={`${a.lead_key}-${a.item}-${a.due_at}`} a={a} onOpen={() => open(a.lead_key, a.lead_name)} />
              ))}
            </ol>
          )}
        </section>

        <div className="gold-rule" />

        <section className="pb-section" aria-labelledby="first-title">
          <h2 id="first-title" className="serif">
            Call these first
          </h2>
          {b.call_first.length ? (
            <ul className="blist">
              {b.call_first.map((c) => (
                <BriefRow
                  key={c.lead_key}
                  name={c.lead_name}
                  leadKey={c.lead_key}
                  priority={c.priority}
                  detail={c.reason}
                  meta={c.score10 != null ? `${c.score10}/10` : undefined}
                  potential={c.potential_eur}
                  phone={c.phone}
                  hubspotId={c.hubspot_record_id}
                  onOpen={() => open(c.lead_key, c.lead_name)}
                />
              ))}
            </ul>
          ) : (
            <p className="pb-empty">No one to call first right now.</p>
          )}
        </section>

        <div className="gold-rule" />

        <section className="pb-section" aria-labelledby="money-title">
          <h2 id="money-title" className="serif">
            Money within reach
          </h2>
          <p className="money-line">
            <strong className="num">{fmtInt(b.money.count)}</strong> {b.money.count === 1 ? 'deal' : 'deals'} ·{' '}
            <strong className="num gold">{fmtEur(b.money.weighted_eur)}</strong> weighted ·{' '}
            <span className="num">{fmtEur(b.money.commission_eur)}</span> if all close
          </p>
          {b.money.deals.length ? (
            <ul className="blist">
              {b.money.deals.map((d, i) => (
                <BriefRow
                  key={`${d.lead_name}-${i}`}
                  name={d.lead_name}
                  detail={`${OPP_STAGE_LABEL[d.stage] ?? d.stage} · ${d.probability} %${d.products ? ` · ${d.products}` : ''}`}
                  meta={
                    <>
                      {fmtEur(d.weighted_eur)} weighted
                      {d.next_step ? ` · Next: ${d.next_step}${d.next_step_at ? ` (${fmtDateTime(d.next_step_at)})` : ''}` : ''}
                      {d.expected_close ? ` · close ${fmtDate(d.expected_close)}` : ''}
                    </>
                  }
                  potential={d.commission_eur}
                  phone={d.phone}
                  hubspotId={d.hubspot_record_id}
                  onOpen={() => open(d.lead_key ?? d.lead_name.trim().toLowerCase(), d.lead_name)}
                />
              ))}
            </ul>
          ) : (
            <p className="pb-empty">No open deals this week: set an expected close date on an opportunity.</p>
          )}
        </section>

        <div className="gold-rule" />

        {flagged.length > 0 && (
          <>
            <section className="pb-section" aria-labelledby="flag-title">
              <h2 id="flag-title" className="serif">
                <span className="att-flag" aria-hidden="true">
                  ⚑
                </span>{' '}
                Needs attention
              </h2>
              <ul className="blist">
                {flagged.map((a) => (
                  <BriefRow
                    key={a.lead_key}
                    name={a.lead_name}
                    leadKey={a.lead_key}
                    priority={a.priority}
                    detail={a.remind_at ? <ReminderText iso={a.remind_at} /> : a.reason ?? a.priority_reason ?? 'Flagged in the HubSpot card'}
                    meta={a.remind_at && a.reason ? a.reason : a.last_outcome_text ?? undefined}
                    phone={a.phone}
                    hubspotId={a.hubspot_record_id}
                    onOpen={() => open(a.lead_key, a.lead_name)}
                  />
                ))}
              </ul>
            </section>
            <div className="gold-rule" />
          </>
        )}

        <section className="pb-section" aria-labelledby="att-title">
          <h2 id="att-title" className="serif">
            Needs your attention
          </h2>
          {b.attention.length ? (
            <ul className="blist">
              {b.attention.map((a) => (
                <BriefRow
                  key={a.lead_key}
                  name={a.lead_name}
                  leadKey={a.lead_key}
                  priority={a.priority}
                  detail={a.reason}
                  strongDetail
                  potential={a.potential_eur}
                  phone={a.phone}
                  hubspotId={a.hubspot_record_id}
                  onOpen={() => open(a.lead_key, a.lead_name)}
                />
              ))}
            </ul>
          ) : (
            <p className="pb-empty">Nothing slipping. Nicely done.</p>
          )}
        </section>

        <div className="gold-rule" />

        <section className="pb-section" aria-labelledby="tom-title">
          <h2 id="tom-title" className="serif">
            Tomorrow · {fmtDate(b.next_day)}
          </h2>
          {b.tomorrow.length ? (
            <ul className="blist">
              {b.tomorrow.map((t) => (
                <BriefRow
                  key={`${t.lead_key}-${t.due_at}`}
                  name={t.lead_name}
                  leadKey={t.lead_key}
                  priority={t.priority}
                  detail={`${fmtTime(t.due_at)} · ${t.note || (t.item === 'callback' ? 'Call back' : 'Next step')}`}
                  potential={t.potential_eur}
                  phone={t.phone}
                  hubspotId={t.hubspot_record_id}
                  onOpen={() => open(t.lead_key, t.lead_name)}
                />
              ))}
            </ul>
          ) : (
            <p className="pb-empty">Nothing planned for tomorrow yet.</p>
          )}
        </section>

        <p className="pb-foot">
          Updated {fmtTime(b.generated_at)} · refreshes every minute ·{' '}
          <Link to="/close">Close the day</Link>
        </p>
      </div>

      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} onChanged={reload} />}
    </div>
  );
}
