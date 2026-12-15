/**
 * Turns an uploaded HTML report (stored in a private bucket) into a page that works
 * inside a sandboxed iframe: every relative src, href, poster, srcset and CSS url()
 * is resolved against the page's own folder and replaced by its signed URL.
 *
 * Keys in the file list are the stored names, which went through safeKey() at upload,
 * so every lookup goes through safeKey() as well.
 */

/** NFKD, no diacritics, anything outside [A-Za-z0-9/._-] becomes "_". */
export function safeKey(path: string): string {
  return path
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9/._-]/g, '_');
}

export type FileMap = Record<string, string>;

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i; // http:, https:, mailto:, tel:, data:, blob:, //cdn
const PAGE_EXT = /\.html?$/i;

export function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i + 1);
}

/** "a/b/" + "../img/x.png" → "a/img/x.png"; a leading "/" means the report's root. */
export function joinPath(dir: string, rel: string): string {
  const parts = (rel.startsWith('/') ? rel.slice(1) : dir + rel).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export interface Resolved {
  /** The stored key (after safeKey), whether or not it exists. */
  key: string;
  url: string | null;
  /** "#section" part, kept for page links. */
  hash: string;
}

/** Resolves a relative reference from a page; null for absolute URLs and pure #anchors. */
export function resolveRef(ref: string, pageDir: string, files: FileMap): Resolved | null {
  const raw = ref.trim();
  if (!raw || raw.startsWith('#') || ABSOLUTE.test(raw)) return null;
  const hashAt = raw.indexOf('#');
  const hash = hashAt >= 0 ? raw.slice(hashAt) : '';
  const noHash = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const clean = noHash.split('?')[0];
  if (!clean) return null;
  const key = safeKey(joinPath(pageDir, decode(clean)));
  return { key, url: files[key] ?? null, hash };
}

/** Rewrites url(...) in CSS text relative to `dir`. */
export function rewriteCss(css: string, dir: string, files: FileMap): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q: string, ref: string) => {
    const r = resolveRef(ref, dir, files);
    return r?.url ? `url(${q}${r.url}${q})` : m;
  });
}

function rewriteSrcset(v: string, dir: string, files: FileMap): string {
  return v
    .split(',')
    .map((part) => {
      const [ref, ...rest] = part.trim().split(/\s+/);
      const r = ref ? resolveRef(ref, dir, files) : null;
      return [r?.url ?? ref, ...rest].join(' ');
    })
    .join(', ');
}

/** Clicks on internal pages go to the parent, which fetches and rewrites that page; Escape closes. */
const BRIDGE = `<script>(function(){document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[data-xw-page]'):null;if(!a)return;e.preventDefault();if(window.parent&&window.parent!==window){window.parent.postMessage({xw:'page',path:a.getAttribute('data-xw-page')},'*');}},true);document.addEventListener('keydown',function(e){if(e.key==='Escape'&&window.parent&&window.parent!==window){window.parent.postMessage({xw:'close'},'*');}});})();</script>`;

export interface RewriteResult {
  html: string;
  /** Referenced files that are not in the upload (stored keys). */
  missing: string[];
}

/**
 * Rewrites one page. `fetchText` loads a stylesheet so its own url()s can be rewritten
 * against the stylesheet's folder (a signed link alone would break them).
 */
export async function rewriteHtml(
  html: string,
  pagePath: string,
  files: FileMap,
  fetchText: (url: string) => Promise<string>,
): Promise<RewriteResult> {
  const dir = dirOf(pagePath);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const missing = new Set<string>();
  const sub = (el: Element, attr: string) => {
    const v = el.getAttribute(attr);
    if (v == null) return;
    const r = resolveRef(v, dir, files);
    if (!r) return;
    if (r.url) el.setAttribute(attr, r.url);
    else missing.add(r.key);
  };

  // Stylesheets: inline them, with their url()s resolved from their own folder.
  for (const link of Array.from(doc.querySelectorAll('link[href]'))) {
    const rel = (link.getAttribute('rel') || '').toLowerCase();
    const r = resolveRef(link.getAttribute('href') || '', dir, files);
    if (!r) continue;
    if (!r.url) {
      missing.add(r.key);
      continue;
    }
    if (rel.includes('stylesheet')) {
      try {
        const css = await fetchText(r.url);
        const style = doc.createElement('style');
        style.textContent = rewriteCss(css, dirOf(r.key), files);
        const media = link.getAttribute('media');
        if (media) style.setAttribute('media', media);
        link.replaceWith(style);
        continue;
      } catch {
        /* fall back to the signed link */
      }
    }
    link.setAttribute('href', r.url);
  }

  for (const el of Array.from(doc.querySelectorAll('[src]'))) sub(el, 'src');
  for (const el of Array.from(doc.querySelectorAll('[poster]'))) sub(el, 'poster');
  for (const el of Array.from(doc.querySelectorAll('[srcset]'))) el.setAttribute('srcset', rewriteSrcset(el.getAttribute('srcset') || '', dir, files));
  for (const el of Array.from(doc.querySelectorAll('[style]'))) el.setAttribute('style', rewriteCss(el.getAttribute('style') || '', dir, files));
  for (const st of Array.from(doc.querySelectorAll('style'))) st.textContent = rewriteCss(st.textContent || '', dir, files);
  // SVG <image href> / <use xlink:href>
  for (const el of Array.from(doc.querySelectorAll('image[href], use[href]'))) sub(el, 'href');

  for (const a of Array.from(doc.querySelectorAll('a[href], area[href]'))) {
    const href = a.getAttribute('href') || '';
    const t = href.trim();
    if (!t || t.startsWith('#') || /^(mailto|tel):/i.test(t)) continue;
    if (ABSOLUTE.test(t)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
      continue;
    }
    const r = resolveRef(t, dir, files);
    if (!r) continue;
    if (PAGE_EXT.test(r.key)) {
      a.setAttribute('href', '#');
      a.setAttribute('data-xw-page', r.key + r.hash);
      a.removeAttribute('target');
      continue;
    }
    if (!r.url) {
      missing.add(r.key);
      continue;
    }
    // PDFs, images and other files open their signed link in a new tab.
    a.setAttribute('href', r.url);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
  }

  // A <base> would send every relative link elsewhere.
  doc.querySelectorAll('base').forEach((b) => b.remove());

  const head = doc.head || doc.documentElement;
  head.insertAdjacentHTML('beforeend', BRIDGE);
  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : '<!DOCTYPE html>';
  return { html: doctype + doc.documentElement.outerHTML, missing: [...missing] };
}
