/**
 * Trailing-edge debounce with a cancel() handle.
 * Used to collapse bursts of Supabase realtime events (one save often fires
 * several table events) into a single refetch.
 */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = (...args: A) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      fn(...args);
    }, ms);
  };
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  return debounced;
}

/**
 * Runs background work without blocking the caller. Errors are logged, never thrown,
 * so optional follow-up writes (folders, logs, DSR sync) cannot fail a save.
 */
export function runInBackground(label: string, task: () => Promise<unknown> | unknown): void {
  Promise.resolve()
    .then(task)
    .catch(err => console.warn(`${label} (background) notice:`, err));
}
