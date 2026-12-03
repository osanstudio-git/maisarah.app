import React, { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Sparkles, X } from 'lucide-react';

const UPDATE_CHECK_INTERVAL_MS = 2 * 60 * 1000; // Check every 2 minutes while tab stays open

/**
 * Displays a non-blocking update prompt whenever a new build is deployed,
 * allowing staff to apply the update in one click without a manual hard refresh.
 */
export const AppUpdatePrompt: React.FC = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | undefined>(undefined);
  const [isUpdating, setIsUpdating] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        setSwRegistration(registration);
      }
    },
    onRegisterError(error) {
      console.warn('Service worker registration error:', error);
    },
  });

  useEffect(() => {
    if (!swRegistration) return;

    const checkForUpdates = () => {
      if (navigator.onLine) {
        swRegistration.update().catch(() => {});
      }
    };

    const intervalId = window.setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL_MS);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [swRegistration]);

  if (!needRefresh) return null;

  const handleUpdateClick = async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    try {
      await updateServiceWorker(true);
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={isAr ? 'يتوفر تحديث جديد' : 'New update available'}
      className={`fixed bottom-5 z-50 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-red-200 bg-white p-4 shadow-2xl ring-1 ring-black/5 ${
        isAr ? 'left-4 sm:left-6' : 'right-4 sm:right-6'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#A11212]">
          <Sparkles className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-bold text-gray-900">
              {isAr ? 'يتوفر تحديث جديد للنظام' : 'New Update Available'}
            </h3>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              aria-label={isAr ? 'لاحقاً' : 'Dismiss'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-1 text-xs leading-relaxed text-gray-600">
            {isAr
              ? 'تتوفر نسخة أحدث تتضمن آخر التحسينات والإصلاحات. اضغط تحديث الآن لإعادة التشغيل وتطبيق التحديث.'
              : 'A newer version of Maisarah is ready with the latest fixes. Click Update Now to restart and load it.'}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleUpdateClick}
              disabled={isUpdating}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#A11212] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#860e0e] disabled:opacity-70"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
              <span>
                {isUpdating
                  ? isAr
                    ? 'جارٍ التحديث...'
                    : 'Updating...'
                  : isAr
                  ? 'تحديث الآن'
                  : 'Update Now'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setNeedRefresh(false)}
              disabled={isUpdating}
              className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              {isAr ? 'لاحقاً' : 'Later'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
