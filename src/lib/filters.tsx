import { createContext, ReactNode, useCallback, useContext, useState } from 'react';
import { fetchBrands } from '../data/api';
import { PeriodKey } from './time';
import { displayBrand, NO_BRAND } from '../data/types';
import { useAsync } from './useAsync';

const BRAND_KEY = 'oe-pipeline.brand';
const PERIOD_KEY = 'oe-pipeline.period';

interface Filters {
  /** null = all brands */
  brand: string | null;
  setBrand: (b: string | null) => void;
  period: PeriodKey;
  setPeriod: (p: PeriodKey) => void;
  brands: string[];
  brandsLoading: boolean;
}

const Ctx = createContext<Filters | null>(null);

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the choice just isn't remembered */
  }
}

const isPeriod = (v: string | null): v is PeriodKey =>
  v === 'today' || v === 'week' || v === 'month' || v === 'last30';

export function FiltersProvider({ children }: { children: ReactNode }) {
  const [brand, setBrandState] = useState<string | null>(() => {
    const b = read(BRAND_KEY);
    return b === NO_BRAND ? b : displayBrand(b);
  });
  const [period, setPeriodState] = useState<PeriodKey>(() => {
    const p = read(PERIOD_KEY);
    return isPeriod(p) ? p : 'today';
  });
  const brands = useAsync(fetchBrands, [], { live: true });

  const setBrand = useCallback((b: string | null) => {
    setBrandState(b);
    write(BRAND_KEY, b);
  }, []);
  const setPeriod = useCallback((p: PeriodKey) => {
    setPeriodState(p);
    write(PERIOD_KEY, p);
  }, []);

  const list = brands.data ?? [];
  const allBrands = brand && brand !== NO_BRAND && !list.includes(brand) ? [...list, brand] : list;

  return (
    <Ctx.Provider
      value={{ brand, setBrand, period, setPeriod, brands: allBrands, brandsLoading: brands.loading }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useFilters(): Filters {
  const v = useContext(Ctx);
  if (!v) throw new Error('useFilters outside FiltersProvider');
  return v;
}
