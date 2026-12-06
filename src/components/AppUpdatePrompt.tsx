import React, { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';

const UPDATE_CHECK_INTERVAL_MS = 2 * 60 * 1000; // Check every 2 minutes while tab stays open

/**
 * Displays a non-blocking update prompt whenever a new build is deployed,
 * allowing staff to apply the update in one click without a manual hard refresh.
 */
export const AppUpdatePrompt: React.FC = () => {
  const { i18n } = useTranslation();
  const isAr = (i18n.language || '').toLowerCase().startsWith('ar');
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
      dir={isAr ? 'rtl' : 'ltr'}
      lang={isAr ? 'ar' : 'en'}
      aria-live="polite"
      aria-label={isAr ? 'يتوفر تحديث جديد' : 'New update available'}
      className="fixed bottom-4 end-4 z-50 w-[calc(100%-2rem)] max-w-sm rounded-lg border border-gray-200 bg-white p-4 text-start shadow-lg sm:bottom-6 sm:end-6"
    >
      <h3 className="text-sm font-semibold text-gray-900">
        {isAr ? 'يتوفر تحديث جديد' : 'Update available'}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-gray-500">
        {isAr
          ? 'تتوفر نسخة أحدث من ميسرة تتضمن آخر الإصلاحات. اضغط «تحديث الآن» لإعادة التشغيل وتحميلها.'
          : 'A newer version of Maisarah is ready with the latest fixes. Click "Update now" to restart and load it.'}
      </p>

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          disabled={isUpdating}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-50"
        >
          {isAr ? 'لاحقاً' : 'Later'}
        </button>
        <button
          type="button"
          onClick={handleUpdateClick}
          disabled={isUpdating}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#A11212] px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[#860e0e] disabled:opacity-70"
        >
          {isUpdating && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
          <span>
            {isUpdating
              ? isAr ? 'جارٍ التحديث' : 'Updating'
              : isAr ? 'تحديث الآن' : 'Update now'}
          </span>
        </button>
      </div>
    </div>
  );
};
