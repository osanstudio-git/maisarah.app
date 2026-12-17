import { useState, type ReactNode } from 'react';
import { MoreHorizontal, X } from 'lucide-react';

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

/** The "..." button of a row, with a small menu. Items with `danger` show in red. */
export function RowMenu({ label, items }: { label: string; items: { label: string; onClick: () => void; danger?: boolean; hidden?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const shown = items.filter(i => !i.hidden);
  if (!shown.length) return null;
  return (
    <span className="relative inline-block">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(v => !v)} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 sm:h-8 sm:w-8">
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <>
          <span className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <span className="absolute end-0 top-full z-20 mt-1 block w-48 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
            {shown.map(i => (
              <button key={i.label} type="button" onClick={() => { setOpen(false); i.onClick(); }} className={`block w-full cursor-pointer px-3 py-2.5 text-start hover:bg-gray-50 ${i.danger ? 'text-red-700 hover:bg-red-50' : 'text-gray-700'}`}>
                {i.label}
              </button>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

/** The strip of figures at the top of a page */
export function FigureStrip({ figures }: { figures: { label: string; value: ReactNode; note?: string; alert?: boolean; onClick?: () => void; active?: boolean }[] }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className={`grid grid-cols-2 gap-4 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse ${figures.length >= 5 ? 'lg:grid-cols-5' : figures.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {figures.map(f => {
          const body = (
            <>
              <p className="text-sm text-gray-500">{f.label}</p>
              <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
              {f.note && <p className="text-xs text-gray-500">{f.note}</p>}
            </>
          );
          return f.onClick
            ? <button key={f.label} type="button" onClick={f.onClick} className={`cursor-pointer text-start lg:px-4 first:lg:ps-0 ${f.active ? 'rounded-lg bg-red-50/60 ring-1 ring-[#A11212]/30' : ''}`}>{body}</button>
            : <div key={f.label} className="lg:px-4 first:lg:ps-0">{body}</div>;
        })}
      </div>
    </section>
  );
}

/** Underline tabs */
export function UnderlineTabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string, number?][]; value: T; onChange: (key: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
      {tabs.map(([id, label, n]) => (
        <button key={id} type="button" onClick={() => onChange(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2.5 text-sm font-medium ${value === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
          {label}{n !== undefined && <span className="ms-1 text-xs text-gray-400">{n}</span>}
        </button>
      ))}
    </div>
  );
}
