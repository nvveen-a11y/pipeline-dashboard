import { useState } from 'react';
import { errorMessage, setLeadRead } from '../data/api';
import type { LeadReadPayload, PipelineRow } from '../data/types';
import { BRAND_CYLEX, BRAND_EU, displayBrand } from '../data/types';
import { useFilters } from '../lib/filters';

/**
 * The user's own read of a lead: score 1–10, brand and a one-line note.
 * Each change saves only that field (set_lead_read), optimistically.
 */
export function ReadBlock({ lead, onChanged }: { lead: PipelineRow; onChanged?: () => void }) {
  const { brands } = useFilters();
  const [score, setScore] = useState<number | null>(lead.my_score10);
  const [brand, setBrand] = useState<string | null>(displayBrand(lead.brand));
  const [note, setNote] = useState(lead.my_note ?? '');
  const [savedNote, setSavedNote] = useState(lead.my_note ?? '');
  const [otherOpen, setOtherOpen] = useState(false);
  const [other, setOther] = useState('');
  const [status, setStatus] = useState<{ kind: 'saving' | 'saved' | 'error'; text: string } | null>(null);

  const save = async (patch: Omit<LeadReadPayload, 'lead_name'>, rollback: () => void) => {
    setStatus({ kind: 'saving', text: 'Saving…' });
    try {
      await setLeadRead({ lead_name: lead.name, hubspot_record_id: lead.hubspot_record_id, ...patch });
      setStatus({ kind: 'saved', text: 'Saved' });
      onChanged?.();
    } catch (e) {
      rollback();
      setStatus({ kind: 'error', text: `Not saved: ${errorMessage(e)}` });
    }
  };

  const pickScore = (n: number) => {
    const prev = score;
    const next = score === n ? null : n; // click again to clear
    setScore(next);
    void save({ my_score10: next }, () => setScore(prev));
  };

  const pickBrand = (b: string | null) => {
    const prev = brand;
    setBrand(b);
    setOtherOpen(false);
    void save({ brand: b }, () => setBrand(prev));
  };

  const saveNote = () => {
    const v = note.trim();
    if (v === savedNote.trim()) return;
    const prev = savedNote;
    setSavedNote(v);
    void save({ my_note: v || null }, () => {
      setSavedNote(prev);
      setNote(prev);
    });
  };

  const others = brands.filter((b) => b !== BRAND_EU && b !== BRAND_CYLEX);
  const isOther = !!brand && brand !== BRAND_EU && brand !== BRAND_CYLEX;

  return (
    <div className="read-block">
      <div className="read-row">
        <span className="read-label" id={`score-${lead.lead_key}`}>
          Score
        </span>
        <div className="score-buttons" role="group" aria-labelledby={`score-${lead.lead_key}`}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              className={`score-btn ${score === n ? 'on' : ''} ${n >= 7 ? 'hi' : n >= 4 ? 'mid' : 'lo'}`}
              aria-pressed={score === n}
              aria-label={score === n ? `Score ${n}, selected: click to clear` : `Score ${n}`}
              onClick={() => pickScore(n)}
            >
              {n}
            </button>
          ))}
        </div>
        {lead.score10 != null && <span className="muted small">batch {lead.score10}/10</span>}
      </div>

      <div className="read-row">
        <span className="read-label" id={`brand-${lead.lead_key}`}>
          Brand
        </span>
        <div className="brand-chips" role="group" aria-labelledby={`brand-${lead.lead_key}`}>
          {[BRAND_EU, BRAND_CYLEX].map((b) => (
            <button key={b} type="button" className={`chip ${brand === b ? 'on' : ''}`} aria-pressed={brand === b} onClick={() => pickBrand(brand === b ? null : b)}>
              {b}
            </button>
          ))}
          {isOther && !otherOpen && (
            <button type="button" className="chip on" aria-pressed onClick={() => pickBrand(null)} aria-label={`${brand}, selected: click to clear`}>
              {brand}
            </button>
          )}
          {otherOpen ? (
            <form
              className="other-brand"
              onSubmit={(e) => {
                e.preventDefault();
                if (other.trim()) pickBrand(other.trim());
              }}
            >
              <label className="sr-only" htmlFor={`other-${lead.lead_key}`}>
                Other brand
              </label>
              <input
                id={`other-${lead.lead_key}`}
                list={`brands-${lead.lead_key}`}
                value={other}
                onChange={(e) => setOther(e.target.value)}
                autoFocus
                placeholder="Brand name"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setOtherOpen(false);
                  }
                }}
              />
              <datalist id={`brands-${lead.lead_key}`}>
                {others.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
              <button type="submit" className="btn btn-small">
                Set
              </button>
            </form>
          ) : (
            <button type="button" className="chip chip-ghost" onClick={() => setOtherOpen(true)}>
              Other…
            </button>
          )}
        </div>
      </div>

      <div className="read-row">
        <label className="read-label" htmlFor={`note-${lead.lead_key}`}>
          Note
        </label>
        <input
          id={`note-${lead.lead_key}`}
          className="read-note"
          value={note}
          maxLength={200}
          placeholder="One line: why this lead, what to say"
          onChange={(e) => setNote(e.target.value)}
          onBlur={saveNote}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </div>
      <p className={`read-status ${status?.kind ?? ''}`} role="status" aria-live="polite">
        {status?.text ?? ''}
      </p>
    </div>
  );
}
