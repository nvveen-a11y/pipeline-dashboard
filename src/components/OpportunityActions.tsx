import { deleteOpportunity, fetchOpportunity, restoreOpportunity } from '../data/api';
import type { OpportunityWithLines } from '../data/types';
import { fmtEur } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useRefreshAll } from '../lib/useRefreshAll';
import { useToast } from '../lib/toast';
import { ConfirmDialog } from './ConfirmDialog';
import { lineTotals } from './DealDrawer';

/**
 * "Remove the opportunity for {lead}?" → delete_opportunity, then Undo for 10 seconds,
 * which re-creates it from its full previous payload (stage, chance, dates, next step, note, lines).
 */
export function RemoveOpportunityDialog({
  leadName,
  onCancel,
  onRemoved,
  onFailed,
  onRestored,
}: {
  leadName: string;
  onCancel: () => void;
  /** Called before the request: hide it optimistically. */
  onRemoved?: () => void;
  /** Called when the removal failed: roll back. */
  onFailed?: () => void;
  onRestored?: () => void;
}) {
  const prev = useAsync(() => fetchOpportunity(leadName), [leadName]);
  const toast = useToast();
  const refreshAll = useRefreshAll();
  const o: OpportunityWithLines | null | undefined = prev.data;
  const potential = o ? lineTotals(o.lines, o.probability).commission : 0;

  return (
    <ConfirmDialog
      title="Remove this opportunity?"
      confirmLabel="Remove opportunity"
      onCancel={onCancel}
      onConfirm={async () => {
        if (prev.loading) throw new Error('Still loading the opportunity: try again in a moment.');
        onRemoved?.();
        let res;
        try {
          res = await deleteOpportunity(leadName);
        } catch (e) {
          onFailed?.();
          throw e;
        }
        onCancel();
        refreshAll();
        toast.show(`Opportunity for ${leadName} removed.${res.lead_has_sale ? ' The sale on this lead is kept.' : ''}`, {
          action: o
            ? {
                label: 'Undo',
                run: async () => {
                  await restoreOpportunity(o);
                  onRestored?.();
                  refreshAll();
                },
              }
            : undefined,
        });
      }}
    >
      <p>
        Remove the opportunity for <strong>{leadName}</strong>? Its products and potential commission ({fmtEur(potential, true)}) leave your pipeline.
      </p>
      {o?.stage === 'won' && <p className="small muted">A sale on this lead is kept; only the opportunity goes.</p>}
    </ConfirmDialog>
  );
}
