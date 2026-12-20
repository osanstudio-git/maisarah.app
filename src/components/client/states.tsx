import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCw } from 'lucide-react';
import { friendlyError } from '../../utils/clientText';
import { Skeleton } from '../common/uiParts';

/** What a client page shows while it loads, and when it could not load. */

export function LoadProblem({ error, onRetry, busy }: { error: unknown; onRetry: () => void; busy?: boolean }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const text = useMemo(() => friendlyError(error, isAr), [error, isAr]);
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <span className="min-w-0 flex-1 basis-48">{text}</span>
      <button type="button" onClick={onRetry} disabled={busy} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-sm font-medium text-red-800 hover:bg-red-100 disabled:opacity-50">
        <RotateCw size={15} className={busy ? 'animate-spin' : ''} />{isAr ? 'حاول مرة أخرى' : 'Try again'}
      </button>
    </div>
  );
}

const Loading = ({ children }: { children: React.ReactNode }) => {
  const { i18n } = useTranslation();
  return <div role="status" aria-label={i18n.language === 'ar' ? 'جارٍ التحميل' : 'Loading'}>{children}</div>;
};

/** The shape of work cards: a title, a line and four stages */
export function WorksSkeleton({ count = 3, boxed = true }: { count?: number; boxed?: boolean }) {
  return (
    <Loading>
      <div className={boxed ? 'space-y-3' : 'divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white'}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={boxed ? 'rounded-xl border border-gray-200 bg-white p-4 sm:p-5' : 'p-4'}>
            <Skeleton className="h-4 w-2/3" />
            {boxed && <Skeleton className="mt-2 h-3 w-1/3" />}
            <div className="mt-4 grid grid-cols-4 gap-1.5">
              {[0, 1, 2, 3].map(n => <div key={n}><Skeleton className="h-1.5" /><Skeleton className="mt-2 h-3 w-3/4" /></div>)}
            </div>
          </div>
        ))}
      </div>
    </Loading>
  );
}

/** The shape of a list of payments or files */
export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <Loading>
      <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/4" /></div>
            <Skeleton className="h-6 w-20" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
