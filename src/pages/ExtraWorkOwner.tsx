import { FormEvent, useEffect, useMemo, useState } from 'react';
import { deleteWorkProject, errorMessage, saveWorkProject, WorkProjectInput } from '../data/api';
import type { ProjectBreakdown, ProjectHighlight, ProjectInitiative, ProjectStatus, WorkProjectRow } from '../data/types';
import { HOURS_BASES } from '../data/types';
import { Dialog } from '../components/Account';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAccount } from '../lib/account';
import { parseNumber, toInputNumber } from '../lib/format';
import { isImage, MAX_FILE_BYTES, prepareReport, PreparedReport, uploadReport } from '../lib/reportUpload';

const num = (s: string) => (s.trim() === '' ? null : parseNumber(s));
const hFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });

/** Add or edit a project: every field of work_projects that the page shows. */
export function ProjectForm({
  row,
  categories,
  onClose,
  onSaved,
}: {
  row: WorkProjectRow | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { userId } = useAccount();
  const [title, setTitle] = useState(row?.title ?? '');
  const [subtitle, setSubtitle] = useState(row?.subtitle ?? '');
  const [category, setCategory] = useState(row?.category ?? categories[0] ?? 'Campaigns & marketing');
  const [initiative, setInitiative] = useState<ProjectInitiative>(row?.initiative ?? 'assigned');
  const [status, setStatus] = useState<ProjectStatus>(row?.status ?? 'done');
  const [start, setStart] = useState(row?.period_start ?? '');
  const [end, setEnd] = useState(row?.period_end ?? '');
  const [hours, setHours] = useState(toInputNumber(row?.hours));
  const [low, setLow] = useState(toInputNumber(row?.hours_low));
  const [high, setHigh] = useState(toInputNumber(row?.hours_high));
  const [basis, setBasis] = useState(row?.hours_basis ?? 'AI estimate');
  const [note, setNote] = useState(row?.hours_note ?? '');
  const [summary, setSummary] = useState(row?.summary ?? '');
  const [highlights, setHighlights] = useState<ProjectHighlight[]>(row?.highlights ?? []);
  const [breakdown, setBreakdown] = useState<{ label: string; hours: string }[]>(
    (row?.breakdown ?? []).map((b) => ({ label: b.label, hours: toInputNumber(b.hours) })),
  );
  const [visible, setVisible] = useState(row?.visible_to_manager ?? true);
  const [sort, setSort] = useState(String(row?.sort ?? 0));
  const [entry, setEntry] = useState(row?.report_entry ?? 'index.html');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const bdSum = breakdown.reduce((s, b) => s + (num(b.hours) ?? 0), 0);
  const total = num(hours);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setErr('Give the project a title.');
    if (start && end && end < start) return setErr('The end date is before the start date.');
    const lo = num(low);
    const hi = num(high);
    if (lo != null && hi != null && lo > hi) return setErr('The low end of the range is above the high end.');
    setBusy(true);
    setErr(null);
    const input: Partial<WorkProjectInput> = {
      title: title.trim(),
      subtitle: subtitle.trim() || null,
      category: category.trim() || 'Other',
      initiative,
      status,
      period_start: start || null,
      period_end: end || null,
      hours: total,
      hours_low: lo,
      hours_high: hi,
      hours_basis: basis,
      hours_note: note.trim() || null,
      summary: summary.trim() || null,
      highlights: highlights.filter((h) => h.value.trim() || h.label.trim()).map((h) => ({ value: h.value.trim(), label: h.label.trim() })),
      breakdown: breakdown
        .filter((b) => b.label.trim())
        .map((b): ProjectBreakdown => ({ label: b.label.trim(), hours: num(b.hours) ?? 0 })),
      visible_to_manager: visible,
      sort: Math.round(Number(sort) || 0),
      ...(row?.report_prefix ? { report_entry: entry.trim().replace(/^\/+/, '') || 'index.html' } : {}),
    };
    try {
      await saveWorkProject(row?.id ?? null, input);
      onSaved();
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };

  return (
    <Dialog title={row ? 'Edit project' : 'Add project'} onClose={onClose} wide>
      <form className="xw-form" onSubmit={submit}>
        <label className="xw-f-wide">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />
        </label>
        <label className="xw-f-wide">
          <span>Subtitle</span>
          <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={200} />
        </label>
        <label>
          <span>Category</span>
          <input value={category} onChange={(e) => setCategory(e.target.value)} list="xw-cats" />
          <datalist id="xw-cats">
            {[...new Set([...categories, 'Campaigns & marketing', 'Sales operations & tooling'])].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label>
          <span>Initiative</span>
          <select aria-label="Initiative" value={initiative} onChange={(e) => setInitiative(e.target.value as ProjectInitiative)}>
            <option value="assigned">Assigned</option>
            <option value="own">Own initiative</option>
          </select>
        </label>
        <label>
          <span>Status</span>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)}>
            <option value="done">Done</option>
            <option value="live">Live</option>
            <option value="in_progress">In progress</option>
          </select>
        </label>
        <label>
          <span>Sort order</span>
          <input type="number" value={sort} onChange={(e) => setSort(e.target.value)} step={1} />
        </label>
        <label>
          <span>Start</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          <span>End (empty = still running)</span>
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label>
          <span>Hours</span>
          <input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="113" />
        </label>
        <label>
          <span>Basis</span>
          <select aria-label="Basis" value={basis} onChange={(e) => setBasis(e.target.value)}>
            {HOURS_BASES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Range low</span>
          <input inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} placeholder="95" />
        </label>
        <label>
          <span>Range high</span>
          <input inputMode="decimal" value={high} onChange={(e) => setHigh(e.target.value)} placeholder="130" />
        </label>
        <label className="xw-f-wide">
          <span>How the hours were estimated</span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="xw-f-wide">
          <span>Summary</span>
          <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </label>

        <fieldset className="xw-f-wide xw-rows">
          <legend>Highlights</legend>
          {highlights.map((h, i) => (
            <div key={i} className="xw-row">
              <input aria-label={`Highlight ${i + 1} value`} placeholder="1.240" value={h.value} onChange={(e) => setHighlights(highlights.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <input aria-label={`Highlight ${i + 1} label`} placeholder="mails sent" value={h.label} onChange={(e) => setHighlights(highlights.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <button type="button" className="pbtn pbtn-ghost pbtn-small" aria-label={`Remove highlight ${i + 1}`} onClick={() => setHighlights(highlights.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => setHighlights([...highlights, { value: '', label: '' }])}>
            + Highlight
          </button>
        </fieldset>

        <fieldset className="xw-f-wide xw-rows">
          <legend>Breakdown</legend>
          {breakdown.map((b, i) => (
            <div key={i} className="xw-row">
              <input aria-label={`Breakdown ${i + 1} label`} placeholder="Building the funnel" value={b.label} onChange={(e) => setBreakdown(breakdown.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input aria-label={`Breakdown ${i + 1} hours`} placeholder="hours" inputMode="decimal" value={b.hours} onChange={(e) => setBreakdown(breakdown.map((x, j) => (j === i ? { ...x, hours: e.target.value } : x)))} />
              <button type="button" className="pbtn pbtn-ghost pbtn-small" aria-label={`Remove breakdown ${i + 1}`} onClick={() => setBreakdown(breakdown.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <div className="xw-row-foot">
            <button type="button" className="pbtn pbtn-ghost pbtn-small" onClick={() => setBreakdown([...breakdown, { label: '', hours: '' }])}>
              + Breakdown row
            </button>
            {breakdown.length > 0 && (
              <span className={`xw-sum num ${total != null && Math.abs(bdSum - total) > 0.05 ? 'is-off' : ''}`} aria-live="polite">
                Breakdown {hFmt.format(bdSum)} h of {total != null ? `${hFmt.format(total)} h` : '— h'} total
              </span>
            )}
          </div>
        </fieldset>

        {row?.report_prefix && (
          <label className="xw-f-wide">
            <span>Report start page (path inside the upload)</span>
            <input value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="index.html" />
          </label>
        )}
        <label className="xw-f-wide xw-switch">
          <input type="checkbox" role="switch" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          <span>Visible to manager</span>
        </label>

        {err && (
          <p className="error-text xw-f-wide" role="alert">
            {err}
          </p>
        )}
        <div className="xw-form-actions xw-f-wide">
          {row && (
            <button type="button" className="pbtn pbtn-ghost xw-delete" onClick={() => setConfirmDelete(true)} disabled={busy}>
              Delete
            </button>
          )}
          <button type="button" className="pbtn pbtn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="pbtn pbtn-primary" disabled={busy}>
            {busy ? 'Saving…' : row ? 'Save' : 'Add project'}
          </button>
        </div>
      </form>
      {confirmDelete && row && (
        <ConfirmDialog
          title="Delete this project?"
          confirmLabel="Delete project"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await deleteWorkProject(row.id, userId);
            onSaved();
          }}
        >
          “{row.title}” and its uploaded report are removed for good.
        </ConfirmDialog>
      )}
    </Dialog>
  );
}

/** Upload a .zip, .html or .pdf as the project's report (replaces the previous one). */
export function UploadDialog({ row, onClose, onDone }: { row: WorkProjectRow; onClose: () => void; onDone: () => void }) {
  const { userId } = useAccount();
  const [prep, setPrep] = useState<PreparedReport | null>(null);
  const [entry, setEntry] = useState<string>('');
  const [stage, setStage] = useState<'pick' | 'reading' | 'ready' | 'uploading' | 'cover'>('pick');
  const [progress, setProgress] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);

  const images = useMemo(() => (prep ? prep.files.filter((f) => isImage(f.key)).slice(0, 40) : []), [prep]);
  const thumbs = useMemo(() => images.map((f) => ({ key: f.key, path: f.path, url: URL.createObjectURL(f.blob) })), [images]);
  useEffect(() => () => thumbs.forEach((t) => URL.revokeObjectURL(t.url)), [thumbs]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    setStage('reading');
    setProgress(file.name.toLowerCase().endsWith('.zip') ? 'Reading the zip…' : 'Reading the file…');
    try {
      const p = await prepareReport(file);
      if (p.tooBig.length) throw new Error(`“${p.tooBig[0].path}” is bigger than ${MAX_FILE_BYTES / 1_048_576} MB. Make it smaller and try again.`);
      if (!p.entry) throw new Error('No .html page or PDF found in the upload.');
      setPrep(p);
      setEntry(p.entry);
      setStage('ready');
    } catch (e) {
      setErr(errorMessage(e));
      setStage('pick');
    }
  };

  const upload = async () => {
    if (!prep) return;
    setErr(null);
    setStage('uploading');
    try {
      const prefix = await uploadReport(userId, row.id, prep, setProgress);
      const keepCover = row.cover_path && prep.files.some((f) => f.key === row.cover_path) ? row.cover_path : null;
      await saveWorkProject(row.id, { report_prefix: prefix, report_entry: entry, cover_path: keepCover });
      setCover(keepCover);
      onDone();
      setStage(images.length ? 'cover' : 'pick');
      if (!images.length) onClose();
    } catch (e) {
      setErr(`${errorMessage(e)} Nothing was saved: upload again to replace the report.`);
      setStage('ready');
    }
  };

  const saveCover = async () => {
    try {
      await saveWorkProject(row.id, { cover_path: cover });
      onDone();
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const mb = (n: number) => (n / 1_048_576).toFixed(1).replace('.', ',');
  return (
    <Dialog title={stage === 'cover' ? 'Pick a cover image' : `Upload report · ${row.title}`} onClose={stage === 'uploading' ? () => undefined : onClose} wide>
      {stage === 'cover' ? (
        <div className="xw-upload">
          <p className="xw-muted">Uploaded. Pick an image to show on the card, or keep it without one.</p>
          <div className="xw-thumbs" role="radiogroup" aria-label="Cover image">
            <button type="button" role="radio" aria-checked={cover === null} className={`xw-thumb xw-thumb-none ${cover === null ? 'on' : ''}`} onClick={() => setCover(null)}>
              No cover
            </button>
            {thumbs.map((t) => (
              <button key={t.key} type="button" role="radio" aria-checked={cover === t.key} className={`xw-thumb ${cover === t.key ? 'on' : ''}`} onClick={() => setCover(t.key)} title={t.path}>
                <img src={t.url} alt={t.path} />
              </button>
            ))}
          </div>
          {err && <p className="error-text" role="alert">{err}</p>}
          <div className="xw-form-actions">
            <button type="button" className="pbtn pbtn-ghost" onClick={onClose}>
              Skip
            </button>
            <button type="button" className="pbtn pbtn-primary" onClick={() => void saveCover()}>
              Save cover
            </button>
          </div>
        </div>
      ) : (
        <div className="xw-upload">
          <p className="xw-muted">
            A .zip with the report folder (index.html, images, GIFs and linked pages), a single .html page, or a .pdf. Uploading replaces the previous report.
          </p>
          <label className="xw-file">
            <span className="pbtn pbtn-ghost">Choose a file</span>
            <input type="file" accept=".zip,.html,.htm,.pdf,application/zip,text/html,application/pdf" onChange={(e) => void pick(e.target.files?.[0])} disabled={stage === 'uploading' || stage === 'reading'} />
          </label>
          {prep && stage !== 'reading' && (
            <>
              <p className="num">
                {prep.files.length} {prep.files.length === 1 ? 'file' : 'files'} · {mb(prep.bytes)} MB
              </p>
              <label>
                <span>Start page</span>
                <select aria-label="Start page" value={entry} onChange={(e) => setEntry(e.target.value)} disabled={stage === 'uploading'}>
                  {prep.entries.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {(stage === 'reading' || stage === 'uploading') && (
            <p className="xw-progress num" role="status" aria-live="polite">
              <span className="xw-spinner" aria-hidden="true" /> {progress}
            </p>
          )}
          {err && <p className="error-text" role="alert">{err}</p>}
          <div className="xw-form-actions">
            <button type="button" className="pbtn pbtn-ghost" onClick={onClose} disabled={stage === 'uploading'}>
              Cancel
            </button>
            <button type="button" className="pbtn pbtn-primary" onClick={() => void upload()} disabled={!prep || stage !== 'ready'}>
              {stage === 'uploading' ? 'Uploading…' : 'Upload'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
