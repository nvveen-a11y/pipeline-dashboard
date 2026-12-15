import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Set when the build is missing its Supabase settings; the app shows it instead of crashing. */
export const configError: string | null =
  !url || !anonKey
    ? 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (in .env.local locally, or as repository secrets for the GitHub Pages build).'
    : null;

/**
 * A password-reset link lands on the dashboard with "#access_token=…&type=recovery" (or an
 * error). Read it before the client consumes the hash, so the app can show the new-password form.
 */
function readAuthHash(): { recovery: boolean; error: string | null } {
  try {
    const h = window.location.hash;
    if (!/(access_token|error)=/.test(h)) return { recovery: false, error: null };
    const p = new URLSearchParams(h.replace(/^#\/?/, ''));
    const err = p.get('error_description') || p.get('error');
    // An error link carries no session: drop it from the address so the router starts clean.
    if (err && !p.get('access_token')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return { recovery: p.get('type') === 'recovery', error: err ? err.replace(/\+/g, ' ') : null };
  } catch {
    return { recovery: false, error: null };
  }
}
export const authHash = readAuthHash();
if (authHash.recovery) {
  try {
    sessionStorage.setItem('oe-pipeline.recovery', '1');
  } catch {
    /* ignore */
  }
}

export const supabase = createClient(url || 'http://localhost', anonKey || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
});

/** For direct Edge Function calls (the manager has no session, only the anon key). */
export const supabaseUrl = url || 'http://localhost';
export const supabaseAnonKey = anonKey || 'missing';
