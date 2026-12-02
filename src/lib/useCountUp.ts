import { useEffect, useRef, useState } from 'react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Shows `target`; when it goes up after the first value, counts up to it and
 * reports `bumped` for a moment (for a glow). No animation with reduced motion.
 */
export function useCountUp(target: number | undefined, duration = 900): { value: number | undefined; bumped: boolean } {
  const [value, setValue] = useState(target);
  const [bumped, setBumped] = useState(false);
  const prev = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (target === undefined) return;
    const from = prev.current;
    prev.current = target;
    if (from === undefined || target <= from || reducedMotion()) {
      setValue(target);
      return;
    }
    setBumped(true);
    const glow = window.setTimeout(() => setBumped(false), 2600);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(glow);
    };
  }, [target, duration]);

  return { value, bumped };
}
