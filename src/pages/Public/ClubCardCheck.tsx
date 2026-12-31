import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { appUrl, clubUrl, withLanguage } from '../../utils/site';
import LanguageSwitcher from '../../components/LanguageSwitcher';

/**
 * Opened by scanning the QR on a member's card. It says whether the membership is active.
 * Only the first name, the member number and the level are shown, so a lost card gives away little.
 */

interface Card {
  found: boolean;
  valid?: boolean;
  status?: string;
  name?: string;
  number?: string;
  tier?: string;
  since?: string;
}

export default function ClubCardCheck() {
  const { token = '' } = useParams();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [card, setCard] = useState<Card | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void supabase.rpc('club_check_card', { p_token: token }).then(({ data, error }) => {
      if (!live) return;
      if (error) setFailed(true);
      else setCard((data || { found: false }) as Card);
    });
    return () => { live = false; };
  }, [token]);

  const tone = !card ? '' : card.valid ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50';

  return (
    <main dir={isAr ? 'rtl' : 'ltr'} className="flex min-h-screen flex-col items-center bg-gray-50 px-4 py-8">
      <div className="flex w-full max-w-sm items-center justify-between">
        <p className="text-sm font-semibold text-[#A11212]">{L('Maisarah Business Club', 'نادي ميسرة للأعمال')}</p>
        <LanguageSwitcher />
      </div>
      <section className={`mt-6 w-full max-w-sm rounded-2xl border-2 bg-white p-6 text-center ${tone}`} aria-live="polite">
        {failed ? (
          <>
            <ShieldAlert size={48} className="mx-auto text-amber-600" />
            <p className="mt-3 text-lg font-semibold text-gray-900">{L('Could not check the card', 'تعذر التحقق من البطاقة')}</p>
            <p className="mt-1 text-sm text-gray-600">{L('Check the internet connection and scan again.', 'تحقق من الاتصال بالإنترنت وامسح الرمز مرة أخرى.')}</p>
          </>
        ) : !card ? (
          <p className="py-8 text-sm text-gray-500">{L('Checking…', 'جارٍ التحقق…')}</p>
        ) : !card.found ? (
          <>
            <XCircle size={48} className="mx-auto text-red-600" />
            <p className="mt-3 text-lg font-semibold text-gray-900">{L('Card not found', 'البطاقة غير موجودة')}</p>
            <p className="mt-1 text-sm text-gray-600">{L('This code does not belong to a member.', 'هذا الرمز لا يخص أي عضو.')}</p>
          </>
        ) : (
          <>
            {card.valid ? <CheckCircle2 size={48} className="mx-auto text-emerald-600" /> : <XCircle size={48} className="mx-auto text-red-600" />}
            <p className={`mt-3 text-xl font-bold ${card.valid ? 'text-emerald-800' : 'text-red-700'}`}>
              {card.valid ? L('Active member', 'عضو فعّال') : L('Membership not active', 'العضوية غير فعّالة')}
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              {card.name && <div className="flex justify-between gap-3"><dt className="text-gray-500">{L('Name', 'الاسم')}</dt><dd className="font-semibold text-gray-900">{card.name}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-gray-500">{L('Member number', 'رقم العضوية')}</dt><dd className="font-semibold text-gray-900"><bdi dir="ltr">{card.number}</bdi></dd></div>
              {card.tier && <div className="flex justify-between gap-3"><dt className="text-gray-500">{L('Level', 'المستوى')}</dt><dd className="font-semibold capitalize text-gray-900">{card.tier}</dd></div>}
              {card.since && <div className="flex justify-between gap-3"><dt className="text-gray-500">{L('Member since', 'عضو منذ')}</dt><dd className="text-gray-900"><bdi dir="ltr">{card.since}</bdi></dd></div>}
            </dl>
            {card.number && (
              <a href={withLanguage(appUrl(`/crm/club?member=${encodeURIComponent(card.number)}`))} className="mt-5 inline-block text-xs font-medium text-gray-500 underline">
                {L('Staff: open this member', 'للموظفين: فتح هذا العضو')}
              </a>
            )}
          </>
        )}
      </section>
      <a href={withLanguage(clubUrl())} className="mt-6 text-sm font-medium text-[#A11212] hover:underline">{L('About the Business Club', 'عن نادي الأعمال')}</a>
    </main>
  );
}
