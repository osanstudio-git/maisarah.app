import { useEffect, useState } from 'react';

const isTextBox = (el: Element | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit'].includes(el.type));

/**
 * The height left above the on-screen keyboard while the person is typing, or 0 when it is closed.
 * An iPhone keeps the page at full height behind the keyboard, so the page has to be told.
 */
export function useTypingHeight(enabled: boolean): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const view = window.visualViewport;
    if (!enabled || !view || !window.matchMedia('(pointer: coarse)').matches) return;
    let tallest = 0;
    let width = 0;

    const update = () => {
      const now = view.height * view.scale; // zooming in is not a keyboard
      const wide = Math.round(view.width * view.scale);
      if (wide !== width) { width = wide; tallest = now; } // the phone was turned
      tallest = Math.max(tallest, now);
      const open = isTextBox(document.activeElement) && view.scale < 1.1 && tallest - now > 150;
      setHeight(open ? Math.round(now) : 0);
      if (open) window.scrollTo(0, 0);
    };
    // The next box gets the focus just after this one loses it
    const later = () => window.setTimeout(update, 50);

    update();
    view.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', later);
    return () => {
      view.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', later);
    };
  }, [enabled]);

  // Keep the box being typed in on the screen after the page became shorter
  useEffect(() => {
    if (height) document.activeElement?.scrollIntoView({ block: 'nearest' });
  }, [height]);

  return height;
}
