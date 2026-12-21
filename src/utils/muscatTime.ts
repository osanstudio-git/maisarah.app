/**
 * Club events happen in Oman, so their dates and times are always shown in Muscat time,
 * whatever time zone the phone or computer is set to. Oman has no summer time: always UTC+4.
 */

export const MUSCAT = 'Asia/Muscat';
const OFFSET_MS = 4 * 3600000;

const localeOf = (isAr: boolean) => (isAr ? 'ar-OM-u-nu-latn' : 'en-GB');

/** A date or time in Muscat time, for example { day: 'numeric', month: 'short' } */
export function muscatText(value: string | number | Date | null | undefined, isAr: boolean, options: Intl.DateTimeFormatOptions): string {
  if (value === null || value === undefined || value === '') return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString(localeOf(isAr), { ...options, timeZone: MUSCAT });
}

export const muscatDay = (value: string | null | undefined, isAr: boolean) =>
  muscatText(value, isAr, { day: 'numeric', month: 'short', year: 'numeric' });

export const muscatClock = (value: string | null | undefined, isAr: boolean) =>
  muscatText(value, isAr, { hour: '2-digit', minute: '2-digit' });

/** A saved time as the value of a datetime-local box, in Muscat time */
export function toMuscatInput(value?: string | number | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 16);
}

/** What was typed in a datetime-local box, read as Muscat time */
export function fromMuscatInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(`${value.length === 16 ? `${value}:00` : value}+04:00`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
