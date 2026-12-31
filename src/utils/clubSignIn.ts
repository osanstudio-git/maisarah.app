/** Business Club sign-in by email: what has to survive the trip to the inbox and back. */
import { clubUrl, isClubSite } from './site';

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
  return `${isClubSite ? '/' : '/business-club'}?signin=1${event ? `&book=${encodeURIComponent(event)}` : ''}`;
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

const INVITE_KEY = 'maisarah_club_invite';
const INVITE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** A member's invite code from an invite link, kept so it still counts if the friend joins later */
export function keepInviteCode(code?: string) {
  try {
    if (code) localStorage.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch { /* private mode: the link still carries the code */ }
}

export function keptInviteCode(): string | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(INVITE_KEY) || 'null');
    return kept && Date.now() - kept.at < INVITE_KEEP_MS ? kept.code : undefined;
  } catch {
    return undefined;
  }
}

/** The invite link of a member */
export const inviteLink = (code: string) => clubUrl(`/?ref=${encodeURIComponent(code)}`);
