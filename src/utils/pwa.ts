/** True when running as the installed app (from the home screen or desktop icon). */
export const isInstalledApp = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** iPhone or iPad. These have no install button: the person adds the app from the Share menu. */
export const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
