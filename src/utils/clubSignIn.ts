/** Business Club sign-in by email: what has to survive the trip to the inbox and back. */

// Read when the app starts, before the auth library cleans the address bar
const arrival = new URLSearchParams(window.location.search);
const arrivedFromEmail =
  window.location.pathname.startsWith('/client') &&
  (arrival.has('code') || arrival.has('error') || window.location.hash.includes('error='));

/**
 * Where to send someone whose sign-in link did not sign them in (opened in another browser,
 * or expired). Null for everyone else.
 */
export function failedClubLinkTarget(): string | null {
  if (!arrivedFromEmail) return null;
  const event = arrival.get('book');
  return `/business-club?signin=1${event ? `&book=${encodeURIComponent(event)}` : ''}`;
}

const KEY = 'maisarah_club_book';
const KEEP_MS = 24 * 60 * 60 * 1000;

/** The event a visitor wants a seat for, kept until they are signed in */
export function keepEventToBook(eventId?: string) {
  try {
    if (eventId) localStorage.setItem(KEY, JSON.stringify({ eventId, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch { /* private mode: the link still carries the event */ }
}

export function keptEventToBook(): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    return kept && Date.now() - kept.at < KEEP_MS ? kept.eventId : null;
  } catch {
    return null;
  }
}
