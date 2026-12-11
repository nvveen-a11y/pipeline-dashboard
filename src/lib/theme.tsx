import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type ThemeKey = 'light' | 'space' | 'black' | 'white' | 'cool' | 'sunny';

export const THEMES: { key: ThemeKey; name: string; swatch: string; fx: boolean }[] = [
  { key: 'light', name: 'Light', swatch: '#FFFFFF', fx: false },
  { key: 'space', name: 'Space black', swatch: '#000', fx: true },
  { key: 'black', name: 'Black', swatch: '#2B2E33', fx: false },
  { key: 'white', name: 'White', swatch: '#F3F3EF', fx: false },
  { key: 'cool', name: 'Cool focus', swatch: 'linear-gradient(135deg,#0B1D2A,#1D6F8F)', fx: true },
  { key: 'sunny', name: 'Sunny', swatch: 'radial-gradient(circle at 35% 35%,#FFE9A8,#FDB022 55%,#F26B1D)', fx: true },
];

const KEY = 'dash.theme';
const isTheme = (v: string | null | undefined): v is ThemeKey => THEMES.some((t) => t.key === v);

/** ?theme=space in the URL (before or inside the #hash) overrides the saved choice. */
export function urlTheme(): ThemeKey | null {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get('theme');
    if (isTheme(fromSearch)) return fromSearch;
    const hashQuery = window.location.hash.split('?')[1];
    const fromHash = hashQuery ? new URLSearchParams(hashQuery).get('theme') : null;
    if (isTheme(fromHash)) return fromHash;
  } catch {
    /* ignore */
  }
  return null;
}

function savedTheme(): ThemeKey {
  try {
    const v = localStorage.getItem(KEY);
    if (isTheme(v)) return v;
  } catch {
    /* storage blocked */
  }
  return 'light';
}

/** Applies the theme to <html> synchronously, so colours read during render are current. */
function apply(key: ThemeKey) {
  const root = document.documentElement;
  root.dataset.theme = key;
  root.dataset.fx = THEMES.find((t) => t.key === key)?.fx ? 'on' : 'off';
}

