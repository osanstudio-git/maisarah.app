import React, { Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import i18n from '../i18n';

const Spinner = () => (
  <div className="flex min-h-[50vh] items-center justify-center">
    <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-brand-dark" />
  </div>
);

class PageError extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const isAr = i18n.language === 'ar';
    return (
      <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm font-bold text-gray-700">
          {isAr ? 'تعذر فتح هذه الصفحة. تحقق من اتصالك ثم أعد التحميل.' : 'This page could not be opened. Check your connection, then reload.'}
        </p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-brand-dark px-6 py-2.5 text-sm font-bold text-white">
          {isAr ? 'إعادة التحميل' : 'Reload'}
        </button>
      </div>
    );
  }
}

/** Shows a spinner while a page's code is downloading. */
export default function PageLoader({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    // keyed by path, so moving to another page clears an earlier error
    <PageError key={pathname.split('/')[1]}>
      <Suspense fallback={<Spinner />}>{children}</Suspense>
    </PageError>
  );
}
