import { useEffect, useRef, useState } from 'react';
import { errorMessage, setMailNames } from '../data/api';
import type { MailItem } from '../data/types';
import { athenaPrompt, claudePrompt, copyText, domainOf, loadLang, saveLang, type PromptLang } from '../lib/mailPrompts';
import { useMails } from '../lib/mails';
import { useToast } from '../lib/toast';

function CopyBox({ id, label, text }: { id: string; label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>();
  const toast = useToast();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } else toast.show('Copying is blocked in this browser: select the text and copy it yourself.');
  };
  return (
    <div className="mp-box">
      <div className="mp-box-head">
        <label htmlFor={id} className="mp-step">
          {label}
        </label>
        <button type="button" className={`btn btn-small mp-copy ${copied ? 'is-copied' : ''}`} onClick={() => void copy()} aria-label={`Copy: ${label}`}>
          {copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
      <textarea id={id} className="mp-text" readOnly value={text} rows={Math.min(14, text.split('\n').length + 1)} onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}

/** ✨ Prompts: names, NL | EN, step 1 Athena, step 2 paste, step 3 Claude. */
export function MailPrompts({ m }: { m: MailItem }) {
  const { reload } = useMails();
  const toast = useToast();
  const [lang, setLang] = useState<PromptLang>(loadLang);
  const [first, setFirst] = useState(m.first_name ?? '');
  const [biz, setBiz] = useState(m.business_name ?? '');
  const [athena, setAthena] = useState('');
  const saved = useRef({ first: m.first_name ?? '', biz: m.business_name ?? '' });

  // Take new names from the server unless the field has been changed here.
  useEffect(() => {
    if (first === saved.current.first) setFirst(m.first_name ?? '');
    if (biz === saved.current.biz) setBiz(m.business_name ?? '');
    saved.current = { first: m.first_name ?? '', biz: m.business_name ?? '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.first_name, m.business_name]);

  const save = async (f: string, b: string) => {
    if (f.trim() === saved.current.first.trim() && b.trim() === saved.current.biz.trim()) return;
    if (!f.trim() && !b.trim()) return;
    try {
      await setMailNames(m.lead_name, f.trim(), b.trim());
      saved.current = { first: f.trim() || saved.current.first, biz: b.trim() || saved.current.biz };
      reload();
    } catch (e) {
      toast.show(`Could not save the names: ${errorMessage(e)}`);
    }
  };

  const pickLang = (l: PromptLang) => {
    setLang(l);
    saveLang(l);
  };

  const domain = domainOf(m.website);
  const suggestions = [domain, m.lead_name].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  const bizEmpty = !biz.trim();
  const names = { firstName: first, businessName: biz };
  const p = `mp-${m.id}`;

  return (
    <div className="mp" role="region" aria-label={`Prompts for ${m.lead_name}`}>
      <div className="mp-names">
        <div className="mp-field">
          <label htmlFor={`${p}-first`}>First name</label>
          <input id={`${p}-first`} value={first} placeholder="First name" onChange={(e) => setFirst(e.target.value)} onBlur={() => void save(first, biz)} />
        </div>
        <div className="mp-field">
          <label htmlFor={`${p}-biz`}>Business name</label>
          <input
            id={`${p}-biz`}
            className={bizEmpty ? 'is-missing' : ''}
            value={biz}
            placeholder="Business name?"
            aria-invalid={bizEmpty || undefined}
            aria-describedby={bizEmpty ? `${p}-biz-hint` : undefined}
            onChange={(e) => setBiz(e.target.value)}
            onBlur={() => void save(first, biz)}
          />
          {bizEmpty && suggestions.length > 0 && (
            <div className="mp-suggest" id={`${p}-biz-hint`}>
              <span>Use:</span>
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="chip mp-chip"
                  onClick={() => {
                    setBiz(s);
                    void save(first, s);
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="segmented segmented-light mp-lang" role="radiogroup" aria-label="Prompt language">
          {(['nl', 'en'] as const).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={lang === l} className={lang === l ? 'on' : ''} onClick={() => pickLang(l)}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <CopyBox id={`${p}-athena`} label="Step 1 · Athena: call summary" text={athenaPrompt(m, names, lang)} />

      <div className="mp-box">
        <label htmlFor={`${p}-answer`} className="mp-step">
          Step 2 · Paste Athena&apos;s answer here (optional)
        </label>
        <textarea id={`${p}-answer`} className="mp-text mp-answer" rows={4} value={athena} onChange={(e) => setAthena(e.target.value)} placeholder="Paste Athena's answer here (optional)" />
      </div>

      <CopyBox id={`${p}-claude`} label="Step 3 · Claude: write the mail" text={claudePrompt(m, names, lang, athena)} />
    </div>
  );
}
