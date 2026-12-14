import { GapsLine } from './FollowUpCard';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorMessage, fetchTodayGoals, setDailyGoals } from '../data/api';
import type { Briefing, DailyGoals } from '../data/types';
import { OPP_STAGE_LABEL } from '../data/types';
import { useBriefing } from '../lib/briefing';
import { fmtEur, fmtInt, fmtLongDate, fmtTime, parseNumber, toInputNumber } from '../lib/format';
import { firstName } from '../lib/profile';
import { useSession } from '../lib/session';
import { amsDate, greetingFor } from '../lib/time';
import { PriorityDot } from './Priority';
import { ErrorBox, Loading } from './ui';


function goalsLine(g: DailyGoals): string {
  const parts = [
    g.calls ? `${fmtInt(g.calls)} calls` : '',
    g.follow_ups ? `${fmtInt(g.follow_ups)} follow-ups` : '',
    g.opportunities ? `${fmtInt(g.opportunities)} opportunities` : '',
    g.sales ? `${fmtInt(g.sales)} sales` : '',
    g.commission_eur ? fmtEur(Number(g.commission_eur)) : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="ptile">
      <span className="eyebrow">{label}</span>
      <span className="ptile-num num">{value}</span>
      {sub && <span className="ptile-sub">{sub}</span>}
    </div>
  );
}

