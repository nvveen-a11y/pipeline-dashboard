import type { MailItem } from '../data/types';

export type PromptLang = 'nl' | 'en';

const LANG_KEY = 'mailPrompts.lang';

export function loadLang(): PromptLang {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'nl';
  } catch {
    return 'nl';
  }
}

export function saveLang(l: PromptLang): void {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* private window: fine, it just is not remembered */
  }
}

/** "https://www.bakkerij-jansen.nl/contact" → "bakkerij-jansen.nl". */
export function domainOf(website: string | null | undefined): string | null {
  const w = (website ?? '').trim();
  if (!w) return null;
  const host = w.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./i, '').toLowerCase();
  return host || null;
}

export interface PromptNames {
  firstName: string;
  businessName: string;
}

function names(n: PromptNames, m: MailItem, lang: PromptLang) {
  return {
    first: n.firstName.trim() || (lang === 'nl' ? 'de contactpersoon' : 'the contact'),
    biz: n.businessName.trim() || m.lead_name,
  };
}

/** Step 1: the prompt for Athena, to summarise the call. */
export function athenaPrompt(m: MailItem, n: PromptNames, lang: PromptLang): string {
  const { first, biz } = names(n, m, lang);
  if (lang === 'nl') {
    return [
      `Vat mijn laatste telefoongesprek met ${first} van ${biz} kort samen in bullets:`,
      '1. Waar ging het gesprek over?',
      '2. Wat hebben we besproken (hun huidige situatie, website, online zichtbaarheid)?',
      '3. Welke voordelen zijn voor hen het belangrijkst?',
      '4. Wat hebben we afgesproken (product, prijs, voorwaarden)?',
      '5. Welke vervolgafspraken staan er (datum, tijd, wie doet wat)?',
      'Antwoord in het Nederlands, maximaal 10 bullets, alleen wat echt gezegd is.',
    ].join('\n');
  }
  return [
    `Summarise my last phone call with ${first} from ${biz} in short bullets:`,
    '1. What was the call about?',
    '2. What did we discuss (their current situation, website, online visibility)?',
    '3. Which benefits matter most to them?',
    '4. What did we agree on (product, price, conditions)?',
    '5. What follow-up appointments did we make (date, time, who does what)?',
    'Answer in English, max 10 bullets, only what was actually said.',
  ].join('\n');
}

/** Step 3: the prompt for Claude, to write the mail. Empty context lines are left out. */
export function claudePrompt(m: MailItem, n: PromptNames, lang: PromptLang, athena: string): string {
  const { first, biz } = names(n, m, lang);
  const nl = lang === 'nl';
  const site = (m.website ?? '').trim();
  const place = (m.locality ?? '').trim();
  const oneLine = (t: string | null | undefined) => (t ?? '').replace(/\s*\n+\s*/g, ' ').trim();
  const note = oneLine(m.note);
  const earlier = m.recent_notes
    .map((r) => oneLine(r.note))
    .filter((t) => t && t !== note)
    .join(' | ');
  const answer = athena.trim() || (nl ? "[PLAK HIER HET ANTWOORD VAN ATHENA]" : "[PASTE ATHENA'S ANSWER HERE]");
  const context = (m.context ?? '').trim();
  const business = `${biz}${site ? ` · ${site}` : ''}${place ? ` · ${place}` : ''}`;

  const ctx: string[] = nl
    ? [
        `- Bedrijf: ${business}`,
        ...(context ? [`- Waarom deze mail: ${context}`] : []),
        ...(note ? [`- Mijn notities: ${note}`] : []),
        ...(earlier ? [`- Eerdere notities: ${earlier}`] : []),
        '- Samenvatting van het gesprek (Athena):',
        answer,
      ]
    : [
        `- Business: ${business}`,
        ...(context ? [`- Why this email: ${context}`] : []),
        ...(note ? [`- My notes: ${note}`] : []),
        ...(earlier ? [`- Earlier notes: ${earlier}`] : []),
        '- Call summary (Athena):',
        answer,
      ];

  if (nl) {
    return [
      `Schrijf een korte, persoonlijke follow-upmail in het Nederlands namens Nathan van Veen (Online Essentials) aan ${first} van ${biz}.`,
      '',
      'Context:',
      ...ctx,
      '',
      'Eisen:',
      '- Onderwerpregel + mail van maximaal 150 woorden.',
      `- Spreek ${first} aan met de voornaam; volg de toon van het gesprek (je of u; bij twijfel u). Staat de voornaam er niet, haal hem uit de samenvatting.`,
      '- Vat kort samen wat we besproken hebben, de 2–3 voordelen voor hen en wat we afgesproken hebben, met de volgende stap en datum.',
      '- Geen prijzen, kortingen of beloftes die niet in de samenvatting of notities staan.',
      '- Sluit af met: Met vriendelijke groet, Nathan van Veen – Online Essentials',
    ].join('\n');
  }
  return [
    `Write a short, personal follow-up email in English on behalf of Nathan van Veen (Online Essentials) to ${first} from ${biz}.`,
    '',
    'Context:',
    ...ctx,
    '',
    'Requirements:',
    '- Subject line + email of max 150 words.',
    `- Address ${first} by first name; if it is missing, take it from the summary.`,
    '- Briefly recap what we discussed, the 2–3 benefits for them, and what we agreed, with the next step and date.',
    '- No prices, discounts or promises that are not in the summary or notes.',
    '- Sign off: Kind regards, Nathan van Veen – Online Essentials',
  ].join('\n');
}

/** Clipboard with a hidden-textarea fallback. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
