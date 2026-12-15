import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { countMyEvents, fetchMyProfile, onPasswordRecovery, saveDisplayName } from '../data/api';
import type { MyProfile } from '../data/types';

/**
 * The signed-in person (Update 19): their name from profiles (else their email),
 * whether they must still choose their own password, and whether they are new
 * (no events yet → friendly empty states and the tour nudge).
 */
const RECOVERY_KEY = 'oe-pipeline.recovery';

interface AccountCtx {
  profile: MyProfile | null;
  loaded: boolean;
  /** display_name, else the email. */
  name: string;
  /** First word of display_name ('' when there is no name, so greetings stay polite). */
  firstName: string;
  email: string;
  userId: string;
  /** True until the person has set their own password (or came from a reset link). */
  needsPassword: boolean;
  /** Came in through a password-reset link. */
  recovery: boolean;
  /** Events logged by this person; null while unknown. */
  eventCount: number | null;
  reload: () => Promise<void>;
  passwordDone: () => Promise<void>;
  setName: (name: string) => Promise<boolean>;
}

const Ctx = createContext<AccountCtx>({
  profile: null,
  loaded: false,
  name: '',
  firstName: '',
  email: '',
  userId: '',
  needsPassword: false,
  recovery: false,
  eventCount: null,
  reload: async () => undefined,
  passwordDone: async () => undefined,
  setName: async () => false,
});

const readRecovery = () => {
  try {
    return sessionStorage.getItem(RECOVERY_KEY) === '1';
  } catch {
    return false;
  }
};

export function AccountProvider({ userId, email, children }: { userId: string; email: string; children: ReactNode }) {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [recovery, setRecovery] = useState(readRecovery);
  const [eventCount, setEventCount] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      setProfile(await fetchMyProfile());
    } catch {
      // Not reachable: carry on with the email; the next page load checks again.
      setProfile((p) => p ?? null);
    } finally {
      setLoaded(true);
    }
  }, []);

  // Checked on every page load (and for each new sign-in).
  useEffect(() => {
    setLoaded(false);
    void reload();
    countMyEvents()
      .then(setEventCount)
      .catch(() => setEventCount(null));
  }, [userId, reload]);

  useEffect(
    () =>
      onPasswordRecovery(() => {
        try {
          sessionStorage.setItem(RECOVERY_KEY, '1');
        } catch {
          /* ignore */
        }
        setRecovery(true);
      }),
    [],
  );

  const passwordDone = useCallback(async () => {
    try {
      sessionStorage.removeItem(RECOVERY_KEY);
    } catch {
      /* ignore */
    }
    setRecovery(false);
    setProfile((p) => (p ? { ...p, must_change_password: false } : p));
    await reload();
  }, [reload]);

  const setName = useCallback(
    async (name: string) => {
      const ok = await saveDisplayName(userId, name);
      if (ok) setProfile((p) => ({ display_name: name.trim() || null, must_change_password: p?.must_change_password ?? false, email: p?.email ?? email }));
      return ok;
    },
    [userId, email],
  );

  const value = useMemo<AccountCtx>(() => {
    const dn = profile?.display_name?.trim() || '';
    const mail = profile?.email || email;
    return {
      profile,
      loaded,
      name: dn || mail,
      firstName: dn ? dn.split(/\s+/)[0] : '',
      email: mail,
      userId,
      needsPassword: !!profile?.must_change_password || recovery,
      recovery,
      eventCount,
      reload,
      passwordDone,
      setName,
    };
  }, [profile, loaded, email, userId, recovery, eventCount, reload, passwordDone, setName]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAccount = () => useContext(Ctx);

/** Rules for a new password: at least 10 characters, not the "Welcome…" kind of temporary one. */
export function passwordProblem(pw: string, repeat: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (/^welcome/i.test(pw.trim())) return 'Choose your own password, not one that starts with "Welcome".';
  if (pw !== repeat) return 'The two passwords are not the same.';
  return null;
}
