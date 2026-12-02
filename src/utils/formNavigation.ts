import type React from 'react';

/**
 * Intercepts the Enter key inside multi-field forms so pressing Enter moves
 * focus to the next editable input/select field (or the Submit button at the end)
 * instead of triggering premature form submission.
 */
export function handleFormEnterKeyDown(e: React.KeyboardEvent<HTMLFormElement>): void {
  if (e.key !== 'Enter') return;

  const target = e.target as HTMLElement | null;
  if (!target) return;

  const tag = target.tagName.toLowerCase();

  // Allow Enter inside textarea (line breaks) and on buttons (normal click/submit)
  if (tag === 'textarea') return;
  if (tag === 'button') return;
  if (target instanceof HTMLInputElement && (target.type === 'submit' || target.type === 'button' || target.type === 'reset')) {
    return;
  }

  // Only manage Enter for inputs and selects
  if (tag !== 'input' && tag !== 'select') return;

  e.preventDefault();

  const form = e.currentTarget;
  const focusable = Array.from(
    form.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled):not([readonly]), button[type="submit"]:not(:disabled)'
    )
  ).filter((el) => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
  });

  const currentIdx = focusable.indexOf(target);
  if (currentIdx >= 0 && currentIdx + 1 < focusable.length) {
    const nextEl = focusable[currentIdx + 1];
    nextEl.focus();
    if (nextEl instanceof HTMLInputElement && nextEl.type !== 'date' && nextEl.type !== 'checkbox' && nextEl.type !== 'radio') {
      nextEl.select();
    }
  }
}
