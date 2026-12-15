import { FormEvent, InputHTMLAttributes, useEffect, useState } from 'react';
import {
  createProduct,
  errorMessage,
  fetchBatches,
  fetchCommissionShare,
  setCommissionPassword,
  fetchGoals,
  fetchProducts,
  saveGoal,
  seedCatalog,
  updateBatchBrand,
  updateProduct,
} from '../data/api';
import { GOAL_METRICS, GOAL_PERIODS } from '../data/types';
import type { CommissionShareState, ProductRow } from '../data/types';
import { useAccount } from '../lib/account';
import { Card, Empty, ErrorBox, Loading } from '../components/ui';
import { useFilters } from '../lib/filters';
import { fmtDate, fmtInt, parseNumber, toInputNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { getProfile, setProfile } from '../lib/profile';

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

function groupBy(products: ProductRow[]): [string, ProductRow[]][] {
  const map = new Map<string, ProductRow[]>();
  for (const p of products) {
    const g = p.product_group || 'Other';
    map.set(g, [...(map.get(g) ?? []), p]);
  }
  return [...map.entries()].map(([g, ps]) => [g, [...ps].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))]);
}

function Products() {
  const products = useAsync(() => fetchProducts(false), []);
  const [group, setGroup] = useState('');
  const [tier, setTier] = useState('');
  const [price, setPrice] = useState('');
  const [commission, setCommission] = useState('');
  const [commissionTouched, setCommissionTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const groups = groupBy(products.data ?? []);

  const onPrice = (v: string) => {
    setPrice(v);
    const n = parseNumber(v);
    // Suggest 1.8 × price until the user types a commission themselves.
    if (!commissionTouched) setCommission(n == null ? '' : toInputNumber(Math.round(n * 1.8 * 100) / 100));
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const p = parseNumber(price);
    const c = parseNumber(commission);
    if (!group.trim() || !tier.trim()) return setErr('Fill in the product group and the tier.');
    if (p == null || p < 0) return setErr('Enter the price as a number, e.g. 49 or 49,50.');
    if (c == null || c < 0) return setErr('Enter the commission as a number.');
    const inGroup = (products.data ?? []).filter((x) => (x.product_group || 'Other') === group.trim());
    setBusy(true);
    setErr(null);
    try {
      await createProduct({
        name: `${group.trim()} ${tier.trim()}`,
        product_group: group.trim(),
        tier: tier.trim(),
        price_eur: p,
        commission_eur: c,
        sort: inGroup.reduce((m, x) => Math.max(m, x.sort), 0) + 10,
      });
      setTier('');
      setPrice('');
      setCommission('');
      setCommissionTouched(false);
      products.reload();
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    setInfo(null);
    try {
      await fn();
      products.reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  /** Swap with the neighbour in the group and renumber the group 10, 20, 30… */
  const move = (list: ProductRow[], index: number, dir: -1 | 1) =>
    run(async () => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + dir, 0, item);
      await Promise.all(
        next.map((p, i) => ((i + 1) * 10 !== p.sort ? updateProduct(p.id, { sort: (i + 1) * 10 }) : Promise.resolve())),
      );
    });

  const seed = () => {
    if (
      !window.confirm(
        'Load the standard catalog? This refreshes the prices and commissions of the standard tiers. Products you added yourself are left alone.',
      )
    )
      return;
    void run(async () => {
      const n = await seedCatalog();
      setInfo(`Standard catalog loaded (${fmtInt(n)} ${n === 1 ? 'product' : 'products'}).`);
    });
  };

  return (
    <Card
      title="Products and commission"
      action={
        <button type="button" className="btn btn-small" onClick={seed}>
          Load standard catalog
        </button>
      }
    >
      <p className="card-intro">
        The catalog used for opportunities and sales. Commission is stored per product; changing it does not change deals
        already recorded.
      </p>
      {info && (
        <p className="ok-text" role="status">
          {info}
        </p>
      )}
      {products.loading && !products.data ? (
        <Loading lines={6} />
      ) : products.error ? (
        <ErrorBox message={products.error} onRetry={products.reload} />
      ) : !products.data?.length ? (
        <Empty>No products yet: load the standard catalog or add your own below.</Empty>
      ) : (
        <table className="settings-table catalog-table">
          <thead>
            <tr>
              <th scope="col">Tier</th>
              <th scope="col">Price (€)</th>
              <th scope="col">Commission (€)</th>
              <th scope="col">Active</th>
              <th scope="col">Order</th>
            </tr>
          </thead>
          {groups.map(([g, list]) => (
            <tbody key={g}>
              <tr className="group-row">
                <th scope="rowgroup" colSpan={5}>
                  {g}
                </th>
              </tr>
              {list.map((p, i) => (
                <tr key={p.id} className={p.active ? '' : 'row-inactive'}>
                  <td>
                    <SaveInput
                      label={`Tier of ${p.name}`}
                      value={p.tier ?? p.name}
                      commit={async (v) => {
                        if (!v.trim()) return 'Tier is required';
                        await updateProduct(p.id, { tier: v.trim() });
                        products.reload();
                      }}
                    />
                  </td>
                  <td>
                    <SaveInput
                      label={`Price of ${p.name}`}
                      inputMode="decimal"
                      className="num"
                      value={toInputNumber(p.price_eur == null ? null : Number(p.price_eur))}
                      commit={async (v) => {
                        const n = parseNumber(v);
                        if (v.trim() && (n == null || n < 0)) return 'Enter a number';
                        await updateProduct(p.id, { price_eur: v.trim() ? n : null });
                        products.reload();
                      }}
                    />
                  </td>
                  <td>
                    <SaveInput
                      label={`Commission of ${p.name}`}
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
                        onChange={(e) => void run(() => updateProduct(p.id, { active: e.target.checked }))}
                      />
                      <span>{p.active ? 'Active' : 'Inactive'}</span>
                    </label>
                  </td>
                  <td>
                    <span className="order-btns">
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        disabled={i === 0}
                        onClick={() => void move(list, i, -1)}
                        aria-label={`Move ${p.name} up`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        disabled={i === list.length - 1}
                        onClick={() => void move(list, i, 1)}
                        aria-label={`Move ${p.name} down`}
                      >
                        ↓
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
      <datalist id="group-suggestions">
        {groups.map(([g]) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <form className="add-row" onSubmit={add}>
        <label className="field">
          <span>Product group</span>
          <input list="group-suggestions" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. Duda" />
        </label>
        <label className="field">
          <span>Tier</span>
          <input value={tier} onChange={(e) => setTier(e.target.value)} placeholder="e.g. Standard" />
        </label>
        <label className="field field-narrow">
          <span>Price (€)</span>
          <input inputMode="decimal" value={price} onChange={(e) => onPrice(e.target.value)} placeholder="0" />
        </label>
        <label className="field field-narrow">
          <span>Commission (€)</span>
          <input
            inputMode="decimal"
            value={commission}
            onChange={(e) => {
              setCommission(e.target.value);
              setCommissionTouched(true);
            }}
            placeholder="1,8 × price"
          />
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
      <p className="card-intro">Set the brand for each batch of leads. Its leads then show under that brand, unless a brand is set on the lead itself: that one wins.</p>
      {batches.loading && !batches.data ? (
        <Loading lines={4} />
      ) : batches.error ? (
        <ErrorBox message={batches.error} onRetry={batches.reload} />
      ) : !batches.data?.length ? (
        <Empty>No batches yet: one is created when you load a lead list in HubSpot.</Empty>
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

function ProfileCard() {
  const { profile, email, setName } = useAccount();
  const [name, setNameValue] = useState(profile?.display_name ?? '');
  const [managerEmail, setManagerEmail] = useState(() => getProfile().managerEmail);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setNameValue(profile?.display_name ?? ''), [profile?.display_name]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      setProfile({ name: '', managerEmail: managerEmail.trim() });
      if ((profile?.display_name ?? '') !== name.trim()) {
        const ok = await setName(name);
        if (!ok) {
          setMsg({ ok: false, text: 'Your profile is not set up yet. Ask the admin to add it.' });
          return;
        }
      }
      setMsg({ ok: true, text: 'Saved' });
      window.setTimeout(() => setMsg(null), 1800);
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="You and your day report">
      <p className="card-intro">
        Your name shows on every page, report and printout, and on the pages you share with your manager. Signed in as <strong>{email}</strong>. The manager
        email is kept in this browser.
      </p>
      <form className="add-row" onSubmit={save}>
        <label className="field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setNameValue(e.target.value)} placeholder="First and last name" autoComplete="name" maxLength={80} />
        </label>
        <label className="field">
          <span>Manager email</span>
          <input type="email" value={managerEmail} onChange={(e) => setManagerEmail(e.target.value)} placeholder="manager@company.com" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </form>
      {msg && (
        <p className={msg.ok ? 'save-ok' : 'error-text'} role="status">
          {msg.text}
        </p>
      )}
    </Card>
  );
}

/** The password that opens your shared pages (Commissions, Daily performance and the rest). Unique per person. */
function SharingCard() {
  const [state, setState] = useState<CommissionShareState | null | undefined>(undefined);
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchCommissionShare().then(setState);
  }, []);
  const link = `${location.origin}${location.pathname}#/commissions`;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (pw1.length < 10) return setMsg({ ok: false, text: 'Use at least 10 characters.' });
    if (pw1 !== pw2) return setMsg({ ok: false, text: "The two passwords don't match." });
    setBusy(true);
    try {
      await setCommissionPassword(pw1, state?.title ?? null);
      setPw1('');
      setPw2('');
      setMsg({ ok: true, text: state ? 'Password changed. The old one no longer works.' : 'Password set. Your shared pages now open with it.' });
      setState(await fetchCommissionShare());
    } catch (err) {
      const text = errorMessage(err);
      setMsg({ ok: false, text: /already in use|another password/i.test(text) ? 'Choose another password: this one is already in use.' : text });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Your sharing password">
      <p className="card-intro">
        Opens your shared pages for your manager: Commissions, Daily performance and the others. The password decides whose report opens, so it must be yours alone.
      </p>
      <p className="share-status">
        {state === undefined
          ? 'Checking…'
          : state
            ? <>Set · sharing is <strong>{state.enabled ? 'on' : 'off'}</strong> · changed {fmtDate(state.updated_at)}</>
            : 'Not set yet: your shared pages open for no one.'}
      </p>
      <form className="add-row" onSubmit={save} noValidate>
        <label className="field">
          <span>{state ? 'New password' : 'Password'}</span>
          <input type="password" autoComplete="new-password" value={pw1} onChange={(e) => setPw1(e.target.value)} placeholder="At least 10 characters" />
        </label>
        <label className="field">
          <span>Repeat</span>
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !pw1 || !pw2}>
          {busy ? 'Saving…' : state ? 'Change password' : 'Set password'}
        </button>
      </form>
      {msg && (
        <p className={msg.ok ? 'save-ok' : 'error-text'} role="status">
          {msg.text}
        </p>
      )}
      <p className="footnote">
        Share link: <a href="#/commissions">{link}</a> · switch sharing on or off on the <a href="#/commissions">Commissions</a> page.
      </p>
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="page">
      <h1 className="page-title">Settings</h1>
      <div className="settings-grid">
        <Goals />
        <ProfileCard />
        <SharingCard />
        <Batches />
        <Products />
      </div>
    </div>
  );
}
