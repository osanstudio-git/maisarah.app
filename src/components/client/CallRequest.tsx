import { useState } from 'react';
import { PhoneCall } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { CALL_TIMES, sendClientRequest, useMyRequests, type CallTime } from '../../utils/clientRequests';
import { friendlyError } from '../../utils/clientText';
import Sheet, { sheetButton } from '../common/Sheet';
import { MessageBar } from '../common/uiParts';
import { input } from '../crm/club/shared';

/** The button that asks our team to call, and its short form */
export default function CallRequest({ className }: { className: string }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const waiting = useMyRequests(user?.id).some(r => r.kind === 'call');
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState<CallTime>('any');
  const [phone, setPhone] = useState('');
  const [about, setAbout] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setError('');
    try {
      await sendClientRequest({ kind: 'call', time, phone: phone.trim(), details: about.trim() });
      setSent(true);
    } catch (err: any) {
      setError(err.message === 'phone_needed' ? L('Please write your phone number.', 'يرجى كتابة رقم هاتفك.')
        : err.message === 'too_many_requests' ? L('You sent many requests today. We will contact you soon.', 'أرسلت عدة طلبات اليوم. سنتواصل معك قريباً.')
          : friendlyError(err, isAr));
    } finally {
      setSending(false);
    }
  };

  const label = 'mb-1 block text-sm font-medium text-gray-700';
  return (
    <>
      <button type="button" className={className} onClick={() => { setSent(false); setError(''); setOpen(true); }}>
        <PhoneCall size={15} />{waiting ? L('Call requested', 'تم طلب الاتصال') : L('Ask for a call', 'اطلب اتصالاً')}
      </button>
      {open && (
        <Sheet
          title={L('Ask for a call', 'اطلب اتصالاً')}
          isAr={isAr}
          onClose={() => setOpen(false)}
          footer={close => (sent
            ? <button type="button" onClick={close} className={`${sheetButton} border border-gray-300 bg-white text-gray-700`}>{L('Close', 'إغلاق')}</button>
            : <button type="submit" form="call-request" disabled={sending} className={`${sheetButton} bg-[#A11212] text-white hover:bg-[#860e0e]`}>{sending ? L('Sending…', 'جارٍ الإرسال…') : L('Ask for a call', 'اطلب اتصالاً')}</button>
          )}
        >
          {sent ? <MessageBar tone="success">{L('We received your request. Our team will call you.', 'استلمنا طلبك. سيتصل بك فريقنا.')}</MessageBar> : (
            <form id="call-request" onSubmit={send} className="space-y-4">
              {error && <MessageBar tone="error">{error}</MessageBar>}
              {waiting && <p className="text-sm text-gray-600">{L('You already asked for a call. Sending again changes the details.', 'طلبت اتصالاً من قبل. الإرسال مرة أخرى يغيّر التفاصيل.')}</p>}
              <fieldset>
                <legend className={label}>{L('Best time', 'الوقت المناسب')}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {CALL_TIMES.map(([id, en, ar]) => (
                    <button key={id} type="button" aria-pressed={time === id} onClick={() => setTime(id)}
                      className={`cursor-pointer rounded-lg border px-2 py-2 text-sm font-medium ${time === id ? 'border-[#A11212] bg-red-50 text-[#A11212]' : 'border-gray-300 text-gray-700'}`}>{L(en, ar)}</button>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className={label}>{L('Phone', 'الهاتف')}</span>
                <input type="tel" inputMode="tel" dir="ltr" autoComplete="tel" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} placeholder="+968 9123 4567" className={input} />
                <span className="mt-1 block text-xs text-gray-500">{L('Leave it empty to use the number we have.', 'اتركه فارغاً لاستخدام الرقم المسجل لدينا.')}</span>
              </label>
              <label className="block">
                <span className={label}>{L('What is it about? (optional)', 'ما الموضوع؟ (اختياري)')}</span>
                <textarea rows={3} maxLength={1000} value={about} onChange={e => setAbout(e.target.value)} className={`${input} resize-none`} />
              </label>
            </form>
          )}
        </Sheet>
      )}
    </>
  );
}