function Step1({ b, onGoals, onFull, onGaps }: { b: Briefing; onGoals: () => void; onFull: () => void; onGaps: () => void }) {
  const plannedMorning = b.agenda.filter((a) => a.planned_same_day).length;
  const lists: { title: string; rows: { key: string; name: string; prio?: Briefing['call_first'][number]['priority']; text: string; eur?: number | null }[] }[] = [
    {
      title: "On today's agenda",
      rows: b.agenda.slice(0, 4).map((a) => ({ key: `a${a.lead_key}${a.due_at}`, name: a.lead_name, prio: a.priority, text: `${fmtTime(a.due_at)} · ${a.plan_note || a.planned_as || (a.item === 'callback' ? 'Call back' : 'Next step')}`, eur: a.potential_eur })),
    },
    { title: 'Call these first', rows: b.call_first.slice(0, 4).map((c) => ({ key: `c${c.lead_key}`, name: c.lead_name, prio: c.priority, text: c.reason, eur: c.potential_eur })) },
    { title: 'Money within reach', rows: b.money.deals.slice(0, 4).map((d, i) => ({ key: `m${i}${d.lead_name}`, name: d.lead_name, text: `${OPP_STAGE_LABEL[d.stage] ?? d.stage} · ${d.probability} %${d.products ? ` · ${d.products}` : ''}`, eur: d.weighted_eur })) },
    { title: 'Needs your attention', rows: b.attention.slice(0, 4).map((a) => ({ key: `n${a.lead_key}`, name: a.lead_name, prio: a.priority, text: a.reason, eur: a.potential_eur })) },
  ];
  return (
    <>
      <div className="ptiles">
        <Tile label="On today's agenda" value={fmtInt(b.agenda.length)} sub={`${fmtInt(plannedMorning)} planned this morning`} />
        <Tile label="Call these first" value={fmtInt(b.call_first.length)} />
        <Tile label="Money within reach" value={fmtEur(b.money.weighted_eur)} sub={`${fmtEur(b.money.commission_eur)} if all close`} />
        <Tile label="Needs your attention" value={fmtInt(b.attention.length)} />
      </div>
      <GapsLine onNavigate={onGaps} />
      <div className="plists">
        {lists.map((l) => (
          <section key={l.title}>
            <h3 className="eyebrow">{l.title}</h3>
            {l.rows.length ? (
              <ul>
                {l.rows.map((r) => (
                  <li key={r.key}>
                    <span className="pl-name">
                      <PriorityDot priority={r.prio} />
                      {r.name}
                    </span>
                    <span className="pl-text">{r.text}</span>
                    {r.eur ? <span className="pl-eur num">{fmtEur(r.eur)}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pl-empty">Nothing here today.</p>
            )}
          </section>
        ))}
      </div>
      {b.goals && goalsLine(b.goals) && (
        <p className="pgoals">
          <span className="eyebrow">Today's goals</span> {goalsLine(b.goals)}
        </p>
      )}
      <div className="pactions">
        <button type="button" className="pbtn pbtn-primary" onClick={onGoals}>
          Set today's goals →
        </button>
        <button type="button" className="pbtn pbtn-ghost" onClick={onFull}>
          Open the full briefing
        </button>
      </div>
    </>
  );
}

function Step2({ b, onDone, onSkip, onCleared }: { b: Briefing | undefined; onDone: () => void; onSkip: () => void; onCleared: () => void }) {
  const [goals, setGoals] = useState<DailyGoals | null | undefined>(undefined);
  const [form, setForm] = useState({ calls: '', follow_ups: '', opportunities: '', sales: '', commission_eur: '', focus: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Always re-read: the HubSpot card can change today's goals too. Fill the form once,
  // when the step opens (not on every 60-second briefing refresh).
  const filled = useRef(false);
  const suggestedReady = !!b;
  useEffect(() => {
    if (filled.current || !suggestedReady) return;
    filled.current = true;
    fetchTodayGoals().then(
      (g) => {
        setGoals(g);
        const s = b?.suggested_goals;
        const pick = (k: 'calls' | 'follow_ups' | 'opportunities' | 'sales') => String(g?.[k] ?? s?.[k] ?? '');
        setForm({
          calls: pick('calls'),
          follow_ups: pick('follow_ups'),
          opportunities: pick('opportunities'),
          sales: pick('sales'),
          commission_eur: g?.commission_eur != null ? toInputNumber(Number(g.commission_eur)) : '',
          focus: g?.focus ?? '',
        });
      },
      (e) => {
        setErr(errorMessage(e));
        setGoals(null);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedReady]);

  const hasGoals = !!goals && [goals.calls, goals.follow_ups, goals.opportunities, goals.sales].some((v) => v != null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const int = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v))));
    const nums = { calls: int(form.calls), follow_ups: int(form.follow_ups), opportunities: int(form.opportunities), sales: int(form.sales) };
    if (Object.values(nums).some((v) => v != null && Number.isNaN(v))) return setErr('Goals are whole numbers.');
    const commission = form.commission_eur.trim() ? parseNumber(form.commission_eur) : null;
    if (form.commission_eur.trim() && (commission == null || commission < 0)) return setErr('Enter the commission as a number.');
    setBusy(true);
    setErr(null);
    try {
      await setDailyGoals({ day: amsDate(), ...nums, commission_eur: commission, focus: form.focus.trim() || null });
      onDone();
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setErr(null);
    try {
      await setDailyGoals({ day: amsDate(), calls: null, follow_ups: null, opportunities: null, sales: null, commission_eur: null, focus: '' });
      onCleared();
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };

  if (goals === undefined && !err) return <Loading lines={5} />;

  const field = (k: 'calls' | 'follow_ups' | 'opportunities' | 'sales', label: string) => (
    <label className="pfield">
      <span className="eyebrow">{label}</span>
      <input type="number" min={0} step={1} inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );

  return (
    <form onSubmit={save} className="pgoals-form">
      <p className="psub">{hasGoals ? 'Your goals for today — adjust them' : 'Suggested from your last 10 working days'}</p>
      <div className="pfields">
        {field('calls', 'Calls')}
        {field('follow_ups', 'Follow-ups')}
        {field('opportunities', 'Opportunities')}
        {field('sales', 'Sales')}
        <label className="pfield">
          <span className="eyebrow">Commission € (optional)</span>
          <input inputMode="decimal" value={form.commission_eur} onChange={(e) => setForm({ ...form, commission_eur: e.target.value })} />
        </label>
      </div>
      <label className="pfield pfield-wide">
        <span className="eyebrow">Focus</span>
        <input value={form.focus} maxLength={160} placeholder="What would make today a win?" onChange={(e) => setForm({ ...form, focus: e.target.value })} />
      </label>
      {err && <ErrorBox message={err} />}
      <div className="pactions">
        <button type="submit" className="pbtn pbtn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save goals'}
        </button>
        <button type="button" className="pbtn pbtn-ghost" onClick={onSkip}>
          Skip for today
        </button>
        {hasGoals && (
          <button type="button" className="plink push-right" onClick={() => void clear()} disabled={busy}>
            Clear today's goals
          </button>
        )}
      </div>
    </form>
  );
}

/** Morning pop-up: step 1 briefing, step 2 goals. Esc closes; Tab stays inside. */
export function BriefingModal() {
  const { data, error, reload, modalStep, openModal, closeModal } = useBriefing();
  const { session } = useSession();
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);
  const [confirmation, setConfirmation] = useState(false);

  useEffect(() => {
    if (!modalStep) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onEsc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && closeModal();
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('keydown', onEsc);
      previous?.focus?.();
    };
  }, [modalStep, closeModal]);

  useEffect(() => {
    if (!confirmation) return;
    const t = window.setTimeout(() => {
      setConfirmation(false);
      closeModal();
    }, 2200);
    return () => window.clearTimeout(t);
  }, [confirmation, closeModal]);

  if (!modalStep) return null;

  const trap = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, a[href]');
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) {
      e.preventDefault();
      f[f.length - 1].focus();
    } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
      e.preventDefault();
      f[0].focus();
    }
  };

  return (
    <div className="pmodal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="pmodal prestige" role="dialog" aria-modal="true" aria-labelledby="pmodal-title" ref={panel} tabIndex={-1} onKeyDown={trap}>
        <header className="pmodal-head">
          <div>
            <p className="eyebrow">{fmtLongDate(amsDate())}</p>
            <h2 id="pmodal-title" className="serif">
              {modalStep === 1 ? `${greetingFor()}${firstName(session?.user.email) ? `, ${firstName(session?.user.email)}` : ''}` : "Today's goals"}
            </h2>
          </div>
          <button type="button" className="pclose" onClick={closeModal} aria-label="Close">
            ×
          </button>
        </header>
        <div className="gold-rule" />
        {confirmation ? (
          <p className="pconfirm serif" role="status">
            Your goals are live in your HubSpot card.
          </p>
        ) : modalStep === 1 ? (
          error && !data ? (
            <ErrorBox message={error} onRetry={reload} />
          ) : !data ? (
            <Loading lines={8} />
          ) : (
            <Step1
              b={data}
              onGoals={() => openModal(2)}
              onFull={() => {
                closeModal();
                navigate('/briefing');
              }}
              onGaps={closeModal}
            />
          )
        ) : (
          <Step2
            b={data}
            onDone={() => {
              reload();
              setConfirmation(true);
            }}
            onSkip={closeModal}
            onCleared={() => {
              reload();
              closeModal();
            }}
          />
        )}
      </div>
    </div>
  );
}
