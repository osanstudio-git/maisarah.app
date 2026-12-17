/** A work that is still open after this many days needs a look */
export const OLD_DAYS = 30;

/** Whole days since a work was assigned */
export const daysSince = (value?: string | null) => {
  if (!value) return 0;
  const start = new Date(value);
  if (isNaN(start.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
};

interface Aged {
  status: string;
  created_at?: string | null;
  wait_reason?: string | null;
  wait_since?: string | null;
  wait_days?: number | null;
}

/** Days the work was waiting for the client, which do not count against the employee */
export const pausedDays = (w: Pick<Aged, 'wait_reason' | 'wait_since' | 'wait_days'>) =>
  Number(w.wait_days || 0) + (w.wait_since && w.wait_reason !== 'busy' ? daysSince(w.wait_since) : 0);

/** Days since assigned, without the days spent waiting for the client */
export const workDays = (w: Aged) => Math.max(0, daysSince(w.created_at) - pausedDays(w));

export const isOpenOld = (w: Aged) =>
  w.status !== 'completed' && w.status !== 'cancelled' && workDays(w) > OLD_DAYS;
