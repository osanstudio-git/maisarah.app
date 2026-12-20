import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, ExternalLink, FileText, MessageCircle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { recentServiceRequest, useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';

export interface CatalogServiceItem {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  category: string;
  description_en: string;
  description_ar: string;
  deliverables_en?: string[];
  deliverables_ar?: string[];
  required_docs_en?: string[];
  required_docs_ar?: string[];
  statutory_deadline_en?: string | null;
  statutory_deadline_ar?: string | null;
  governing_authority?: string;
  typical_turnaround?: string;
  icon_name?: string;
  badge_tag?: string | null;
}

interface ServiceDetailModalProps {
  service: CatalogServiceItem | null;
  isOpen: boolean;
  onClose: () => void;
  onEngagementInitiated?: (service: CatalogServiceItem) => void;
}

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A11212]';

/** One service: what it covers, and two ways to contact us. A sheet from the bottom on a phone, a window on a larger screen. */
export const ServiceDetailModal: React.FC<ServiceDetailModalProps> = ({ service, isOpen, ...rest }) =>
  // A new key per service, so nothing from the last one stays on the screen
  isOpen && service ? createPortal(<ServiceSheet key={service.id} service={service} {...rest} />, document.body) : null;

function ServiceSheet({ service, onClose, onEngagementInitiated }: Omit<ServiceDetailModalProps, 'isOpen' | 'service'> & { service: CatalogServiceItem }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user, role } = useAuth();
  const { routeWhatsApp } = useWhatsAppRouter();
  const isClient = role === 'client' && !!user;

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [showForm, setShowForm] = useState(false);
  // The chat that was opened, offered again as a link in case the browser blocked it
  const [chat, setChat] = useState(() => {
    const url = recentServiceRequest(user?.id, service.id);
    return url ? { url, requested: true } : null;
  });

  const panel = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const closeNow = useRef(onClose);
  useEffect(() => { closeNow.current = onClose; });

  // The Back button of the phone closes the sheet instead of leaving the page
  const close = () => { if (window.history.state?.sheet) window.history.back(); else onClose(); };
  useEffect(() => {
    if (!window.history.state?.sheet) window.history.pushState({ ...window.history.state, sheet: true }, '');
    const back = () => closeNow.current();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => { if (showForm) formRef.current?.scrollIntoView({ block: 'nearest' }); }, [showForm]);
  useEffect(() => { if (chat) chatRef.current?.scrollIntoView({ block: 'nearest' }); }, [chat]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    // Tab stays inside the sheet
    const stops = [...(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input') || [])];
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const title = isAr ? service.name_ar : service.name_en;
  const description = isAr ? service.description_ar : service.description_en;
  const deliverables = (isAr ? service.deliverables_ar : service.deliverables_en) || [];
  const requiredDocs = (isAr ? service.required_docs_ar : service.required_docs_en) || [];
  const deadline = isAr ? service.statutory_deadline_ar : service.statutory_deadline_en;
  const facts = [
    { label: L('Authority', 'الجهة الرسمية'), value: service.governing_authority },
    { label: L('Usual time', 'المدة المعتادة'), value: service.typical_turnaround },
  ].filter(f => f.value);

  const ask = () => {
    const { whatsappUrl } = routeWhatsApp({
      serviceId: service.id, serviceName: title, mode: 'presales',
      companyName: companyName || undefined, contactName: contactName || undefined,
    });
    setChat(now => (now?.requested ? now : { url: whatsappUrl, requested: false }));
  };

  const request = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (chat?.requested) return;
    const { whatsappUrl } = routeWhatsApp(isClient
      ? { serviceId: service.id, serviceName: title, mode: 'operational' }
      : {
        serviceId: service.id, serviceName: title, mode: 'operational', companyName, contactName,
        customMessage: `Hello, I would like to request this service and receive your engagement letter: *${title}*.\n\nCompany: ${companyName}\nContact: ${contactName}\nPhone: ${phone}`,
      });
    setShowForm(false);
    setChat({ url: whatsappUrl, requested: true });
    if (isClient) onEngagementInitiated?.(service);
  };

  const list = (heading: string, items: string[], Icon: typeof Check) => items.length > 0 && (
    <section>
      <h3 className="text-sm font-semibold text-gray-900">{heading}</h3>
      <ul className="mt-2 space-y-2">
        {items.map(item => (
          <li key={item} className="flex items-start gap-2 text-sm text-gray-700">
            <Icon size={16} className="mt-0.5 shrink-0 text-gray-400" /><span className="min-w-0 break-words">{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );

  const field = (label: string, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
      <input required value={value} onChange={e => set(e.target.value)} className={input} {...extra} />
    </label>
  );

  return (
    <div data-sheet className="touch-friendly fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center md:p-6" dir={isAr ? 'rtl' : 'ltr'} onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl outline-none supports-[height:100dvh]:max-h-[90dvh] md:max-w-xl md:rounded-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-5">
          <h2 className="min-w-0 self-center break-words text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={close} aria-label={L('Close', 'إغلاق')} className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {description && <p className="text-sm leading-relaxed text-gray-700">{description}</p>}
          {facts.length > 0 && (
            <dl className="grid grid-cols-2 gap-3">
              {facts.map(f => (
                <div key={f.label}><dt className="text-xs text-gray-500">{f.label}</dt><dd className="mt-0.5 break-words text-sm font-medium text-gray-900">{f.value}</dd></div>
              ))}
            </dl>
          )}
          {deadline && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <CalendarDays size={16} className="mt-0.5 shrink-0" /><span><b className="font-semibold">{L('Official deadline', 'الموعد النظامي')}:</b> {deadline}</span>
            </p>
          )}
          {list(L('What you get', 'ما تحصل عليه'), deliverables, Check)}
          {list(L('Documents we need', 'المستندات المطلوبة'), requiredDocs, FileText)}

          {showForm && (
            <form ref={formRef} id="service-request" onSubmit={request} className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
              <h3 className="text-sm font-semibold text-gray-900">{L('Your details', 'بياناتك')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {field(L('Company name', 'اسم الشركة'), companyName, setCompanyName, { type: 'text', autoComplete: 'organization', autoFocus: true })}
                {field(L('Contact person', 'اسم المسؤول'), contactName, setContactName, { type: 'text', autoComplete: 'name' })}
              </div>
              {field(L('Phone or WhatsApp', 'الهاتف أو الواتساب'), phone, setPhone, { type: 'tel', inputMode: 'tel', dir: 'ltr', autoComplete: 'tel', placeholder: '+968 9123 4567' })}
            </form>
          )}

          {chat && (
            <div ref={chatRef} role="status" className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p>{chat.requested
                ? L('Your request is ready in WhatsApp. Press send there to reach us.', 'طلبك جاهز في واتساب. اضغط إرسال هناك ليصلنا.')
                : L('Your question is ready in WhatsApp. Press send there to reach us.', 'سؤالك جاهز في واتساب. اضغط إرسال هناك ليصلنا.')}</p>
              <a href={chat.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3.5 py-2 font-medium text-emerald-800 hover:bg-emerald-100">
                <ExternalLink size={15} />{L('WhatsApp did not open? Open it here', 'لم يفتح واتساب؟ افتحه من هنا')}
              </a>
            </div>
          )}
        </div>

        <div className="flex shrink-0 gap-2 border-t border-gray-200 bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-5 md:pb-3">
          <button type="button" onClick={ask} className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <MessageCircle size={16} className="shrink-0 text-emerald-600" />{L('Ask a question', 'اطرح سؤالاً')}
          </button>
          <button
            {...(showForm ? { type: 'submit' as const, form: 'service-request' } : { type: 'button' as const, onClick: () => (isClient ? request() : setShowForm(true)) })}
            key={showForm ? 'send' : 'start'}
            disabled={chat?.requested}
            className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:cursor-default disabled:opacity-50"
          >
            {chat?.requested ? L('Requested', 'تم الطلب') : showForm ? L('Send on WhatsApp', 'إرسال عبر واتساب') : L('Request this service', 'اطلب هذه الخدمة')}
          </button>
        </div>
      </div>
    </div>
  );
}
