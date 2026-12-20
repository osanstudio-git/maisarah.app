import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface SheetProps {
  title: string;
  isAr: boolean;
  onClose: () => void;
  /** Stays at the bottom while the rest scrolls. `close` also takes care of the Back button. */
  footer?: (close: () => void) => React.ReactNode;
  children: React.ReactNode;
}

/** A sheet from the bottom on a phone, a centred window on a larger screen. The phone's Back button closes it. */
export default function Sheet({ title, isAr, onClose, footer, children }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const closeNow = useRef(onClose);
  useEffect(() => { closeNow.current = onClose; });

  const close = () => { if (window.history.state?.sheet) window.history.back(); else onClose(); };
  useEffect(() => {
    if (!window.history.state?.sheet) window.history.pushState({ ...window.history.state, sheet: true }, '');
    const back = () => closeNow.current();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panel.current?.contains(before)) panel.current?.focus();
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    // Tab stays inside the sheet
    const stops = [...(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input, select, textarea') || [])];
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return createPortal(
    <div data-sheet className="touch-friendly fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center md:p-6" dir={isAr ? 'rtl' : 'ltr'} onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl outline-none supports-[height:100dvh]:max-h-[90dvh] md:max-w-xl md:rounded-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-5">
          <h2 className="min-w-0 self-center break-words text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={close} aria-label={isAr ? 'إغلاق' : 'Close'} className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="flex shrink-0 gap-2 border-t border-gray-200 bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-5 md:pb-3">{footer(close)}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export const sheetButton = 'inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium disabled:cursor-default disabled:opacity-50';