const Ctx = createContext<{ theme: ThemeKey; setTheme: (k: ThemeKey) => void }>({ theme: 'light', setTheme: () => undefined });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setState] = useState<ThemeKey>(() => {
    const t = urlTheme() ?? savedTheme();
    apply(t);
    return t;
  });

  // Follow ?theme= when the hash changes (a bookmarked second screen).
  useEffect(() => {
    const onHash = () => {
      const t = urlTheme();
      if (t) {
        apply(t);
        setState(t);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const setTheme = useCallback((k: ThemeKey) => {
    apply(k);
    setState(k);
    try {
      localStorage.setItem(KEY, k);
    } catch {
      /* storage blocked */
    }
  }, []);

  return (
    <Ctx.Provider value={{ theme, setTheme }}>
      <Backdrop theme={theme} />
      {children}
    </Ctx.Provider>
  );
}

export const useTheme = () => useContext(Ctx);

// ---- Charts ---------------------------------------------------------------------------

export interface ChartColors {
  grid: string;
  axis: string;
  ink: string;
  /** The main bar series (navy on light themes, sky on dark). */
  bar: string;
  /** The main line series. */
  line: string;
  /** One palette that works on light and dark. */
  series: [string, string, string, string, string, string];
  tooltip: { contentStyle: React.CSSProperties; labelStyle: React.CSSProperties; itemStyle: React.CSSProperties };
}

/** Chart colours from the tokens; recomputed (and charts re-rendered) when the theme changes. */
export function useChartColors(): ChartColors {
  const { theme } = useTheme();
  return useMemo(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string, fallback: string) => cs.getPropertyValue(n).trim() || fallback;
    const surface = v('--surface', '#fff');
    const ink = v('--ink', '#0e0e0f');
    const line = v('--line', '#e4e4da');
    return {
      grid: line,
      axis: v('--muted', '#7a7a70'),
      ink,
      bar: v('--bar', '#2f4858'),
      line: v('--green', '#2a9d4e'),
      series: ['#58FC73', '#7CC4FA', '#FDB022', '#C4B5FD', '#F59E96', '#6EE7A0'],
      tooltip: {
        contentStyle: { background: surface, border: `1px solid ${line}`, borderRadius: 8, color: ink, fontSize: 12 },
        labelStyle: { color: ink, fontWeight: 600 },
        itemStyle: { color: ink },
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}

// ---- Switcher -------------------------------------------------------------------------

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const current = THEMES.find((t) => t.key === theme)!;
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setOpen(false), 10_000); // closes after 10 s
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="theme-switch">
      <button type="button" className="theme-btn" aria-expanded={open} aria-controls="theme-row" onClick={() => setOpen((o) => !o)} title={`Theme: ${current.name}`}>
        <span className="theme-dot" style={{ background: current.swatch }} aria-hidden="true" />
        Theme
      </button>
      {open && (
        <div className="theme-row" id="theme-row" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={t.key === theme}
              aria-label={t.name}
              title={t.name}
              className={`theme-swatch ${t.key === theme ? 'on' : ''}`}
              style={{ background: t.swatch }}
              onClick={() => {
                setTheme(t.key);
                setOpen(false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Background effects -------------------------------------------------------------------

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** n stars as one box-shadow list (one element, one composited layer). */
function starField(n: number, size: number): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(`${rand(0, 100).toFixed(2)}vw ${rand(0, 100).toFixed(2)}vh 0 ${size > 1 ? 0 : 0}px rgba(255,255,255,${rand(0.25, 0.85).toFixed(2)})`);
  return out.join(',');
}

/**
 * One fixed full-screen layer behind the app. CSS only, apart from placing the stars
 * and timing the shooting star. Animations stop under prefers-reduced-motion.
 */
function Backdrop({ theme }: { theme: ThemeKey }) {
  if (theme === 'space') return <SpaceFx />;
  if (theme === 'cool')
    return (
      <div className="fx fx-cool" aria-hidden="true">
        <div className="fx-blob fx-blob-a" />
        <div className="fx-blob fx-blob-b" />
        <div className="fx-ring" />
      </div>
    );
  if (theme === 'sunny')
    return (
      <div className="fx fx-sunny" aria-hidden="true">
        <div className="fx-rays" />
        <div className="fx-sun" />
      </div>
    );
  return null;
}

function SpaceFx() {
  const small = useMemo(() => starField(220, 1), []);
  const mid = useMemo(() => starField(45, 2), []);
  const big = useMemo(() => Array.from({ length: 9 }, () => ({ left: rand(2, 98), top: rand(2, 96), delay: rand(0, 9) })), []);
  const shoot = useRef<HTMLDivElement>(null);

  // A shooting star every 7–20 s, at a random place and angle.
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let t = 0;
    const fire = () => {
      const el = shoot.current;
      if (el && document.visibilityState === 'visible') {
        el.style.setProperty('--sx', `${rand(5, 75)}vw`);
        el.style.setProperty('--sy', `${rand(3, 45)}vh`);
        el.style.setProperty('--sa', `${rand(18, 40)}deg`);
        el.classList.remove('go');
        void el.offsetWidth; // restart the animation
        el.classList.add('go');
      }
      t = window.setTimeout(fire, rand(7000, 20000));
    };
    t = window.setTimeout(fire, rand(3000, 9000));
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="fx fx-space" aria-hidden="true">
      <div className="fx-nebula" />
      <div className="fx-stars fx-stars-s" style={{ boxShadow: small }} />
      <div className="fx-stars fx-stars-m" style={{ boxShadow: mid }} />
      {big.map((s, i) => (
        <div key={i} className="fx-big" style={{ left: `${s.left}vw`, top: `${s.top}vh`, animationDelay: `${s.delay}s` }} />
      ))}
      <div className="fx-traveller" />
      <div className="fx-shoot" ref={shoot} />
    </div>
  );
}
