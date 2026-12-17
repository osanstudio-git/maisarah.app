import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import i18n from 'i18next';

/**
 * One confirmation dialog for the whole HR portal, in place of the browser's confirm() box.
 *
 *   if (!(await hrConfirm({ title: 'Delete contract?', message: '...', confirmText: 'Delete', tone: 'danger' }))) return;
 *
 * It opens on top of everything, closes with Escape or a click outside (that counts as "cancel"),
 * and follows the current language (English / Arabic, left-to-right / right-to-left).
 */

export interface ConfirmOptions {
  title?: string;
  /** What will happen. Name the person and the amount when money is involved. */
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** danger = red button (delete, remove); default = brand red is also fine for normal actions, so "normal" uses dark */
  tone?: 'danger' | 'normal';
}

function Dialog({ options, onDone }: { options: ConfirmOptions; onDone: (ok: boolean) => void }) {
  const isAr = (i18n.language || 'en').startsWith('ar');
  const okRef = useRef<HTMLButtonElement>(null);
  const danger = options.tone === 'danger';

  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" onClick={() => onDone(false)} dir={isAr ? 'rtl' : 'ltr'}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={options.title || options.message}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
      >
        {options.title && <h3 className="text-base font-semibold text-gray-900">{options.title}</h3>}
        <p className={`${options.title ? 'mt-2' : ''} text-sm leading-relaxed text-gray-600`}>{options.message}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => onDone(false)} className="min-h-10 cursor-pointer rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {options.cancelText || (isAr ? 'إلغاء' : 'Cancel')}
          </button>
          <button
            ref={okRef}
            type="button"
            onClick={() => onDone(true)}
            className={`min-h-10 cursor-pointer rounded-lg px-4 py-2 text-sm font-medium text-white ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#A11212] hover:bg-[#800e0e]'}`}
          >
            {options.confirmText || (isAr ? 'تأكيد' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shows the dialog and answers true (confirmed) or false (cancelled / closed) */
export function hrConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let finished = false;
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      resolve(ok);
      // Unmount after this event has finished, so React is not asked to unmount itself mid-render
      setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    root.render(<Dialog options={options} onDone={done} />);
  });
}
