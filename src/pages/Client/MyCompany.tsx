import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import ClientPage from '../../components/client/ClientPage';
import PaperList from '../../components/client/PaperList';
import { LoadProblem, RowsSkeleton } from '../../components/client/states';
import Sheet, { sheetButton } from '../../components/common/Sheet';
import { MessageBar } from '../../components/common/uiParts';
import { input, plainButton } from '../../components/crm/club/shared';
import { useMyCompany } from '../../utils/clientCompany';
import { sendClientRequest } from '../../utils/clientRequests';
import { friendlyError } from '../../utils/clientText';

/** What the office has on record for the client's company. The client reports a change; staff update the record. */
export default function MyCompany() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { company, loading, error, reload } = useMyCompany();
  const [changing, setChanging] = useState(false);

  const details: [string, string | null | undefined, boolean?][] = [
    [L('Company name', 'اسم الشركة'), company?.company_name],
    [L('Commercial Registration (CR)', 'السجل التجاري'), company?.cr_number, true],
    [L('VAT number', 'الرقم الضريبي (القيمة المضافة)'), company?.vat_number, true],
    [L('Tax number', 'رقم البطاقة الضريبية'), company?.tax_number, true],
    [L('Contact person', 'الشخص المسؤول'), company?.contact],
    [L('Phone', 'الهاتف'), company?.phone, true],
    [L('Email', 'البريد الإلكتروني'), company?.email, true],
    [L('Address', 'العنوان'), company?.address],
  ];

  return (
    <ClientPage
      clientsOnly
      title={L('My company', 'شركتي')}
      intro={L('Your details and official papers in our records.', 'بياناتك ومستنداتك الرسمية في سجلاتنا.')}
      action={company && <button type="button" onClick={() => setChanging(true)} className={plainButton}><Pencil size={15} />{L('Something changed?', 'هل تغيّر شيء؟')}</button>}
    >
      {!!error && <LoadProblem error={error} onRetry={() => void reload()} busy={loading} />}
      {loading ? <RowsSkeleton count={5} /> : !company ? !error && (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
          {L('Your company is not connected to this login yet. Please send us a message.', 'لم تُربط شركتك بهذا الحساب بعد. يرجى مراسلتنا.')}
        </p>
      ) : (
        <>
          <dl className="grid gap-x-6 gap-y-4 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2 sm:p-5">
            {details.map(([label, value, ltr]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-gray-500">{label}</dt>
                <dd className="mt-0.5 break-words text-sm font-medium text-gray-900">
                  {value ? <bdi dir={ltr ? 'ltr' : undefined}>{value}</bdi> : <span className="font-normal text-gray-500">{L('Not recorded', 'غير مسجل')}</span>}
                </dd>
              </div>
            ))}
          </dl>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-gray-900">{L('Official papers', 'المستندات الرسمية')}</h2>
            {company.papers.length ? <PaperList papers={company.papers} /> : (
              <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">{L('We have no official papers recorded for you yet.', 'لا توجد مستندات رسمية مسجلة لك بعد.')}</p>
            )}
            <Link to="/client/documents" className={plainButton}>{L('Send a newer copy', 'أرسل نسخة أحدث')}</Link>
          </section>
        </>
      )}
      {changing && <ChangeSheet onClose={() => setChanging(false)} />}
    </ClientPage>
  );
}

function ChangeSheet({ onClose }: { onClose: () => void }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!text.trim()) return setError(L('Write what changed.', 'اكتب ما الذي تغيّر.'));
    setSending(true);
    setError('');
    try {
      await sendClientRequest({ kind: 'change', details: text.trim() });
      setSent(true);
    } catch (err: any) {
      setError(err.message === 'too_many_requests' ? L('You sent many requests today. We will contact you soon.', 'أرسلت عدة طلبات اليوم. سنتواصل معك قريباً.') : friendlyError(err, isAr));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      title={L('Tell us what changed', 'أخبرنا بما تغيّر')}
      isAr={isAr}
      onClose={onClose}
      footer={close => (sent
        ? <button type="button" onClick={close} className={`${sheetButton} border border-gray-300 bg-white text-gray-700`}>{L('Close', 'إغلاق')}</button>
        : <button type="submit" form="company-change" disabled={sending} className={`${sheetButton} bg-[#A11212] text-white hover:bg-[#860e0e]`}>{sending ? L('Sending…', 'جارٍ الإرسال…') : L('Send', 'إرسال')}</button>
      )}
    >
      {sent ? <MessageBar tone="success">{L('Sent. Our team will check it and update your record.', 'تم الإرسال. سيراجعه فريقنا ويحدّث سجلك.')}</MessageBar> : (
        <form id="company-change" onSubmit={send} className="space-y-3">
          {error && <MessageBar tone="error">{error}</MessageBar>}
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-gray-700">{L('For example a new phone number, address or contact person', 'مثلاً رقم هاتف أو عنوان أو شخص مسؤول جديد')}</span>
            <textarea rows={5} dir="auto" maxLength={1000} value={text} onChange={e => setText(e.target.value)} className={`${input} resize-none`} />
          </label>
        </form>
      )}
    </Sheet>
  );
}
