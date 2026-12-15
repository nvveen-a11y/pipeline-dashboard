import { removeStorageFolder, uploadStorageFile } from '../data/api';
import { safeKey } from './reportViewer';

/** Storage refuses bigger objects (bucket limit). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const JSZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';

interface ZipEntry {
  name: string;
  dir: boolean;
  async(type: 'blob'): Promise<Blob>;
}
interface ZipFile {
  forEach(cb: (path: string, entry: ZipEntry) => void): void;
}
interface JSZipStatic {
  loadAsync(data: Blob | ArrayBuffer): Promise<ZipFile>;
}

let jszip: Promise<JSZipStatic> | null = null;
/** Loads JSZip 3.10.1 from cdnjs, only when an upload needs it. */
function loadJSZip(): Promise<JSZipStatic> {
  const w = window as unknown as { JSZip?: JSZipStatic };
  if (w.JSZip) return Promise.resolve(w.JSZip);
  if (!jszip) {
    jszip = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = JSZIP_URL;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => (w.JSZip ? resolve(w.JSZip) : reject(new Error('The zip reader did not load.')));
      s.onerror = () => {
        jszip = null;
        reject(new Error('The zip reader could not be loaded. Check the connection and try again.'));
      };
      document.head.appendChild(s);
    });
  }
  return jszip;
}

const TYPES: Record<string, string> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp',
  pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml',
};
export const contentTypeOf = (path: string) => TYPES[(path.split('.').pop() || '').toLowerCase()] ?? 'application/octet-stream';
export const isImage = (path: string) => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(path);

export interface ReportFile {
  /** Path inside the report as uploaded, e.g. "a/first-email-EN.html". */
  path: string;
  /** Stored key (safeKey of the path). */
  key: string;
  blob: Blob;
  type: string;
}

export interface PreparedReport {
  files: ReportFile[];
  /** Start page suggestion (stored key). */
  entry: string | null;
  /** Possible start pages: .html files, or the PDF. */
  entries: string[];
  bytes: number;
  tooBig: ReportFile[];
}

const skip = (p: string) => p.startsWith('__MACOSX/') || p.split('/').some((s) => s === '.DS_Store' || s === '__MACOSX');

/** Reads a .zip, .html or .pdf into a flat list of files with stored keys. */
export async function prepareReport(file: File): Promise<PreparedReport> {
  const lower = file.name.toLowerCase();
  let files: ReportFile[] = [];
  if (lower.endsWith('.zip')) {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(file);
    const entries: { path: string; entry: ZipEntry }[] = [];
    zip.forEach((path, entry) => {
      if (!entry.dir && !skip(path)) entries.push({ path, entry });
    });
    // One folder around everything ("report/index.html", …): strip it.
    const tops = new Set(entries.map((e) => e.path.split('/')[0]));
    const strip = tops.size === 1 && entries.every((e) => e.path.includes('/'));
    files = await Promise.all(
      entries.map(async ({ path, entry }) => {
        const p = strip ? path.slice(path.indexOf('/') + 1) : path;
        const type = contentTypeOf(p);
        const raw = await entry.async('blob');
        return { path: p, key: safeKey(p), blob: raw.slice(0, raw.size, type), type };
      }),
    );
  } else if (/\.(html?|pdf)$/.test(lower)) {
    const type = contentTypeOf(lower);
    files = [{ path: file.name, key: safeKey(file.name), blob: file, type }];
  } else {
    throw new Error('Choose a .zip, .html or .pdf file.');
  }
  if (!files.length) throw new Error('The zip is empty.');
  const entries = files.filter((f) => /\.html?$/i.test(f.key)).map((f) => f.key);
  if (!entries.length) entries.push(...files.filter((f) => /\.pdf$/i.test(f.key)).map((f) => f.key));
  const root = entries.filter((k) => !k.includes('/'));
  const entry = root.find((k) => k.toLowerCase() === 'index.html') ?? root.find((k) => /\.html?$/i.test(k)) ?? entries[0] ?? null;
  return {
    files,
    entry,
    entries: entries.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)),
    bytes: files.reduce((s, f) => s + f.blob.size, 0),
    tooBig: files.filter((f) => f.blob.size > MAX_FILE_BYTES),
  };
}

const mb = (n: number) => (n / 1_048_576).toFixed(1).replace('.', ',');
export const progressText = (doneFiles: number, total: number, doneBytes: number, totalBytes: number) =>
  `${doneFiles} / ${total} files · ${mb(doneBytes)} / ${mb(totalBytes)} MB`;

/**
 * Replaces the report folder: removes everything under <uid>/<project id>/ first, then
 * uploads 4 files at a time (upsert, with content type). Returns the folder (report_prefix).
 */
export async function uploadReport(
  userId: string,
  projectId: string,
  report: PreparedReport,
  onProgress: (text: string) => void,
): Promise<string> {
  if (report.tooBig.length) throw new Error(`${report.tooBig[0].path} is bigger than 50 MB.`);
  const prefix = `${userId}/${projectId}`;
  onProgress('Removing the previous upload…');
  await removeStorageFolder(prefix);
  const total = report.files.length;
  let done = 0;
  let doneBytes = 0;
  onProgress(progressText(0, total, 0, report.bytes));
  const queue = [...report.files];
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      await uploadStorageFile(`${prefix}/${f.key}`, f.blob, f.type);
      done++;
      doneBytes += f.blob.size;
      onProgress(progressText(done, total, doneBytes, report.bytes));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return prefix;
}
