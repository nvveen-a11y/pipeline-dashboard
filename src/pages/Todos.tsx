import { useCallback, useEffect, useMemo, useState } from 'react';
import { errorMessage, fetchSharedTodos, setTodoListSharing } from '../data/api';
import type { ShareError, SharedTodos, TodoItem, TodoList } from '../data/types';
import { TODO_CATEGORIES, todoColor } from '../data/types';
import { Empty, Loading } from '../components/ui';
import { ManagerTabs } from '../components/ManagerTabs';
import { useAccount } from '../lib/account';
import { amsDate } from '../lib/time';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const ams = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
const monthOf = (iso: string) => ams(iso).slice(0, 7) + '-01';
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short' });
const SHOW = 15;

const TAGS: Record<string, { label: string; cls: string }> = {
  today: { label: 'Today', cls: 'td-tag-today' },
  urgent: { label: 'Urgent', cls: 'td-tag-urgent' },
  follow_up: { label: 'Follow up', cls: 'td-tag-follow' },
  'follow up': { label: 'Follow up', cls: 'td-tag-follow' },
  followup: { label: 'Follow up', cls: 'td-tag-follow' },
};
const tagOf = (t: string | null) => (t ? TAGS[t.trim().toLowerCase()] ?? { label: t, cls: '' } : null);
const catName = (c: string | null) => (c && c.trim() ? c : 'Other');

function Item({ it, done }: { it: TodoItem; done?: boolean }) {
  const tag = tagOf(it.tag);
  return (
    <li className={`td-item ${done ? 'is-done' : ''}`}>
      <span className="td-dot" style={{ background: todoColor(catName(it.category)) }} title={catName(it.category)} aria-hidden="true" />
      <div className="td-item-main">
        <span className="td-text">{it.text}</span>
        <span className="td-meta">
          {tag && <span className={`td-tag ${tag.cls}`}>{tag.label}</span>}
          {it.lead && <span className="td-lead">{it.lead}</span>}
          <span className="td-cat">{catName(it.category)}</span>
          <span className="td-when num">{done && it.done ? `done ${dayFmt.format(new Date(it.done))}` : `added ${dayFmt.format(new Date(it.added))}`}</span>
        </span>
      </div>
    </li>
  );
}

