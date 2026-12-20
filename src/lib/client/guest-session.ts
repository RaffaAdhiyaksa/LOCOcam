/** The guest's bearer token lives only in this browser's localStorage. */

export interface GuestSession {
  token: string;
  guestId: string;
  displayName: string;
}

const key = (slug: string) => `insight-memory:guest:${slug}`;

export function readGuestSession(slug: string): GuestSession | null {
  try {
    const raw = localStorage.getItem(key(slug));
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<GuestSession>;
    return s.token && s.guestId && s.displayName ? (s as GuestSession) : null;
  } catch {
    return null; // storage blocked (private mode) or corrupt
  }
}

export function saveGuestSession(slug: string, session: GuestSession): boolean {
  try {
    localStorage.setItem(key(slug), JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

export function clearGuestSession(slug: string) {
  try {
    localStorage.removeItem(key(slug));
  } catch {
    // ignore
  }
}
