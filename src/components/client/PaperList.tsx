import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { paperName, type Paper } from '../../utils/clientCompany';
import { sendClientRequest, useMyRequests } from '../../utils/clientRequests';
import { clientDay, friendlyError } from '../../utils/clientText';
import { TONES, expiryText } from '../../utils/companyDocs';
import { openDocument } from '../../utils/documentFiles';
import { MessageBar } from '../common/uiParts';
import { plainButton, primaryButton } from '../crm/club/shared';

/** Official papers with their expiry dates. One that is expiring can be renewed by us with one tap. */
export default function PaperList({ papers }: { papers: Paper[] }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const requests = useMyRequests(user?.id);
  const [sending, setSending] = useState('');
  const [error, setError] = useState('');

  const renew = async (paper: Paper) => {
    setSending(paper.key);
    setError('');
    try {
      // Staff read this name, so it is always in English
      await sendClientRequest({ kind: 'service', serviceId: `renew:${paper.key}`, serviceName: `Renewal: ${paperName(paper, false)}`, details: `Expires ${paper.expires_on}` });
    } catch (err: any) {
      setError(err.message === 'too_many_requests' ? L('You sent many requests today. We will contact you soon.', 'أرسلت عدة طلبات اليوم. سنتواصل معك قريباً.') : friendlyError(err, isAr));
    } finally {
      setSending('');
    }
  };

  return (
    <div className="space-y-2">
      {error && <MessageBar tone="error">{error}</MessageBar>}
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {papers.map(paper => {
          const expiry = expiryText(paper.expires_on || undefined, isAr);
          const requested = requests.some(r => r.service_id === `renew:${paper.key}`);
          return (
            <li key={paper.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
                  <span className="break-words">{paperName(paper, isAr)}</span>
                  {expiry && <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[expiry.tone]}`}>{expiry.text}</span>}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {paper.expires_on ? `${L('Expiry date', 'تاريخ الانتهاء')}: ${clientDay(paper.expires_on, isAr)}` : L('No expiry date recorded', 'لم يُسجَّل تاريخ انتهاء')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {paper.path && (
                  <button type="button" onClick={async () => { if (!(await openDocument(paper.path!))) setError(L('Could not open the file.', 'تعذر فتح الملف.')); }} className={plainButton}>
                    <ExternalLink size={15} />{L('Open', 'فتح')}
                  </button>
                )}
                {expiry && expiry.tone !== 'green' && (
                  <button type="button" disabled={requested || !!sending} onClick={() => void renew(paper)} className={requested ? plainButton : primaryButton}>
                    {requested ? L('Renewal requested', 'تم طلب التجديد') : sending === paper.key ? L('Sending…', 'جارٍ الإرسال…') : L('Ask us to renew', 'اطلب منا التجديد')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
