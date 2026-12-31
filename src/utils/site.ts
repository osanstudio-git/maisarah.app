/**
 * One website, two addresses. The address decides which pages open:
 *   club.maisarah.net  the Business Club: visitors and members, email code only
 *   app.maisarah.net   staff and clients, with a password
 * Each address keeps its own sign-in in the browser. What a person may read is decided by the database rules.
 */
const { protocol, hostname, port, origin } = window.location;
/** On a developer's computer: club.localhost and localhost */
const isLocal = hostname === 'localhost' || hostname.endsWith('.localhost');

export const isClubSite = hostname === 'club.maisarah.net' || hostname === 'club.localhost';

/** Old Club links and signed-in members on the app address move to the Club address. Turned on after testing. */
export const moveToClubSite = import.meta.env.VITE_MOVE_TO_CLUB === 'on' && !isClubSite;

const clubOrigin = isLocal ? `${protocol}//club.localhost:${port}` : 'https://club.maisarah.net';
const appOrigin = isLocal ? `${protocol}//localhost:${port}` : isClubSite ? 'https://app.maisarah.net' : origin;

/** A link to the Business Club, for example clubUrl('/?ref=MBC-1'). Without a page: the short address */
export const clubUrl = (page = '') => clubOrigin + page;
/** A link to the staff and client side, for example appUrl('/login') */
export const appUrl = (page = '') => appOrigin + page;

const LANGUAGE_KEY = 'appLanguage'; // kept by i18n.ts

/** The two addresses do not share what the browser remembers, so a button between them carries the language along */
export function withLanguage(url: string): string {
  const language = localStorage.getItem(LANGUAGE_KEY);
  if (!language || new URL(url).origin === origin) return url;
  const target = new URL(url);
  target.searchParams.set('lang', language);
  return target.href;
}

/** Arriving with a language from the other address: remember it and clean the address bar. Called before i18n starts */
export function takeLanguageFromLink() {
  const here = new URL(window.location.href);
  const language = here.searchParams.get('lang');
  if (language !== 'ar' && language !== 'en') return;
  localStorage.setItem(LANGUAGE_KEY, language);
  here.searchParams.delete('lang');
  window.history.replaceState(window.history.state, '', here);
}
