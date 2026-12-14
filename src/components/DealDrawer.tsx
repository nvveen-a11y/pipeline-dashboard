import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { displayBrand } from '../data/types';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, fetchLeadSales, fetchOpportunity, fetchPriorityRow, fetchProducts, recordSale, saveOpportunity } from '../data/api';
import { ContactLinks } from './Contact';
import { SalesList } from './Sales';
import { RemoveOpportunityDialog } from './OpportunityActions';
import { useRefreshAll } from '../lib/useRefreshAll';
import type { OppLine, OppStage, OpportunityWithLines, ProductRow } from '../data/types';
import { OPP_DEFAULT_PROBABILITY, OPP_STAGE_LABEL, OPP_STAGES } from '../data/types';
import { fmtEur } from '../lib/format';
import { amsDate, amsLocalToIso, isoToAmsLocal } from '../lib/time';
import { useAsync } from '../lib/useAsync';
import { Drawer } from './Drawer';
import { Timeline } from './Timeline';
import { ErrorBox, Loading } from './ui';

export interface DealDrawerProps {
  /** Lead name; empty for a brand-new opportunity typed in the drawer. */
  leadName: string;
  brand?: string | null;
  hubspotId?: string | null;
  onClose: () => void;
  /** Called after a save or sale so lists can refresh. */
  onChanged?: () => void;
  /** Shown as "Back to lead" when opened from the lead drawer. */
  onBack?: () => void;
}

interface FormState {
  leadName: string;
  stage: OppStage;
  probability: string;
  expectedClose: string;
  nextStep: string;
  nextStepDate: string;
  nextStepTime: string;
  note: string;
  lostReason: string;
  lines: OppLine[];
}

function toForm(leadName: string, o: OpportunityWithLines | null): FormState {
  const ns = isoToAmsLocal(o?.next_step_at);
  return {
    leadName: o?.lead_name ?? leadName,
    stage: o?.stage ?? 'discussed',
    probability: String(o?.probability ?? OPP_DEFAULT_PROBABILITY.discussed),
    expectedClose: o?.expected_close ?? '',
    nextStep: o?.next_step ?? '',
    nextStepDate: ns.date,
    nextStepTime: ns.time,
    note: o?.note ?? '',
    lostReason: o?.lost_reason ?? '',
    lines: o?.lines ?? [],
  };
}

export const lineLabel = (l: Pick<OppLine, 'group' | 'tier'>) => [l.group, l.tier].filter(Boolean).join(' ');

export function lineTotals(lines: OppLine[], probability: number) {
  const value = lines.reduce((s, l) => s + l.price_eur * l.qty, 0);
  const commission = lines.reduce((s, l) => s + l.commission_eur * l.qty, 0);
  return { value, commission, weighted: (commission * probability) / 100 };
}

function groupProducts(products: ProductRow[]): [string, ProductRow[]][] {
  const map = new Map<string, ProductRow[]>();
  for (const p of products) {
    const g = p.product_group || 'Other';
    map.set(g, [...(map.get(g) ?? []), p]);
  }
  return [...map.entries()];
}

