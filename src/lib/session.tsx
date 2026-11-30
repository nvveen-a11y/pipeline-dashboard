import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSession, onAuthChange } from '../data/api';

interface SessionState {
  session: Session | null;
  ready: boolean;
}

const Ctx = createContext<SessionState>({ session: null, ready: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ session: null, ready: false });
  useEffect(() => {
    let alive = true;
    getSession().then((session) => alive && setState({ session, ready: true }));
    const off = onAuthChange((session) => setState({ session, ready: true }));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
