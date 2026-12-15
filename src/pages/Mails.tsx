import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MailCard } from '../components/Mails';
import { LeadDrawerByKey } from '../components/LeadDrawerByKey';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { fmtInt } from '../lib/format';
import { mailKind, useMails } from '../lib/mails';

type Filter = 'all' | 'callback' | 'sale';

export function MailsPage() {
  const { list, sentToday, loaded, error, reload } = useMails();
  const [params, setParams] = useSearchParams();
  const filter: Filter = params.get('show') === 'callback' ? 'callback' : params.get('show') === 'sale' ? 'sale' : 'all';
  const newest = params.get('sort') === 'newest';
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const shown = useMemo(() => {
    const l = list.filter((m) => filter === 'all' || mailKind(m.context) === filter);
    return newest ? [...l].reverse() : l;
  }, [list, filter, newest]);
  const counts = { all: list.length, callback: list.filter((m) => mailKind(m.context) === 'callback').length, sale: list.filter((m) => mailKind(m.context) === 'sale').length };

  return (
    <div className="page mails-page">
      <div className="page-head">
        <h1 className="page-title">Mails to send</h1>
        <p className="mails-summary">
          <strong className="num">{fmtInt(list.length)}</strong> {list.length === 1 ? 'mail' : 'mails'} to send · <strong className="num">{fmtInt(sentToday)}</strong> sent today
        </p>
      </div>
      <div className="mails-tools">
        <div className="quick-lists" role="group" aria-label="Show">
          {(['all', 'callback', 'sale'] as const).map((f) => (
            <button key={f} type="button" className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => set('show', f === 'all' ? null : f)}>
              {f === 'all' ? 'All' : f === 'callback' ? 'Callbacks' : 'Sales'} <span className="chip-count num">{fmtInt(counts[f])}</span>
            </button>
          ))}
        </div>
        <div className="segmented segmented-light" role="radiogroup" aria-label="Sort">
          <button type="button" role="radio" aria-checked={!newest} className={!newest ? 'on' : ''} onClick={() => set('sort', null)}>
            Oldest first
          </button>
          <button type="button" role="radio" aria-checked={newest} className={newest ? 'on' : ''} onClick={() => set('sort', 'newest')}>
            Newest first
          </button>
        </div>
      </div>
      {error && !loaded ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !loaded ? (
        <Loading lines={8} label="Loading mails" />
      ) : !shown.length ? (
        <Empty>{list.length ? 'No mails of this kind.' : `Nothing to send: all caught up${sentToday ? ` (${sentToday} sent today)` : ''}. ✓`}</Empty>
      ) : (
        <ul className="mail-list">
          {shown.map((m) => (
            <MailCard key={m.id} m={m} onOpenLead={(key, name) => setLead({ key, name })} />
          ))}
        </ul>
      )}
      {lead && <LeadDrawerByKey leadKey={lead.key} name={lead.name} onClose={() => setLead(null)} />}
    </div>
  );
}
