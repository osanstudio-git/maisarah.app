import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { MessageBar, Skeleton } from '../common/uiParts';
import { useClientAccount } from '../../hooks/useClientAccount';
import { LoadProblem } from './states';

/** The frame of every client page: title, one action, the account message and the first load. */
export default function ClientPage({ title, intro, action, clientsOnly, hideHeader, children }: {
  title: ReactNode;
  /** The page shows its own big title (the home page); the title above is then kept for screen readers */
  hideHeader?: boolean;
  intro?: ReactNode;
  action?: ReactNode;
  /** Club members who are not clients are sent home */
  clientsOnly?: boolean;
  children: ReactNode;
}) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const { loading, failed, retry, isFullClient, notice, setNotice } = useClientAccount();

  if (clientsOnly && !loading && !failed && !isFullClient) return <Navigate to="/client" replace />;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6" dir={isAr ? 'rtl' : 'ltr'}>
      {hideHeader && !failed ? null : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-semibold text-gray-900">{title}</h1>
            {intro && <p className="mt-0.5 text-sm text-gray-500">{intro}</p>}
          </div>
          {!failed && action}
        </div>
      )}
      {notice && (
        <MessageBar tone={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} closeLabel={isAr ? 'إغلاق' : 'Close'}>{notice.text}</MessageBar>
      )}
      {failed ? <LoadProblem error={failed} onRetry={retry} busy={loading} />
        // A client who was here before sees the page at once, while the account is read again
        : loading && !isFullClient ? (
          <div className="space-y-4" role="status" aria-label={isAr ? 'جارٍ التحميل' : 'Loading'}>
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : children}
    </div>
  );
}
