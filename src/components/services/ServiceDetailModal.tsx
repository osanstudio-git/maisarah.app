import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, CalendarDays, Check, ExternalLink, FileText, MessageCircle, Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { recentServiceRequest, useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';
import { sendClientRequest, useMyRequests } from '../../utils/clientRequests';
import { friendlyError } from '../../utils/clientText';
import Sheet, { sheetButton } from '../common/Sheet';
import { MessageBar } from '../common/uiParts';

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
  department_en?: string;
  department_ar?: string;
  authority_en?: string;
  authority_ar?: string;
  how_often_en?: string;
  how_often_ar?: string;
}

interface ServiceDetailModalProps {
  service: CatalogServiceItem | null;
  isOpen: boolean;
  onClose: () => void;
  onEngagementInitiated?: (service: CatalogServiceItem) => void;
  /** 'club' = the Business Club page's raised black-and-red look. Other pages keep the soft look. */
  look?: 'soft' | 'club';
  /** The department icon shown beside the title (Club look) */
  icon?: React.ReactNode;
}

const softInput = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A11212]';
const clubInput = 'w-full rounded-xl border border-[#1c1c1e]/70 bg-white px-3 py-2.5 text-sm outline-none placeholder:text-gray-400 focus:border-[#A11212] focus:ring-2 focus:ring-[#A11212]/20';

/** One service: what it covers, and two ways to contact us. A sheet from the bottom on a phone, a window on a larger screen. */
export const ServiceDetailModal: React.FC<ServiceDetailModalProps> = ({ service, isOpen, ...rest }) =>
  // A new key per service, so nothing from the last one stays on the screen
  isOpen && service ? <ServiceSheet key={service.id} service={service} {...rest} /> : null;

