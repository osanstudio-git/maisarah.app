import { useTranslation } from 'react-i18next';
import { useClientAccount } from '../../hooks/useClientAccount';
import { primaryButton } from '../crm/club/shared';

/** Shown to a signed-in person who is not in the Business Club yet */
export default function JoinClub() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const { joining, joinClub } = useClientAccount();
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-900">{isAr ? 'نادي ميسرة للأعمال' : 'Maisarah Business Club'}</h2>
        <p className="mt-0.5 text-sm text-gray-500">{isAr ? 'انضم مجاناً لحجز الفعاليات والحصول على بطاقة العضوية.' : 'Join free to book events and get your membership card.'}</p>
      </div>
      <button type="button" onClick={() => void joinClub()} disabled={joining} className={primaryButton}>
        {joining ? (isAr ? 'جارٍ الانضمام…' : 'Joining…') : (isAr ? 'انضم مجاناً' : 'Join free')}
      </button>
    </section>
  );
}
