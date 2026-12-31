import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';
import { hasStoredSession } from '../../lib/supabaseClient';

const SLOW_AFTER_MS = 5000;

/** While the sign-in is being checked. With a weak connection it says so, instead of looking signed out. */
export default function SessionLoading() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(hasStoredSession()), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-6 text-center" dir={isAr ? 'rtl' : 'ltr'}>
      {slow && <WifiOff size={30} aria-hidden className="text-gray-400" />}
      <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-brand-dark" />
      {slow && (
        <div role="status">
          <p className="font-bold text-gray-900">{isAr ? 'لا يوجد اتصال، نحاول مرة أخرى' : 'No connection, trying again'}</p>
          <p className="mt-1 text-sm text-gray-500">{isAr ? 'أنت ما زلت مسجل الدخول. سنفتح بوابتك عند عودة الإنترنت.' : 'You are still signed in. Your portal will open when the internet is back.'}</p>
        </div>
      )}
    </div>
  );
}
