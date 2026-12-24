import { useEffect, useState } from 'react';

/** A period to filter lists by: a preset, or custom From–To days (YYYY-MM-DD, both included) */
export type PeriodKey = 'all' | 'today' | 'week' | 'month' | 'last_month' | 'quarter' | 'year' | 'custom';
export interface DateRange { key: PeriodKey; from: string; to: string }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** First and last day of the period, or null for all time (or a custom range with no days yet) */
export function rangeDays(r: DateRange): { from: string; to: string } | null {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (r.key) {
    case 'today': return { from: iso(now), to: iso(now) };
    case 'week': return { from: iso(new Date(y, m, now.getDate() - 6)), to: iso(now) };
    case 'month': return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    case 'last_month': return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case 'quarter': { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) }; }
    case 'year': return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'custom': return r.from || r.to ? { from: r.from || '0000-01-01', to: r.to || '9999-12-31' } : null;
    default: return null;
  }
}

/** True when the day (any date or timestamp text) falls in the period. Without a day: only for all time. */
export function inRange(day: string | null | undefined, r: DateRange): boolean {
  const days = rangeDays(r);
  if (!days) return true;
  const d = String(day || '').slice(0, 10);
  return !!d && d >= days.from && d <= days.to;
}

/** A period kept for the session under `key`, so it stays when moving between pages */
export function useDateRange(key: string, start: PeriodKey = 'all') {
  const storageKey = `maisarah_period_${key}`;
  const [range, setRange] = useState<DateRange>(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (kept?.key) return kept;
    } catch { /* private window */ }
    return { key: start, from: '', to: '' };
  });
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(range)); } catch { /* private window */ }
  }, [storageKey, range]);
  return [range, setRange] as const;
}

/** A search text kept for the session under `key` */
export function useKeptSearch(key: string) {
  const storageKey = `maisarah_search_${key}`;
  const [text, setText] = useState(() => {
    try { return sessionStorage.getItem(storageKey) || ''; } catch { return ''; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, text); } catch { /* private window */ }
  }, [storageKey, text]);
  return [text, setText] as const;
}
