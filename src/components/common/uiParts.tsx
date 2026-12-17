import type { ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Small shared pieces for the HR portal pages, so the same thing looks and means the same everywhere.
 */

/** Status colours have one meaning everywhere: green = done / paid, amber = waiting / due soon,
 *  red = late / expired / failed, blue = in progress, grey = inactive. */
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'grey';

const BADGE: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-800',
  red: 'bg-red-50 text-red-700',
  blue: 'bg-blue-50 text-blue-700',
  grey: 'bg-gray-100 text-gray-600',
};

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[tone]}`}>{children}</span>;
}

/** Green or red message bar with a close button */
export function MessageBar({ tone, onClose, closeLabel, children }: { tone: 'success' | 'error'; onClose?: () => void; closeLabel?: string; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      <span className="min-w-0 break-words">{children}</span>
      {onClose && <button type="button" aria-label={closeLabel || 'Close'} onClick={onClose} className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"><X size={16} /></button>}
    </p>
  );
}

/** Grey pulsing block shown while the first load runs, so the page does not jump */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-gray-100 ${className}`} />;
}

/** Numbers, emails, phones and IDs keep their left-to-right order inside Arabic text */
export function Ltr({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <bdi dir="ltr" className={className}>{children}</bdi>;
}
