import { GapMark } from '../lib/gaps';
import { AttentionFlag } from '../lib/attention';
import { ImportantMark } from '../lib/important';
import { useMemo, useState } from 'react';
import { addSaleLine, deleteDealLine, deleteSale, fetchProducts, restoreSale, updateDeal } from '../data/api';
import type { Priority, ProductRow, Sale, UpdateDealPayload } from '../data/types';
import { ruleCommission } from '../data/types';
import { fmtDate, fmtEur, fmtInt, parseNumber, toInputNumber } from '../lib/format';
import { amsDate, amsLocalToIso, isoToAmsLocal } from '../lib/time';
import { useAsync } from '../lib/useAsync';
import { useRefreshAll } from '../lib/useRefreshAll';
import { useToast } from '../lib/toast';
import { ConfirmDialog } from './ConfirmDialog';
import { ContactLinks } from './Contact';
import { Drawer } from './Drawer';
import { PriorityDot } from './Priority';
import { Empty, ErrorBox } from './ui';

export const saleProducts = (s: Sale) =>
  s.lines.map((l) => `${[l.group, l.tier].filter(Boolean).join(' ')}${l.qty > 1 ? ` ×${l.qty}` : ''}`).join(', ');

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---- Edit sheet ------------------------------------------------------------------------------

interface EditLine {
  key: string;
  /** undefined for a new line (added on save). */
  id?: string;
  tier: string;
  group: string;
  qty: number;
  unitPrice: string;
  /** null = follows the rule (15 % of a year). */
  unitCommission: string | null;
  note: string;
  productId: string | null;
}

function toEditLines(s: Sale): EditLine[] {
  return s.lines.map((l) => {
    const unitPrice = round2(l.price_eur / l.qty);
    const unitCom = round2(l.commission_eur / l.qty);
    return {
      key: l.id,
      id: l.id,
      tier: l.tier,
      group: l.group ?? '',
      qty: l.qty,
      unitPrice: toInputNumber(unitPrice),
      unitCommission: Math.abs(unitCom - ruleCommission(unitPrice)) < 0.01 ? null : toInputNumber(unitCom),
      note: l.note ?? '',
      productId: l.product_id ?? null,
    };
  });
}

const TrashIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function SaleEditor({ sale, onClose, onRemoved }: { sale: Sale; onClose: () => void; onRemoved: (s: Sale) => void }) {
  const catalog = useAsync(() => fetchProducts(true), []);
  const refreshAll = useRefreshAll();
  const original = useMemo(() => toEditLines(sale), [sale]);
  const origDate = isoToAmsLocal(sale.won_at);
  const [lines, setLines] = useState<EditLine[]>(original);
  const [date, setDate] = useState(origDate.date);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmLast, setConfirmLast] = useState<EditLine | null>(null);
  const [removedIds, setRemovedIds] = useState<string[]>([]);

  const unitCom = (l: EditLine) => (l.unitCommission == null ? ruleCommission(parseNumber(l.unitPrice) ?? 0) : parseNumber(l.unitCommission) ?? 0);
  const totals = lines.reduce(
    (t, l) => ({
      units: t.units + l.qty,
      value: t.value + (parseNumber(l.unitPrice) ?? 0) * l.qty,
      commission: t.commission + unitCom(l) * l.qty,
    }),
    { units: 0, value: 0, commission: 0 },
  );

  const set = (key: string, patch: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickCatalog = (key: string, name: string) => {
    const p = catalog.data?.find((x) => `${x.product_group ?? ''} ${x.tier ?? x.name}`.trim() === name || x.name === name);
    if (!p) return set(key, { tier: name, productId: null });
    const price = Number(p.price_eur ?? 0);
    set(key, {
      tier: p.tier || p.name,
      group: p.product_group ?? '',
      productId: p.id,
      unitPrice: toInputNumber(price),
      unitCommission: Math.abs(Number(p.commission_eur) - ruleCommission(price)) < 0.01 ? null : toInputNumber(Number(p.commission_eur)),
    });
  };

  const addFromCatalog = (value: string) => {
    if (!value) return;
    const key = `new-${Date.now()}`;
    if (value === '__new__') {
      setLines((ls) => [...ls, { key, tier: '', group: '', qty: 1, unitPrice: '', unitCommission: null, note: '', productId: null }]);
      return;
    }
    const p = catalog.data?.find((x) => x.id === value);
    if (!p) return;
    const price = Number(p.price_eur ?? 0);
    setLines((ls) => [
      ...ls,
      {
        key,
        tier: p.tier || p.name,
        group: p.product_group ?? '',
        qty: 1,
        unitPrice: toInputNumber(price),
        unitCommission: Math.abs(Number(p.commission_eur) - ruleCommission(price)) < 0.01 ? null : toInputNumber(Number(p.commission_eur)),
        note: '',
        productId: p.id,
      },
    ]);
  };

  const removeLine = async (l: EditLine) => {
    if (!l.id) return setLines((ls) => ls.filter((x) => x.key !== l.key));
    const savedLeft = lines.filter((x) => x.id && x.key !== l.key).length;
    if (savedLeft === 0) return setConfirmLast(l);
    setErr(null);
    const before = lines;
    setLines((ls) => ls.filter((x) => x.key !== l.key)); // optimistic
    try {
      await deleteDealLine(l.id);
      setRemovedIds((r) => [...r, l.id!]);
      refreshAll();
    } catch (e) {
      setLines(before);
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    setErr(null);
    for (const l of lines) {
      if (!l.tier.trim()) return setErr('Every line needs a product name.');
      if (parseNumber(l.unitPrice) == null) return setErr(`Enter a price per month for ${l.tier || 'the new line'}.`);
      if (l.unitCommission != null && parseNumber(l.unitCommission) == null) return setErr(`Enter a commission for ${l.tier}.`);
    }
    if (!date) return setErr('Pick the sale date.');
    const wonAt = date !== origDate.date ? amsLocalToIso(date, origDate.time || '12:00') : null;
    setBusy(true);
    try {
      for (const l of lines) {
        const price = parseNumber(l.unitPrice)!;
        if (!l.id) {
          await addSaleLine(sale, {
            tier: l.tier.trim(),
            group: l.group.trim() || null,
            qty: l.qty,
            unit_price_eur: price,
            unit_commission_eur: l.unitCommission == null ? undefined : parseNumber(l.unitCommission)!,
            product_id: l.productId,
          });
          continue;
        }
        const o = original.find((x) => x.id === l.id)!;
        const p: UpdateDealPayload = { id: l.id };
        if (l.tier.trim() !== o.tier) p.tier = l.tier.trim();
        if (l.group.trim() !== o.group) p.group = l.group.trim() || null;
        if (l.qty !== o.qty) p.qty = l.qty;
        const priceChanged = Math.abs(price - (parseNumber(o.unitPrice) ?? 0)) >= 0.005;
        if (priceChanged) p.unit_price_eur = price;
        const comChanged = l.unitCommission !== o.unitCommission;
        // Overridden commission is sent; "auto" with a new price lets the rule apply.
        if (l.unitCommission != null && (comChanged || priceChanged)) p.unit_commission_eur = parseNumber(l.unitCommission)!;
        if (l.unitCommission == null && comChanged && !priceChanged) p.unit_commission_eur = ruleCommission(price);
        if (l.note.trim() !== o.note) p.note = l.note.trim() || null;
        if (wonAt) p.won_at = wonAt;
        if (Object.keys(p).length > 1) await updateDeal(p);
      }
      refreshAll();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const names = (catalog.data ?? []).map((p: ProductRow) => `${p.product_group ?? ''} ${p.tier ?? p.name}`.trim());
  const groups = [...new Set((catalog.data ?? []).map((p) => p.product_group).filter(Boolean))] as string[];

  return (
    <Drawer labelledBy="sale-edit-title" onClose={onClose} wide>
      {(closeRef) => (
        <div className="sale-editor">
          <div className="drawer-head">
            <div>
              <p className="eyebrow">Edit sale</p>
              <h2 id="sale-edit-title">{sale.lead_name}</h2>
            </div>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose}>
              Close
            </button>
          </div>

          <label className="field field-narrow sale-date">
            <span>Sale date</span>
            <input type="date" value={date} max={amsDate()} onChange={(e) => setDate(e.target.value)} />
          </label>

          <datalist id="sale-products">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <datalist id="sale-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>

          <div className="sale-lines">
            {lines.length === 0 && <p className="muted">No products. Add one below, or remove the sale.</p>}
            {lines.map((l) => {
              const price = parseNumber(l.unitPrice) ?? 0;
              return (
                <fieldset key={l.key} className="sale-line">
                  <legend className="sr-only">{[l.group, l.tier].filter(Boolean).join(' ') || 'New product'}</legend>
                  <label className="field sl-product">
                    <span>Product</span>
                    <input list="sale-products" value={l.tier} placeholder="Pick or type" onChange={(e) => set(l.key, { tier: e.target.value })} onBlur={(e) => pickCatalog(l.key, e.target.value)} />
                  </label>
                  <label className="field sl-group">
                    <span>Group</span>
                    <input list="sale-groups" value={l.group} onChange={(e) => set(l.key, { group: e.target.value })} />
                  </label>
                  <div className="field sl-qty">
                    <span id={`qty-${l.key}`}>Qty</span>
                    <span className="qty" role="group" aria-labelledby={`qty-${l.key}`}>
                      <button type="button" className="qty-btn" onClick={() => set(l.key, { qty: Math.max(1, l.qty - 1) })} disabled={l.qty <= 1} aria-label={`Fewer ${[l.group, l.tier].filter(Boolean).join(' ')}`}>
                        −
                      </button>
                      <span className="num" aria-live="polite">
                        {l.qty}
                      </span>
                      <button type="button" className="qty-btn" onClick={() => set(l.key, { qty: l.qty + 1 })} aria-label={`More ${[l.group, l.tier].filter(Boolean).join(' ')}`}>
                        +
                      </button>
                    </span>
                  </div>
                  <label className="field sl-price">
                    <span>Price / month</span>
                    <input inputMode="decimal" value={l.unitPrice} onChange={(e) => set(l.key, { unitPrice: e.target.value })} />
                  </label>
                  <div className="field sl-com">
                    <label htmlFor={`com-${l.key}`}>Commission / unit</label>
                    <input
                      id={`com-${l.key}`}
                      inputMode="decimal"
                      value={l.unitCommission ?? toInputNumber(ruleCommission(price))}
                      onChange={(e) => set(l.key, { unitCommission: e.target.value })}
                      aria-describedby={`com-hint-${l.key}`}
                    />
                    <span id={`com-hint-${l.key}`} className="sl-hint">
                      {l.unitCommission == null ? (
                        'auto (15 % of a year)'
                      ) : (
                        <button type="button" className="btn-link" onClick={() => set(l.key, { unitCommission: null })}>
                          reset to rule
                        </button>
                      )}
                    </span>
                  </div>
                  <label className="field sl-note">
                    <span>Note</span>
                    <input value={l.note} onChange={(e) => set(l.key, { note: e.target.value })} />
                  </label>
                  <button type="button" className="trash-btn" onClick={() => void removeLine(l)} aria-label={`Remove ${[l.group, l.tier].filter(Boolean).join(' ') || 'this line'}`} title="Remove line">
                    <TrashIcon />
                  </button>
                </fieldset>
              );
            })}
          </div>

          {sale.legacy ? (
            <p className="small muted">This is an older sale with one product. To add more, record a new sale from the deal.</p>
          ) : (
            <label className="field">
              <span>Add product</span>
              <select value="" onChange={(e) => addFromCatalog(e.target.value)} disabled={catalog.loading}>
                <option value="">{catalog.loading ? 'Loading catalog…' : 'Choose from the catalog'}</option>
                {[...new Set((catalog.data ?? []).map((p) => p.product_group || 'Other'))].map((g) => (
                  <optgroup key={g} label={g}>
                    {(catalog.data ?? [])
                      .filter((p) => (p.product_group || 'Other') === g)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.tier || p.name} · {fmtEur(Number(p.price_eur ?? 0), true)}/month
                        </option>
                      ))}
                  </optgroup>
                ))}
                <option value="__new__">+ New product…</option>
              </select>
            </label>
          )}

          <dl className="totals" aria-live="polite">
            <div>
              <dt>Units</dt>
              <dd className="num">{fmtInt(totals.units)}</dd>
            </div>
            <div>
              <dt>Value / month</dt>
              <dd className="num">{fmtEur(totals.value, true)}</dd>
            </div>
            <div>
              <dt>Commission</dt>
              <dd className="num money">{fmtEur(totals.commission, true)}</dd>
            </div>
          </dl>

          {err && <ErrorBox message={err} />}
          <div className="row-gap form-actions">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || lines.length === 0}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-link btn-danger push-right" onClick={() => onRemoved(sale)} disabled={busy}>
              Remove sale…
            </button>
          </div>
          {removedIds.length > 0 && <p className="small muted">{removedIds.length} line(s) removed.</p>}

          {confirmLast && (
            <ConfirmDialog
              title="Remove the last product?"
              confirmLabel="Remove the whole sale"
              onCancel={() => setConfirmLast(null)}
              onConfirm={async () => {
                setConfirmLast(null);
                onRemoved(sale);
              }}
            >
              <p>This removes the whole sale.</p>
            </ConfirmDialog>
          )}
        </div>
      )}
    </Drawer>
  );
}

