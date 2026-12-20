/** Dates, money and error messages as the client portal shows them. Digits are always 0-9. */

export const clientLocale = (isAr: boolean) => (isAr ? 'ar-OM-u-nu-latn' : 'en-GB');

export const clientDay = (value: string | null | undefined, isAr: boolean) =>
  value ? new Date(value).toLocaleDateString(clientLocale(isAr), { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const currencyLabel = (isAr: boolean) => (isAr ? 'ر.ع.' : 'OMR');

/** A plain sentence for the client. The technical reason goes to the browser console. */
export function friendlyError(error: unknown, isAr: boolean): string {
  const reason = error instanceof Error ? error.message : typeof error === 'string' ? error : (error as { message?: string } | null)?.message || '';
  console.error('Client portal:', reason || error);
  const offline = !navigator.onLine || /failed to fetch|load failed|networkerror|network request/i.test(reason);
  if (offline) return isAr ? 'لا يوجد اتصال بالإنترنت. تحقق من الشبكة ثم حاول مرة أخرى.' : 'No internet connection. Check it, then try again.';
  return isAr ? 'حدث خطأ. يرجى المحاولة مرة أخرى.' : 'Something went wrong. Please try again.';
}
