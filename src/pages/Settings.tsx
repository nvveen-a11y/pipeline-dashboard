import { FormEvent, InputHTMLAttributes, useEffect, useState } from 'react';
import {
  createProduct,
  errorMessage,
  fetchBatches,
  fetchGoals,
  fetchProducts,
  saveGoal,
  updateBatchBrand,
  updateProduct,
} from '../data/api';
import { GOAL_METRICS, GOAL_PERIODS } from '../data/types';
import { Card, Empty, ErrorBox, Loading } from '../components/ui';
import { useFilters } from '../lib/filters';
import { fmtDate, fmtInt, parseNumber, toInputNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Input that saves on blur / Enter when its value changed.
 * `commit` returns an error string to reject the value, or throws on a save error.
 */
function SaveInput({
  value,
  commit,
  label,
  ...rest
}: {
  value: string;
  commit: (v: string) => Promise<string | void>;
  label: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value);
  const [state, setState] = useState<SaveState>('idle');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => setDraft(value), [value]);

  const save = async () => {
    if (draft.trim() === value.trim()) return;
    setState('saving');
    setMsg(null);
    try {
      const problem = await commit(draft);
      if (problem) {
        setState('error');
        setMsg(problem);
        return;
      }
      setState('saved');
      window.setTimeout(() => setState((s) => (s === 'saved' ? 'idle' : s)), 1500);
    } catch (e) {
      setState('error');
      setMsg(errorMessage(e));
    }
  };

  return (
    <span className={`save-input save-${state}`}>
      <input
        {...rest}
        aria-label={label}
        aria-invalid={state === 'error'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(value);
        }}
      />
      <span className="save-status" role="status" aria-live="polite">
        {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? msg : ''}
      </span>
    </span>
  );
}

function Goals() {
  const goals = useAsync(fetchGoals, []);
  const get = (p: string, m: string) => goals.data?.find((g) => g.period === p && g.metric === m);
  return (
    <Card title="Goals">
      <p className="card-intro">Targets per day, week and month. Leave a cell empty for no goal. Saved as you leave the cell.</p>
      {goals.loading && !goals.data ? (
        <Loading lines={6} />
      ) : goals.error ? (
        <ErrorBox message={goals.error} onRetry={goals.reload} />
      ) : (
        <table className="settings-table goals-table">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              {GOAL_PERIODS.map((p) => (
                <th key={p.key} scope="col">
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GOAL_METRICS.map((m) => (
              <tr key={m.key}>
                <th scope="row">{m.label}</th>
                {GOAL_PERIODS.map((p) => {
                  const g = get(p.key, m.key);
                  return (
                    <td key={p.key}>
                      <SaveInput
                        label={`${m.label} goal per ${p.label.toLowerCase()}`}
                        inputMode="decimal"
                        className="num"
                        placeholder="–"
                        value={g ? toInputNumber(Number(g.target)) : ''}
                        commit={async (v) => {
                          const n = parseNumber(v);
                          if (v.trim() && (n == null || n < 0)) return 'Enter a number';
                          await saveGoal(p.key, m.key, v.trim() ? n : null);
                          goals.reload();
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Products() {
  const products = useAsync(() => fetchProducts(false), []);
  const [name, setName] = useState('');
  const [commission, setCommission] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const n = parseNumber(commission);
    if (!name.trim()) return setErr('Give the product a name.');
    if (n == null || n < 0) return setErr('Enter the commission as a number, e.g. 150 or 150,50.');
    setBusy(true);
    setErr(null);
    try {
      await createProduct(name.trim(), n);
      setName('');
      setCommission('');
      products.reload();
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (id: string, active: boolean) => {
    setErr(null);
    try {
      await updateProduct(id, { active });
      products.reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <Card title="Products and commission">
      {products.loading && !products.data ? (
        <Loading lines={4} />
      ) : products.error ? (
        <ErrorBox message={products.error} onRetry={products.reload} />
      ) : !products.data?.length ? (
        <Empty>No products yet: add the first one below so you can mark leads as won.</Empty>
      ) : (
        <table className="settings-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Commission (€)</th>
              <th scope="col">Active</th>
            </tr>
          </thead>
          <tbody>
            {products.data.map((p) => (
              <tr key={p.id} className={p.active ? '' : 'row-inactive'}>
                <td>
                  <SaveInput
                    label="Product name"
                    value={p.name}
                    commit={async (v) => {
                      if (!v.trim()) return 'Name is required';
                      await updateProduct(p.id, { name: v.trim() });
                      products.reload();
                    }}
                  />
                </td>
                <td>
                  <SaveInput
                    label={`Commission for ${p.name}`}
                    inputMode="decimal"
                    className="num"
                    value={toInputNumber(Number(p.commission_eur))}
                    commit={async (v) => {
                      const n = parseNumber(v);
                      if (n == null || n < 0) return 'Enter a number';
                      await updateProduct(p.id, { commission_eur: n });
                      products.reload();
                    }}
                  />
                </td>
                <td>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={p.active}
                      onChange={(e) => void toggle(p.id, e.target.checked)}
                    />
                    <span>{p.active ? 'Active' : 'Inactive'}</span>
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="add-row" onSubmit={add}>
        <label className="field">
          <span>New product</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Website basic" />
        </label>
        <label className="field field-narrow">
          <span>Commission (€)</span>
          <input inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} placeholder="0" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add product'}
        </button>
      </form>
      {err && <ErrorBox message={err} />}
    </Card>
  );
}

function Batches() {
  const batches = useAsync(fetchBatches, []);
  const { brands } = useFilters();
  const suggestions = [...new Set([...brands, ...(batches.data ?? []).map((b) => b.brand ?? '').filter(Boolean)])].sort();

  return (
    <Card title="Batches">
      <p className="card-intro">Set the brand for each batch of leads. Its leads then show under that brand.</p>
      {batches.loading && !batches.data ? (
        <Loading lines={4} />
      ) : batches.error ? (
        <ErrorBox message={batches.error} onRetry={batches.reload} />
      ) : !batches.data?.length ? (
        <Empty>No batches yet: the browser scripts create one when you load a lead list.</Empty>
      ) : (
        <>
          <datalist id="brand-suggestions">
            {suggestions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <table className="settings-table">
            <thead>
              <tr>
                <th scope="col">Batch</th>
                <th scope="col">Loaded</th>
                <th scope="col" className="num">Leads</th>
                <th scope="col">Brand</th>
              </tr>
            </thead>
            <tbody>
              {batches.data.map((b) => (
                <tr key={b.name}>
                  <th scope="row" className="cell-name">{b.name}</th>
                  <td className="num">{fmtDate(b.loaded_at)}</td>
                  <td className="num">{fmtInt(b.lead_count)}</td>
                  <td>
                    <SaveInput
                      label={`Brand for batch ${b.name}`}
                      list="brand-suggestions"
                      placeholder="No brand"
                      value={b.brand ?? ''}
                      commit={async (v) => {
                        await updateBatchBrand(b.name, v.trim() || null);
                        batches.reload();
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="page">
      <h1 className="page-title">Settings</h1>
      <div className="settings-grid">
        <Goals />
        <Products />
        <Batches />
      </div>
    </div>
  );
}
