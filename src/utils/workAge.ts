/** A work that is still open after this many days needs a look */
export const OLD_DAYS = 30;

/** Whole days since a work was assigned */
export const daysSince = (value?: string | null) => {
  if (!value) return 0;
  const start = new Date(value);
  if (isNaN(start.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
};

export const isOpenOld = (w: { status: string; created_at?: string | null }) =>
  w.status !== 'completed' && w.status !== 'cancelled' && daysSince(w.created_at) > OLD_DAYS;
