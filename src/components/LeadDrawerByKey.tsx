import { fetchLead } from '../data/api';
import { useAsync } from '../lib/useAsync';
import { LeadDrawer } from './LeadDrawer';
import { Drawer } from './Drawer';
import { ErrorBox, Loading } from './ui';

/** Opens the lead drawer for a lead known only by its key (briefing lists). */
export function LeadDrawerByKey({ leadKey, name, onClose, onChanged }: { leadKey: string; name: string; onClose: () => void; onChanged?: () => void }) {
  const q = useAsync(() => fetchLead(leadKey), [leadKey]);
  if (q.data) return <LeadDrawer lead={q.data} onClose={onClose} onChanged={onChanged} />;
  return (
    <Drawer labelledBy="lead-loading" onClose={onClose}>
      {(closeRef) => (
        <>
          <div className="drawer-head">
            <h2 id="lead-loading">{name}</h2>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-small" onClick={onClose}>
              Close
            </button>
          </div>
          {q.error ? (
            <ErrorBox message={q.error} onRetry={q.reload} />
          ) : q.loading ? (
            <Loading lines={6} />
          ) : (
            <p className="muted">This lead is not in your pipeline yet: open it in HubSpot while the scripts run.</p>
          )}
        </>
      )}
    </Drawer>
  );
}