function ServiceSheet({ service, onClose, onEngagementInitiated, look = 'soft', icon }: Omit<ServiceDetailModalProps, 'isOpen' | 'service'> & { service: CatalogServiceItem }) {
  const club = look === 'club';
  const input = club ? clubInput : softInput;
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user, role } = useAuth();
  const { routeWhatsApp } = useWhatsAppRouter();
  const isClient = role === 'client' && !!user;
  // An audit is for one financial year: the client says which
  const yearly = /audit/i.test(`${service.category} ${service.slug} ${service.name_en}`);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear - 1));

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [showForm, setShowForm] = useState(false);
  // The chat that was opened, offered again as a link in case the browser blocked it
  const [chat, setChat] = useState(() => {
    const url = isClient ? '' : recentServiceRequest(user?.id, service.id);
    return url ? { url, requested: true } : null;
  });

  // A client's request is saved for our team; it stays "Requested" until somebody has handled it
  const waiting = useMyRequests(isClient ? user?.id : undefined).some(r => r.kind === 'service' && r.service_id === service.id);
  const [sending, setSending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const requested = isClient ? saved || waiting : !!chat?.requested;

  const formRef = useRef<HTMLFormElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (showForm) formRef.current?.scrollIntoView({ block: 'nearest' }); }, [showForm]);
  useEffect(() => { chatRef.current?.scrollIntoView({ block: 'nearest' }); }, [chat, saved, error]);

  const title = isAr ? service.name_ar : service.name_en;
  const description = isAr ? service.description_ar : service.description_en;
  const deliverables = (isAr ? service.deliverables_ar : service.deliverables_en) || [];
  const requiredDocs = (isAr ? service.required_docs_ar : service.required_docs_en) || [];
  const deadline = isAr ? service.statutory_deadline_ar : service.statutory_deadline_en;
  const department = isAr ? service.department_ar : service.department_en;
  const often = isAr ? service.how_often_ar : service.how_often_en;
  const facts = [
    { label: L('Department', 'القسم'), value: isAr ? service.department_ar : service.department_en },
    { label: L('How often', 'التكرار'), value: isAr ? service.how_often_ar : service.how_often_en },
    { label: L('Authority', 'الجهة الرسمية'), value: (isAr ? service.authority_ar : service.authority_en) || service.governing_authority },
    { label: L('Usual time', 'المدة المعتادة'), value: service.typical_turnaround },
  // the Club look shows the department and how often as tags under the title
  ].filter(f => f.value && !(club && (f.value === department || f.value === often)));

  const ask = () => {
    const { whatsappUrl } = routeWhatsApp({
      serviceId: service.id, serviceName: title, mode: 'presales',
      companyName: companyName || undefined, contactName: contactName || undefined,
    });
    setChat(now => (now?.requested ? now : { url: whatsappUrl, requested: false }));
  };

  const sendSaved = async () => {
    setSending(true);
    setError('');
    try {
      await sendClientRequest({ kind: 'service', serviceId: service.id, serviceName: title, year: yearly ? year : undefined });
      setSaved(true);
      onEngagementInitiated?.(service);
    } catch (err: any) {
      setError(err.message === 'too_many_requests'
        ? L('You sent many requests today. We will contact you soon.', 'أرسلت عدة طلبات اليوم. سنتواصل معك قريباً.')
        : `${friendlyError(err, isAr)} ${L('You can also ask us on WhatsApp.', 'يمكنك أيضاً سؤالنا عبر واتساب.')}`);
    } finally {
      setSending(false);
    }
  };

  const request = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (requested || sending) return;
    if (isClient) return void sendSaved();
    const { whatsappUrl } = routeWhatsApp({
      serviceId: service.id, serviceName: title, mode: 'operational', companyName, contactName,
      customMessage: `Hello, I would like to request this service and receive your engagement letter: *${title}*.\n\nCompany: ${companyName}\nContact: ${contactName}\nPhone: ${phone}`,
    });
    setShowForm(false);
    setChat({ url: whatsappUrl, requested: true });
  };

  const list = (heading: string, items: string[], Icon: typeof Check) => items.length > 0 && (club ? (
    Icon === Check ? (
      <section>
        <h3 className="text-sm font-bold text-gray-900">{heading}</h3>
        <ul className="mt-2.5 space-y-2.5">
          {items.map(item => (
            <li key={item} className="flex items-start gap-2.5 text-sm font-medium text-gray-800">
              <span aria-hidden className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check size={13} strokeWidth={3} /></span>
              <span className="min-w-0 break-words">{item}</span>
            </li>
          ))}
        </ul>
      </section>
    ) : (
      <section className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
        <h3 className="text-sm font-bold text-gray-900">{heading}</h3>
        <ul className="mt-2.5 space-y-2">
          {items.map(item => (
            <li key={item} className="flex items-start gap-2.5 text-sm text-gray-800">
              <Icon size={16} className="mt-0.5 shrink-0 text-[#A11212]" /><span className="min-w-0 break-words">{item}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  ) : (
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
  ));

  const field = (label: string, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
      <input required value={value} onChange={e => set(e.target.value)} className={input} {...extra} />
    </label>
  );

  return (
    <Sheet
      title={title}
      isAr={isAr}
      onClose={onClose}
      look={look}
      lead={club ? icon : undefined}
      subtitle={club && (department || often) ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {department && <span className="rounded-full bg-[#A11212]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#A11212]">{department}</span>}
          {often && <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600"><Repeat size={11} className="shrink-0" />{often}</span>}
        </div>
      ) : undefined}
      footer={() => (
        <>
          <button type="button" onClick={ask} className={`${sheetButton} ${club ? 'rounded-xl border border-b-[3px] border-[#1c1c1e] bg-white font-semibold text-gray-900 hover:bg-gray-50' : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
            <MessageCircle size={16} className="shrink-0 text-emerald-600" />{L('Ask a question', 'اطرح سؤالاً')}
          </button>
          <button
            {...(showForm ? { type: 'submit' as const, form: 'service-request' } : { type: 'button' as const, onClick: () => (isClient ? request() : setShowForm(true)) })}
            key={showForm ? 'send' : 'start'}
            disabled={requested || sending}
            className={`${sheetButton} ${club ? 'rounded-xl border border-[#A11212] border-b-[3px] border-b-[#6e0c0c] font-bold' : ''} bg-[#A11212] text-white hover:bg-[#860e0e]`}
          >
            {requested ? L('Requested', 'تم الطلب') : sending ? L('Sending…', 'جارٍ الإرسال…') : showForm ? L('Send on WhatsApp', 'إرسال عبر واتساب') : L('Request this service', 'اطلب هذه الخدمة')}
            {club && !requested && !sending && <ArrowRight size={16} className="shrink-0 rtl:rotate-180" />}
          </button>
        </>
      )}
    >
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
            <form ref={formRef} id="service-request" onSubmit={request} className={`space-y-3 p-4 ${club ? 'rounded-2xl border border-b-4 border-[#1c1c1e] bg-white' : 'rounded-xl border border-gray-200 bg-gray-50'}`}>
              <h3 className="text-sm font-semibold text-gray-900">{L('Your details', 'بياناتك')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {field(L('Company name', 'اسم الشركة'), companyName, setCompanyName, { type: 'text', autoComplete: 'organization', autoFocus: true })}
                {field(L('Contact person', 'اسم المسؤول'), contactName, setContactName, { type: 'text', autoComplete: 'name' })}
              </div>
              {field(L('Phone or WhatsApp', 'الهاتف أو الواتساب'), phone, setPhone, { type: 'tel', inputMode: 'tel', dir: 'ltr', autoComplete: 'tel', placeholder: '+968 9123 4567' })}
            </form>
          )}

          {isClient && yearly && !requested && (
            <label className="block rounded-xl border border-gray-200 bg-gray-50 p-4">
              <span className="mb-1 block text-sm font-semibold text-gray-900">{L('Financial year', 'السنة المالية')}</span>
              <select value={year} onChange={e => setYear(e.target.value)} className={input}>
                {[thisYear - 1, thisYear - 2, thisYear - 3, thisYear].map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          )}

          {isClient && (requested || error) && (
            <div ref={chat ? undefined : chatRef}>
              {error ? <MessageBar tone="error">{error}</MessageBar> : (
                <div role="status" className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
                  <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden className="tick-pop shrink-0">
                    <circle cx="22" cy="22" r="20" fill="#059669" />
                    <path className="tick-draw" d="M13 22.5l6 6 12-13" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <p className="text-sm font-semibold text-emerald-900">{L('We received your request. Our team will contact you.', 'استلمنا طلبك. سيتواصل معك فريقنا.')}</p>
                </div>
              )}
            </div>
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
    </Sheet>
  );
}
