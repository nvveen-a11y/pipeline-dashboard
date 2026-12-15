/** Manager email for the day report, kept in this browser (the name comes from your profile). */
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

/** The static tour, greeting the person by their first name (the tour reads #name=…). */
export function tourUrl(name?: string | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return `${import.meta.env.BASE_URL}tour.html${first ? `#name=${encodeURIComponent(first)}` : ''}`;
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