export function DealDrawer({ leadName, brand, hubspotId, onClose, onChanged, onBack }: DealDrawerProps) {
  const [key, setKey] = useState(leadName.trim());
  const opp = useAsync(() => (key ? fetchOpportunity(key) : Promise.resolve(null)), [key]);
  const catalog = useAsync(() => fetchProducts(true), []);
  const leadRow = useAsync(() => (key ? fetchPriorityRow(key.toLowerCase()) : Promise.resolve(null)), [key], { live: true });
  const [form, setForm] = useState<FormState>(() => toForm(leadName, null));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const [wonDate, setWonDate] = useState(amsDate());
  const [timelineKey, setTimelineKey] = useState(0);
  const [removingOpp, setRemovingOpp] = useState(false);
  const closeAfterRemove = useRef(false);
  const refreshAll = useRefreshAll();
  const sales = useAsync(() => (key ? fetchLeadSales(key.toLowerCase()) : Promise.resolve([])), [key], { live: true });

  useEffect(() => {
    if (!opp.loading) setForm(toForm(leadName, opp.data ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opp.data, opp.loading]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setMsg(null);
  };

  const changeStage = (stage: OppStage) =>
    setForm((f) => ({
      ...f,
      stage,
      // Move the probability along unless the user had set a custom one.
      probability:
        Number(f.probability) === OPP_DEFAULT_PROBABILITY[f.stage] ? String(OPP_DEFAULT_PROBABILITY[stage]) : f.probability,
    }));

  const probability = Math.min(100, Math.max(0, Number(form.probability) || 0));
  const totals = useMemo(() => lineTotals(form.lines, probability), [form.lines, probability]);
  const existing = opp.data ?? null;
  const isNew = !existing;
  const leadKey = form.leadName.trim().toLowerCase();
  const effBrand = existing?.brand ?? brand ?? null;
  const effHubspot = existing?.hubspot_record_id ?? hubspotId ?? null;

  const addProduct = (id: string) => {
    const p = catalog.data?.find((x) => x.id === id);
    if (!p) return;
    setForm((f) => {
      const i = f.lines.findIndex((l) => l.product_id === p.id);
      if (i >= 0) return { ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)) };
      return {
        ...f,
        lines: [
          ...f.lines,
          {
            product_id: p.id,
            group: p.product_group,
            tier: p.tier || p.name,
            qty: 1,
            price_eur: Number(p.price_eur ?? 0),
            commission_eur: Number(p.commission_eur ?? 0),
          },
        ],
      };
    });
  };

  const setQty = (i: number, qty: number) =>
    setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, qty: Math.max(1, qty) } : l)) }));
  const removeLine = (i: number) => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }));

  const common = () => ({
    lead_name: form.leadName.trim(),
    hubspot_record_id: effHubspot,
    brand: effBrand,
    expected_close: form.expectedClose || null,
    next_step: form.nextStep.trim() || null,
    next_step_at: form.nextStepDate ? amsLocalToIso(form.nextStepDate, form.nextStepTime || '09:00') : null,
    note: form.note.trim() || null,
  });

  const validate = (): string | null => {
    if (!form.leadName.trim()) return 'Enter the lead name.';
    const p = Number(form.probability);
    if (!Number.isFinite(p) || p < 0 || p > 100) return 'Probability is a number from 0 to 100.';
    return null;
  };

  const afterWrite = async (text: string) => {
    setMsg(text);
    setKey(form.leadName.trim());
    opp.reload();
    setTimelineKey((k) => k + 1);
    onChanged?.();
    refreshAll();
  };

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const problem = validate();
    if (problem) return setErr(problem);
    setBusy(true);
    setErr(null);
    try {
      await saveOpportunity({
        ...common(),
        stage: form.stage,
        probability,
        lost_reason: form.stage === 'lost' ? form.lostReason.trim() || null : null,
        lines: form.lines,
      });
      await afterWrite('Saved.');
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  const sell = async () => {
    setBusy(true);
    setErr(null);
    try {
      const wonAt = wonDate === amsDate() ? new Date().toISOString() : amsLocalToIso(wonDate, '12:00');
      const n = await recordSale({ ...common(), lost_reason: null, won_at: wonAt, lines: form.lines });
      setSelling(false);
      await afterWrite(n > 0 ? `Sale recorded: ${n} ${n === 1 ? 'deal' : 'deals'}.` : 'This sale was already recorded.');
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  };


  return (
    <Drawer labelledBy="deal-title" onClose={onClose} wide>
      {(closeRef) => (
        <>
          <div className="drawer-head">
            <div>
              <p className="eyebrow">{isNew ? 'New opportunity' : 'Opportunity'}</p>
              <h2 id="deal-title">
                <GapMark leadKey={leadKey} />
                <AttentionFlag leadKey={leadKey} />
                {form.leadName || 'New opportunity'}
                <ImportantMark leadKey={leadKey} />
              </h2>
              <div className="drawer-meta">
                {effBrand && <span>{displayBrand(effBrand)}</span>}
              </div>
              {form.leadName.trim() && (
                <div className="drawer-contact">
                  <ContactLinks
                    hubspotId={effHubspot ?? leadRow.data?.hubspot_record_id}
                    website={leadRow.data?.website}
                    name={form.leadName}
                    phone={leadRow.data?.phone}
                  />
                </div>
              )}
            </div>
            <div className="row-gap">
              {onBack && (
                <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
                  Back to lead
                </button>
              )}
              <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close deal">
                Close
              </button>
            </div>
          </div>

          {opp.loading && !opp.data && key ? (
            <Loading lines={8} />
          ) : opp.error ? (
            <ErrorBox message={opp.error} onRetry={opp.reload} />
          ) : (
            <form className="deal-form" onSubmit={save}>
              {!leadName.trim() && isNew && (
                <label className="field">
                  <span>Lead name</span>
                  <input value={form.leadName} onChange={(e) => set('leadName', e.target.value)} required autoFocus />
                </label>
              )}

              <div className="form-row">
                <label className="field">
                  <span>Stage</span>
                  <select value={form.stage} onChange={(e) => changeStage(e.target.value as OppStage)}>
                    {OPP_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {OPP_STAGE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field field-narrow">
                  <span>Probability (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={form.probability}
                    onChange={(e) => set('probability', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Expected close</span>
                  <input type="date" value={form.expectedClose} onChange={(e) => set('expectedClose', e.target.value)} />
                </label>
              </div>

              <fieldset className="lines">
                <legend>Products</legend>
                {form.lines.length === 0 ? (
                  <p className="muted small">No products yet. Add them from the catalog below.</p>
                ) : (
                  <table className="lines-table">
                    <thead>
                      <tr>
                        <th scope="col">Product</th>
                        <th scope="col" className="num">Qty</th>
                        <th scope="col" className="num">Value</th>
                        <th scope="col" className="num">Commission</th>
                        <th scope="col">
                          <span className="sr-only">Remove</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, i) => (
                        <tr key={`${l.product_id ?? l.tier}-${i}`}>
                          <td>{lineLabel(l)}</td>
                          <td className="num">
                            <span className="qty">
                              <button
                                type="button"
                                className="qty-btn"
                                onClick={() => setQty(i, l.qty - 1)}
                                disabled={l.qty <= 1}
                                aria-label={`Fewer ${lineLabel(l)}`}
                              >
                                −
                              </button>
                              <span className="num" aria-live="polite">{l.qty}</span>
                              <button
                                type="button"
                                className="qty-btn"
                                onClick={() => setQty(i, l.qty + 1)}
                                aria-label={`More ${lineLabel(l)}`}
                              >
                                +
                              </button>
                            </span>
                          </td>
                          <td className="num">{fmtEur(l.price_eur * l.qty, true)}</td>
                          <td className="num">{fmtEur(l.commission_eur * l.qty, true)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-link btn-danger"
                              onClick={() => removeLine(i)}
                              aria-label={`Remove ${lineLabel(l)}`}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {catalog.error ? (
                  <ErrorBox message={catalog.error} onRetry={catalog.reload} />
                ) : (
                  <label className="field">
                    <span>Add product</span>
                    <select value="" onChange={(e) => addProduct(e.target.value)} disabled={!catalog.data?.length}>
                      <option value="">
                        {catalog.loading
                          ? 'Loading catalog…'
                          : catalog.data?.length
                            ? 'Choose from the catalog'
                            : 'Catalog is empty: load it under Settings'}
                      </option>
                      {groupProducts(catalog.data ?? []).map(([g, ps]) => (
                        <optgroup key={g} label={g}>
                          {ps.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.tier || p.name} · {fmtEur(Number(p.price_eur ?? 0), true)} · commission{' '}
                              {fmtEur(Number(p.commission_eur), true)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                )}
                <dl className="totals" aria-live="polite">
                  <div>
                    <dt>Value</dt>
                    <dd className="num">{fmtEur(totals.value, true)}</dd>
                  </div>
                  <div>
                    <dt>Commission</dt>
                    <dd className="num money">{fmtEur(totals.commission, true)}</dd>
                  </div>
                  <div>
                    <dt>Weighted ({probability} %)</dt>
                    <dd className="num">{fmtEur(totals.weighted, true)}</dd>
                  </div>
                </dl>
              </fieldset>

              <div className="form-row">
                <label className="field field-grow">
                  <span>Next step</span>
                  <input value={form.nextStep} onChange={(e) => set('nextStep', e.target.value)} placeholder="e.g. Send proposal" />
                </label>
                <label className="field">
                  <span>Date</span>
                  <input type="date" value={form.nextStepDate} onChange={(e) => set('nextStepDate', e.target.value)} />
                </label>
                <label className="field field-narrow">
                  <span>Time</span>
                  <input type="time" value={form.nextStepTime} onChange={(e) => set('nextStepTime', e.target.value)} />
                </label>
              </div>

              <label className="field">
                <span>Notes</span>
                <textarea rows={3} value={form.note} onChange={(e) => set('note', e.target.value)} />
              </label>

              {form.stage === 'lost' && (
                <label className="field">
                  <span>Lost reason</span>
                  <input value={form.lostReason} onChange={(e) => set('lostReason', e.target.value)} />
                </label>
              )}

              {err && <ErrorBox message={err} />}
              {msg && (
                <p className="ok-text" role="status">
                  {msg}
                </p>
              )}

              {selling ? (
                <div className="confirm-box" role="group" aria-labelledby="sell-title">
                  <h3 id="sell-title">Mark as sold</h3>
                  {form.lines.length === 0 ? (
                    <p className="muted">Add at least one product first: a sale is recorded per product line.</p>
                  ) : (
                    <>
                      <ul className="plain-list">
                        {form.lines.map((l, i) => (
                          <li key={i}>
                            {lineLabel(l)}
                            {l.qty > 1 ? ` ×${l.qty}` : ''} <span className="muted">· {fmtEur(l.commission_eur * l.qty, true)}</span>
                          </li>
                        ))}
                      </ul>
                      <p>
                        Commission <strong className="money">{fmtEur(totals.commission, true)}</strong>
                      </p>
                      <label className="field field-narrow">
                        <span>Won on</span>
                        <input type="date" value={wonDate} max={amsDate()} onChange={(e) => setWonDate(e.target.value)} />
                      </label>
                    </>
                  )}
                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void sell()}
                      disabled={busy || !form.lines.length || !wonDate || !form.leadName.trim()}
                    >
                      {busy ? 'Recording…' : 'Confirm sale'}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setSelling(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="row-gap form-actions">
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setErr(validate());
                      setSelling(true);
                    }}
                    disabled={busy || existing?.stage === 'won'}
                  >
                    Mark as sold…
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={onClose}>
                    Close
                  </button>
                  {existing && (
                    <button type="button" className="btn btn-link btn-danger push-right" onClick={() => setRemovingOpp(true)} disabled={busy}>
                      Remove opportunity…
                    </button>
                  )}
                </div>
              )}
            </form>
          )}

          {removingOpp && existing && (
            <RemoveOpportunityDialog
              leadName={existing.lead_name}
              onCancel={() => {
                setRemovingOpp(false);
                if (closeAfterRemove.current) onClose();
              }}
              onRemoved={() => (closeAfterRemove.current = true)}
              onFailed={() => (closeAfterRemove.current = false)}
              onRestored={() => opp.reload()}
            />
          )}

          {(sales.data?.length ?? 0) > 0 && (
            <section className="drawer-section">
              <h3>Sold</h3>
              <SalesList sales={sales.data ?? []} showLead={false} />
            </section>
          )}

          {leadKey && (
            <section className="drawer-section">
              <h3>Timeline</h3>
              <Timeline leadKey={leadKey} reloadKey={timelineKey} />
            </section>
          )}
        </>
      )}
    </Drawer>
  );
}
