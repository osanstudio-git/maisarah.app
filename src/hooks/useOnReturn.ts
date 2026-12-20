import { useEffect, useRef } from 'react';

/** Calls back when the person comes back to the app, or the internet returns. At most once every few seconds. */
export function useOnReturn(callback: () => void, enabled = true) {
  const latest = useRef(callback);
  useEffect(() => { latest.current = callback; });

  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    const run = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - last < 5000) return;
      last = Date.now();
      latest.current();
    };
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [enabled]);
}