// ---- Remove + undo -----------------------------------------------------------------------------

/** Confirm, remove (optimistically hidden by the caller), then offer Undo for 10 seconds. */
export function RemoveSaleDialog({ sale, onCancel, onHide, onUnhide }: { sale: Sale; onCancel: () => void; onHide: (s: Sale) => void; onUnhide: (s: Sale) => void }) {
  const [alsoOpp, setAlsoOpp] = useState(false);
  const toast = useToast();
  const refreshAll = useRefreshAll();
  return (
    <ConfirmDialog
      title="Remove this sale?"
      confirmLabel="Remove sale"
      onCancel={onCancel}
      onConfirm={async () => {
        onHide(sale);
        try {
          await deleteSale(sale, !alsoOpp);
        } catch (e) {
          onUnhide(sale);
          throw e;
        }
        onCancel();
        refreshAll();
        toast.show(`Sale to ${sale.lead_name} removed: ${fmtEur(sale.commission_eur, true)} off your earnings.`, {
          action: {
            label: 'Undo',
            run: async () => {
              await restoreSale(sale);
              onUnhide(sale);
              refreshAll();
            },
          },
        });
      }}
    >
      <p>
        Remove the sale to <strong>{sale.lead_name}</strong>? <strong>{fmtEur(sale.commission_eur, true)}</strong> commission comes off your earnings.
      </p>
      <label className="switch">
        <input type="checkbox" checked={alsoOpp} onChange={(e) => setAlsoOpp(e.target.checked)} />
        <span>Also remove the opportunity</span>
      </label>
      <p className="small muted">{alsoOpp ? 'The opportunity and its products are removed too.' : 'Unchecked: the opportunity goes back to Verbal yes (90 %).'}</p>
    </ConfirmDialog>
  );
}

