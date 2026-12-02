/** Name and manager email for the briefing and day report, kept in this browser. */
const KEY = 'oe-pipeline.profile';

export interface Profile {
  name: string;
  managerEmail: string;
}

export function getProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { name: '', managerEmail: '', ...(JSON.parse(raw) as Partial<Profile>) };
  } catch {
    /* storage unavailable */
  }
  return { name: '', managerEmail: '' };
}

export function setProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

/** Full name from Settings, else a readable guess from the email ("nathan.vanveen@" → "Nathan Vanveen"). */
export function displayName(email: string | null | undefined): string {
  const p = getProfile();
  if (p.name.trim()) return p.name.trim();
  const local = (email ?? '').split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return parts.map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');
  return local ? local[0].toUpperCase() + local.slice(1) : '';
}

export function firstName(email: string | null | undefined): string {
  return displayName(email).split(' ')[0] ?? '';
}

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}