function ListCard({
  list,
  month,
  category,
  owner,
  onShare,
}: {
  list: TodoList;
  month: string;
  category: string | null;
  owner: boolean;
  onShare?: (visible: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const match = (it: TodoItem) => !category || catName(it.category) === category;
  const open = list.open.filter(match);
  const finished = list.finished
    .filter((it) => it.done && monthOf(it.done) === month && match(it))
    .sort((a, b) => (b.done ?? '').localeCompare(a.done ?? ''));
  const shownFinished = all ? finished : finished.slice(0, SHOW);
  const priv = owner && !list.visible_to_manager;
  return (
    <section className={`card td-list ${priv ? 'is-private' : ''}`} aria-labelledby={`td-${list.key}`}>
      <header className="td-list-head">
        <h2 id={`td-${list.key}`} className="td-list-name">
          {list.name}
        </h2>
        {priv && <span className="td-private">Private</span>}
        {owner && onShare && (
          <label className="td-share">
            <input type="checkbox" role="switch" checked={list.visible_to_manager} onChange={(e) => onShare(e.target.checked)} />
            <span>Manager can see</span>
          </label>
        )}
      </header>
      <div className="td-cols">
        <div className="td-col">
          <h3 className="td-col-h">
            Open <span className="num">{open.length}</span>
          </h3>
          {open.length ? (
            <ul className="td-items">
              {open.map((it, i) => (
                <Item key={i} it={it} />
              ))}
            </ul>
          ) : (
            <p className="td-none">Nothing open{category ? ` in ${category}` : ''}.</p>
          )}
        </div>
        <div className="td-col">
          <h3 className="td-col-h">
            Finished in {monthLabel(month).split(' ')[0]} <span className="num">{finished.length}</span>
          </h3>
          {finished.length ? (
            <>
              <ul className="td-items">
                {shownFinished.map((it, i) => (
                  <Item key={i} it={it} done />
                ))}
              </ul>
              {finished.length > SHOW && (
                <button type="button" className="pbtn pbtn-ghost pbtn-small td-more" onClick={() => setAll((a) => !a)}>
                  {all ? 'Show fewer' : `Show all ${finished.length}`}
                </button>
              )}
            </>
          ) : (
            <p className="td-none">Nothing finished this month{category ? ` in ${category}` : ''}.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** To-dos from the HubSpot To-do box. password null = the signed-in owner. */
export function TodosView({
  password,
  owner = false,
  onTitle,
  onDenied,
}: {
  password: string | null;
  owner?: boolean;
  onTitle?: (title: string) => void;
  onDenied?: (code: ShareError) => void;
}) {
  const [data, setData] = useState<SharedTodos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState(() => amsDate().slice(0, 7) + '-01');
  const [category, setCategory] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetchSharedTodos(password);
      if ('error' in r) {
        if (onDenied) onDenied(r.error);
        else setError('This page could not be opened.');
        return;
      }
      setData(r.data);
      onTitle?.(r.data.title);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [password, onTitle, onDenied]);
  useEffect(() => {
    void load();
  }, [load]);

  const share = async (list: TodoList, visible: boolean) => {
    setShareErr(null);
    setData((d) => (d ? { ...d, lists: d.lists.map((l) => (l.key === list.key ? { ...l, visible_to_manager: visible } : l)) } : d));
    try {
      await setTodoListSharing(list.key, visible);
    } catch (e) {
      setShareErr(`“${list.name}” could not be changed: ${errorMessage(e)}`);
      void load();
    }
  };

  // The manager only ever gets shared lists from the database; the preview hides the rest here.
  const lists = useMemo(() => (data ? data.lists.filter((l) => !preview || l.visible_to_manager) : []), [data, preview]);
  const months = useMemo(() => {
    const s = new Set<string>([amsDate().slice(0, 7) + '-01']);
    data?.categories.forEach((c) => s.add(c.month.slice(0, 10)));
    data?.mails_sent.forEach((m) => s.add(m.month.slice(0, 10)));
    lists.forEach((l) => l.finished.forEach((f) => f.done && s.add(monthOf(f.done))));
    return [...s].sort().reverse();
  }, [data, lists]);

  const boxes = useMemo(() => {
    const finished = lists.flatMap((l) => l.finished.filter((f) => f.done && monthOf(f.done) === month));
    const byCat = new Map<string, number>();
    for (const f of finished) byCat.set(catName(f.category), (byCat.get(catName(f.category)) ?? 0) + 1);
    const known = TODO_CATEGORIES.map((c) => c.name);
    const extra = [...byCat.keys()].filter((k) => !known.includes(k));
    return {
      finished: finished.length,
      open: lists.reduce((s, l) => s + l.open.length, 0),
      mails: data?.mails_sent.find((m) => m.month.slice(0, 10) === month)?.mails ?? 0,
      cats: [...known, ...extra].map((name) => ({ name, n: byCat.get(name) ?? 0, color: todoColor(name) })),
    };
  }, [lists, month, data]);

  if (error) return <div className="error-box" role="alert">{error}</div>;
  if (!data) return <Loading lines={6} label="Opening the to-dos" />;

  const managerView = !owner || preview;
  return (
    <div className="td">
      <div className="td-bar">
        <label className="td-month">
          <span className="sr-only">Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
        {owner && (
          <label className="td-preview">
            <input type="checkbox" role="switch" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
            <span>Preview as manager</span>
          </label>
        )}
      </div>

      <section className="td-boxes" aria-label="This month">
        <div className="card td-box td-box-main">
          <span className="td-box-label">Finished</span>
          <span className="td-box-num num">{boxes.finished}</span>
        </div>
        <div className="card td-box">
          <span className="td-box-label">Open now</span>
          <span className="td-box-num num">{boxes.open}</span>
        </div>
        <div className="card td-box">
          <span className="td-box-label">Mails sent</span>
          <span className="td-box-num num">{boxes.mails}</span>
        </div>
      </section>
      <div className="td-cats" role="group" aria-label="Finished per category (click to filter)">
        {boxes.cats.map((c) => (
          <button
            key={c.name}
            type="button"
            className={`card td-cat-box ${category === c.name ? 'on' : ''}`}
            aria-pressed={category === c.name}
            style={{ ['--cat' as string]: c.color }}
            onClick={() => setCategory(category === c.name ? null : c.name)}
          >
            <span className="td-cat-name">{c.name}</span>
            <span className="td-cat-num num">{c.n}</span>
          </button>
        ))}
      </div>
      {category && (
        <p className="td-filter" role="status">
          Showing {category} only ·{' '}
          <button type="button" className="td-link" onClick={() => setCategory(null)}>
            show all
          </button>
        </p>
      )}

      {shareErr && <div className="error-box" role="alert">{shareErr}</div>}
      {lists.length ? (
        lists.map((l) => (
          <ListCard key={l.key} list={l} month={month} category={category} owner={owner && !preview} onShare={owner && !preview ? (v) => void share(l, v) : undefined} />
        ))
      ) : (
        <Empty>
          {managerView
            ? 'No to-do lists shared yet.'
            : 'No to-do lists yet. They appear here once you save a list from the To-do box in HubSpot.'}
        </Empty>
      )}
      {owner && (
        <p className="td-note">
          Lists are saved from the To-do box in HubSpot (🔒 / 👁 at the end of the list tabs). Ticked items stay here after they leave the box.
        </p>
      )}
    </div>
  );
}

export function TodosOwnerPage() {
  const { name } = useAccount();
  return (
    <div className="page td-owner">
      <ManagerTabs />
      <h1 className="page-title">To-dos · {name}</h1>
      <TodosView password={null} owner />
    </div>
  );
}