// ---- List ------------------------------------------------------------------------------------------

/** Sales grouped per sale, expandable to their product lines, with Edit and Remove. */
export function SalesList({
  sales,
  showLead = true,
  priorities,
  phones,
  empty,
}: {
  sales: Sale[];
  showLead?: boolean;
  priorities?: Map<string, { priority: Priority | null; phone: string | null }>;
  phones?: boolean;
  empty?: string;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Sale | null>(null);
  const [removing, setRemoving] = useState<Sale | null>(null);
  const shown = sales.filter((s) => !hidden.has(s.sale_id));
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const hide = (s: Sale) => setHidden((h) => new Set(h).add(s.sale_id));
  const unhide = (s: Sale) => setHidden((h) => {
    const n = new Set(h);
    n.delete(s.sale_id);
    return n;
  });

  if (!shown.length) return <Empty>{empty ?? 'No sales yet.'}</Empty>;

  return (
    <>
      <ul className="sales-list">
        {shown.map((s) => {
          const isOpen = open.has(s.sale_id);
          const brief = priorities?.get(s.lead_key);
          return (
            <li key={s.sale_id} className={`sale ${isOpen ? 'is-open' : ''}`}>
              <div className="sale-row">
                <button type="button" className="sale-toggle" aria-expanded={isOpen} aria-controls={`sl-${s.sale_id}`} onClick={() => toggle(s.sale_id)}>
                  <span className="chev" aria-hidden="true">
                    {isOpen ? '▾' : '▸'}
                  </span>
                  <span className="sale-date nowrap">{fmtDate(s.won_at)}</span>
                  {showLead && (
                    <span className="sale-lead">
                      <PriorityDot priority={brief?.priority} />
                      <GapMark leadKey={s.lead_key} />
                      <AttentionFlag leadKey={s.lead_key} />
                      {s.lead_name}
                      <ImportantMark leadKey={s.lead_key} inert />
                    </span>
                  )}
                  <span className="sale-products">{saleProducts(s)}</span>
                  <span className="sale-units num">
                    {fmtInt(s.sales)} {s.sales === 1 ? 'sale' : 'sales'}
                  </span>
                  <span className="sale-com num money">{fmtEur(s.commission_eur, true)}</span>
                </button>
                {phones && <ContactLinks hubspotId={s.hubspot_record_id} name={s.lead_name} phone={brief?.phone} compact />}
                <span className="sale-actions">
                  <button type="button" className="btn btn-small" onClick={() => setEditing(s)}>
                    Edit sale
                  </button>
                  <button type="button" className="btn btn-small btn-ghost btn-danger" onClick={() => setRemoving(s)} aria-label={`Remove sale to ${s.lead_name}`}>
                    Remove
                  </button>
                </span>
              </div>
              {isOpen && (
                <table className="sale-lines-table" id={`sl-${s.sale_id}`}>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col" className="num">Qty</th>
                      <th scope="col" className="num">Value / month</th>
                      <th scope="col" className="num">Commission</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.lines.map((l) => (
                      <tr key={l.id}>
                        <td>{[l.group, l.tier].filter(Boolean).join(' ')}</td>
                        <td className="num">{fmtInt(l.qty)}</td>
                        <td className="num">{fmtEur(l.price_eur, true)}</td>
                        <td className="num">{fmtEur(l.commission_eur, true)}</td>
                        <td className="muted">{l.note ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          );
        })}
      </ul>
      {editing && (
        <SaleEditor
          sale={editing}
          onClose={() => setEditing(null)}
          onRemoved={(s) => {
            setEditing(null);
            setRemoving(s);
          }}
        />
      )}
      {removing && <RemoveSaleDialog sale={removing} onCancel={() => setRemoving(null)} onHide={hide} onUnhide={unhide} />}
    </>
  );
}

export function SalesError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <ErrorBox message={message} onRetry={onRetry} />;
}
