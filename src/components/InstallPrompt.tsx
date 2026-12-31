import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Download, Share } from 'lucide-react';
import { isInstalledApp, isIos } from '../utils/pwa';
import { isClubSite } from '../utils/site';

// Once closed, do not ask again for a month
const DISMISSED_KEY = 'maisarah_install_dismissed';
const ASK_AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const recentlyDismissed = () => Date.now() - Number(localStorage.getItem(DISMISSED_KEY) || 0) < ASK_AGAIN_AFTER_MS;

export const InstallPrompt = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const iosHelp = isIos() && !deferredPrompt;
  // Opened by the "Install the app" link where the browser has no install window to offer
  const menuHelp = !iosHelp && !deferredPrompt;

  const close = () => {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    setShowPrompt(false);
  };

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      // Prevent the mini-infobar from appearing on mobile
      e.preventDefault();
      // Stash the event so it can be triggered later.
      setDeferredPrompt(e);

      if (!isInstalledApp() && !recentlyDismissed()) {
        setTimeout(() => setShowPrompt(true), 2000);
      }
    };

    // iPhone and iPad never send that event, so offer the instructions ourselves
    const iosTimer = isIos() && !isInstalledApp() && !recentlyDismissed()
      ? window.setTimeout(() => setShowPrompt(true), 2000)
      : 0;

    const handleCustomTrigger = () => {
      setShowPrompt(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('show-install-prompt', handleCustomTrigger);

    return () => {
      window.clearTimeout(iosTimer);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('show-install-prompt', handleCustomTrigger);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`User response to install prompt: ${outcome}`);
      setDeferredPrompt(null);
    }
    close();
  };

  if (!showPrompt) return null;

  return (
    <div data-install-prompt className={`fixed inset-x-4 bottom-[calc(1rem+var(--bottom-bar)+env(safe-area-inset-bottom))] z-[100] sm:max-w-md ${isAr ? 'sm:left-6 sm:right-auto' : 'sm:left-auto sm:right-6'}`}>
      <div
        className="bg-white rounded-2xl py-2.5 px-3.5 shadow-[0_12px_35px_rgba(0,0,0,0.12)] border border-gray-100 flex items-center gap-3 text-start"
        dir={isAr ? 'rtl' : 'ltr'}
        lang={isAr ? 'ar' : 'en'}
      >
        {/* App Logo */}
        <div className="w-10 h-10 bg-white border border-gray-150 rounded-xl flex items-center justify-center p-1 shadow-xs flex-shrink-0">
          <img src="/pwa-192x192.png" alt="Maisarah Logo" className="w-full h-full object-contain" />
        </div>

        {/* Text Details */}
        <div className="flex-1 min-w-[140px] sm:min-w-[180px]">
          <h4 className="text-xs sm:text-sm font-extrabold text-gray-900 tracking-tight leading-tight truncate">
            {isClubSite ? (isAr ? 'تثبيت تطبيق نادي ميسرة' : 'Install Maisarah Club') : (isAr ? 'تثبيت تطبيق ميسرة' : 'Install Maisarah App')}
          </h4>
          {iosHelp ? (
            <p className="text-[11px] text-gray-500 font-medium leading-snug mt-0.5">
              {isAr ? 'افتح الرابط في Safari، اضغط زر المشاركة' : 'Open in Safari, tap Share'} <Share size={12} className="inline -mt-0.5" />{' '}
              {isAr ? 'ثم «إضافة إلى الشاشة الرئيسية» ثم «إضافة».' : 'then "Add to Home Screen", then "Add".'}
            </p>
          ) : menuHelp ? (
            <p className="text-[11px] text-gray-500 font-medium leading-snug mt-0.5">
              {isInstalledApp()
                ? (isAr ? 'التطبيق مثبت بالفعل على هذا الجهاز.' : 'The app is already installed on this device.')
                : (isAr ? 'افتح قائمة المتصفح ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».' : 'Open the browser menu ⋮ and choose "Install app" or "Add to Home screen".')}
            </p>
          ) : (
            <p className="text-[11px] text-gray-400 font-medium leading-tight mt-0.5 truncate">
              {isClubSite ? 'club.maisarah.net' : 'app.maisarah.net'}
            </p>
          )}
        </div>

        {/* Install Button (not available on iPhone and iPad) */}
        {!iosHelp && !menuHelp && <button
          onClick={handleInstallClick}
          className="bg-[#A11212] hover:bg-[#850e0e] text-white py-1.5 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer flex-shrink-0"
        >
          <Download size={13} className="stroke-[2.5]" />
          <span>{isAr ? 'تثبيت' : 'Install'}</span>
        </button>}

        {/* Close Button */}
        <button
          onClick={close}
          className="p-1 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer rounded-lg hover:bg-gray-100 flex-shrink-0"
          title={isAr ? 'إغلاق' : 'Close'}
          aria-label="Close"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
};
