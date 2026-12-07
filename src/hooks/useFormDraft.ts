import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Auto-saves a form to this device while it is open, so a freeze, refresh or accidental
 * close never loses what was typed. Call `clear()` once the record has been saved.
 * Never pass passwords in `value`.
 */
export function useFormDraft<T extends object>(
  key: string,
  value: T,
  active: boolean,
  hasContent: (v: T) => boolean,
) {
  const [draft, setDraft] = useState<T | null>(null);
  const wasActive = useRef(false);

  // When the form opens, offer back whatever was left unsaved last time
  useEffect(() => {
    if (active && !wasActive.current) {
      try {
        const raw = localStorage.getItem(key);
        const stored = raw ? (JSON.parse(raw) as T) : null;
        setDraft(stored && hasContent(stored) ? stored : null);
      } catch {
        setDraft(null);
      }
    }
    if (!active) setDraft(null);
    wasActive.current = active;
  }, [active, key]);

  useEffect(() => {
    if (!active || !hasContent(value)) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // storage full or blocked: drafts are best-effort
    }
  }, [active, key, value]);

  const clear = useCallback(() => {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
    setDraft(null);
  }, [key]);

  return { draft, clear, dismiss: () => setDraft(null) };
}
