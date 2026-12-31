import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  ClipboardCheck,
  Landmark,
  MessageCircle,
  Receipt,
  Repeat,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ServiceDetailModal, type CatalogServiceItem } from './ServiceDetailModal';
import { useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';
import { clientDepartments } from '../../config/clientServices';
import { DeptArt } from './DeptArt';

const DEPT_ICON: Record<string, React.FC<{ size?: number; className?: string }>> = {
  tax_vat: Receipt,
  income_tax: Landmark,
  bookkeeping: BookOpen,
  audit: ClipboardCheck,
  consultancy: Briefcase,
  liquidation: Building2,
};

/** One soft colour per department, for its icon */
const DEPT_TONE: Record<string, string> = {
  tax_vat: 'bg-red-50 text-[#A11212]',
  income_tax: 'bg-amber-50 text-amber-700',
  bookkeeping: 'bg-sky-50 text-sky-700',
  audit: 'bg-emerald-50 text-emerald-700',
  consultancy: 'bg-violet-50 text-violet-700',
  liquidation: 'bg-slate-100 text-slate-700',
};

const softCard = 'rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_18px_rgba(16,24,40,0.06)] ring-1 ring-black/[0.06]';
/** The Business Club page's raised look: black border with a thick bottom edge */
const raisedCard = 'rounded-2xl border border-b-4 border-[#1c1c1e] bg-white';

interface ServicesCatalogGridProps {
  onServiceSelect?: (service: CatalogServiceItem) => void;
  showCategoryFilters?: boolean;
  limit?: number;
  initialCategory?: string;
  className?: string;
  /** 'club' = the Business Club page's raised black-and-red look. Other pages keep the soft look. */
  look?: 'soft' | 'club';
}

/** The department's icon in its colour, as on the service cards */
const deptIcon = (dept: string) => {
  const Icon = DEPT_ICON[dept] || Briefcase;
  return <span aria-hidden className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${DEPT_TONE[dept] || 'bg-gray-100 text-gray-700'}`}><Icon size={20} /></span>;
};

/** One service: icon, how often, name, a short line, then Request and WhatsApp. `surface` changes the card's colour. */
export const ServiceCard: React.FC<{
  service: CatalogServiceItem;
  dept: string;
  index?: number;
  onOpen: (service: CatalogServiceItem) => void;
  surface?: string;
  /** Use the page's plain black for the Request button (Business Club look) */
  darkRequest?: boolean;
}> = ({ service, dept, index = 0, onOpen, surface = softCard, darkRequest = false }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { routeWhatsApp } = useWhatsAppRouter();
  const Icon = DEPT_ICON[dept] || Briefcase;
  const tone = DEPT_TONE[dept] || 'bg-gray-100 text-gray-700';
  const title = isAr ? service.name_ar : service.name_en;
  const often = isAr ? service.how_often_ar : service.how_often_en;
  const ask = (e: React.MouseEvent) => {
    e.stopPropagation();
    routeWhatsApp({ serviceId: service.id, serviceName: title, mode: 'presales' });
  };
  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(service)}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(service); } }}
      style={{ '--i': index } as React.CSSProperties}
      className={`rise-in group flex cursor-pointer flex-col justify-between gap-4 p-4 transition-transform duration-150 hover:ring-black/10 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A11212]/30 sm:p-5 ${surface}`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19} /></span>
          {often && (
            <span className="inline-flex min-w-0 items-center gap-1 truncate rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-600">
              <Repeat size={12} className="shrink-0" />{often}
            </span>
          )}
        </div>
        <h3 className="mt-3 text-[15px] font-bold leading-snug text-gray-900 group-hover:text-[#A11212]">{title}</h3>
        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-gray-500">{isAr ? service.description_ar : service.description_en}</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onOpen(service); }}
          aria-label={L(`Request ${title}`, `اطلب ${title}`)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-white transition-transform hover:bg-black active:scale-[0.98] ${darkRequest ? 'bg-[#1c1c1e]' : 'bg-gray-900'}`}
        >
          {L('Request', 'اطلب')}
        </button>
        <button
          type="button"
          onClick={ask}
          title={L('Ask on WhatsApp', 'اسأل عبر واتساب')}
          aria-label={L(`Ask about ${title} on WhatsApp`, `اسأل عن ${title} عبر واتساب`)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-700 transition-transform hover:bg-emerald-100 active:scale-[0.98]"
        >
          <MessageCircle size={16} />WhatsApp
        </button>
      </div>
    </article>
  );
};

/** The service groups as raised tiles: icon, name and how many services. Tapping one calls onPick with its id. */
export const ServiceGroupTiles: React.FC<{ selected?: string | null; onPick: (id: string) => void }> = ({ selected, onPick }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const departments = useMemo(() => clientDepartments(), []);
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {departments.map(d => {
        const Icon = DEPT_ICON[d.id] || Briefcase;
        const tone = DEPT_TONE[d.id] || 'bg-gray-100 text-gray-700';
        const active = selected === d.id;
        return (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onPick(d.id)}
              aria-pressed={active}
              className={`flex h-full w-full items-center gap-3 rounded-2xl border border-b-4 p-3 text-start transition-transform active:scale-[0.98] cursor-pointer sm:p-4 ${active ? 'border-[#A11212] bg-red-50' : 'border-[#1c1c1e] bg-white hover:bg-gray-50'}`}
            >
              <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19} /></span>
              <span className="min-w-0">
                <span className="block text-sm font-bold leading-snug text-[#1c1c1e]">{isAr ? d.name_ar : d.name_en}</span>
                <span className="block text-xs text-gray-500">{isAr ? `${d.services.length} خدمات` : `${d.services.length} services`}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

/** "Our services": the office's departments and services, grouped and searchable, in English and Arabic */
export const ServicesCatalogGrid: React.FC<ServicesCatalogGridProps> = ({
  onServiceSelect,
  showCategoryFilters = true,
  limit,
  initialCategory = 'all',
  className = '',
  look = 'soft',
}) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const club = look === 'club';
  const departments = useMemo(() => clientDepartments(), []);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(departments.some(d => d.id === initialCategory) ? initialCategory : 'all');
  const [open, setOpen] = useState<CatalogServiceItem | null>(null);

  const total = departments.reduce((n, d) => n + d.services.length, 0);

  const shown = useMemo(() => {
    const q = query.toLowerCase().trim();
    let left = limit || Infinity;
    return departments
      .filter(d => selected === 'all' || d.id === selected || !!q)
      .map(d => {
        const services = d.services.filter(s => !q || [s.name_en, s.name_ar, s.description_en, s.description_ar, d.name_en, d.name_ar]
          .some(t => t.toLowerCase().includes(q)));
        const kept = services.slice(0, left);
        left -= kept.length;
        return { ...d, services: kept };
      })
      .filter(d => d.services.length > 0);
  }, [departments, selected, query, limit]);

  const { routeWhatsApp } = useWhatsAppRouter();
  /** Business Club: help for people who are not sure which service they need */
  const askHelp = () => routeWhatsApp({
    serviceName: 'Services',
    mode: 'presales',
    customMessage: L('Hello Maisarah Team, I am not sure which service I need. Can you help me?', 'مرحباً فريق ميسرة، لست متأكداً من الخدمة التي أحتاجها. هل يمكنكم مساعدتي؟'),
  });
  const helpLine = (extra: string) => (
    <div className={`min-h-14 items-center justify-between gap-3 rounded-2xl border border-b-4 border-[#1c1c1e] bg-[#1c1c1e] px-4 py-1 text-sm font-medium text-white ${extra}`}>
      <span>{L('Not sure what you need?', 'لست متأكداً مما تحتاجه؟')}</span>
      <button
        type="button"
        onClick={askHelp}
        aria-label={L('Ask on WhatsApp', 'اسأل عبر واتساب')}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-full sm:w-auto sm:rounded-xl border border-emerald-600 border-b-[3px] border-b-emerald-800 bg-emerald-600 px-0 text-sm font-semibold sm:px-4 text-white transition-colors hover:bg-emerald-500 cursor-pointer"
      >
        <MessageCircle size={18} className="sm:h-4 sm:w-4" /><span className="hidden sm:inline">{L('Ask on WhatsApp', 'اسأل عبر واتساب')}</span>
      </button>
    </div>
  );

  const openService = (service: CatalogServiceItem) => {
    setOpen(service);
    onServiceSelect?.(service);
  };

  const tab = (id: string, label: string, count: number) => {
    const active = selected === id && !query;
    return (
      <button
        key={id}
        type="button"
        onClick={() => { setSelected(id); setQuery(''); }}
        aria-pressed={active}
        className={`flex min-h-[40px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors active:opacity-70 ${
          club
            ? (active ? 'border-[#A11212] border-b-[3px] border-b-[#6e0c0c] bg-[#A11212] text-white' : 'border-[#1c1c1e] border-b-[3px] bg-white text-[#1c1c1e] hover:bg-gray-50')
            : (active ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50')
        }`}
      >
        {label}
        <span className={`rounded-full px-1.5 text-[11px] ${active ? 'bg-white/20' : club ? 'bg-red-50 text-[#A11212]' : 'bg-gray-100 text-gray-500'}`}>{count}</span>
      </button>
    );
  };

  return (
    <div className={`space-y-6 ${className}`} dir={isAr ? 'rtl' : 'ltr'}>
      <div className="space-y-3">
        <div className={club ? 'grid items-center gap-4 lg:grid-cols-2' : ''}>
        <div className={club ? 'relative min-w-0' : 'relative w-full md:max-w-md'}>
          <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={L('Search services (VAT, audit, CR...)', 'ابحث عن خدمة (القيمة المضافة، تدقيق، سجل...)')}
            aria-label={L('Search services', 'البحث في الخدمات')}
            className={club
              ? 'h-14 w-full rounded-2xl border border-b-4 border-[#1c1c1e] bg-white pe-10 ps-10 text-sm text-gray-800 outline-none placeholder:text-gray-500 focus:border-[#A11212] focus:ring-2 focus:ring-[#A11212]/25'
              : 'w-full rounded-2xl border-0 bg-gray-100 py-3 pe-10 ps-10 text-sm text-gray-800 outline-none ring-1 ring-transparent placeholder:text-gray-500 focus:bg-white focus:ring-[#A11212]/40'}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={L('Clear search', 'مسح البحث')} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <X size={14} />
            </button>
          )}
        </div>
        {club && helpLine('hidden lg:flex')}
        </div>

        {showCategoryFilters && (
          <div className={`no-scrollbar flex max-w-full snap-x items-center overflow-x-auto pb-1 ${club
            ? 'gap-2 pe-10 [mask-image:linear-gradient(to_right,black_80%,transparent)] rtl:[mask-image:linear-gradient(to_left,black_80%,transparent)] sm:flex-wrap sm:overflow-visible sm:pe-0 sm:[mask-image:none] sm:rtl:[mask-image:none]'
            : 'gap-1.5'}`}>
            {tab('all', L('All services', 'كل الخدمات'), total)}
            {departments.map(d => tab(d.id, isAr ? d.name_ar : d.name_en, d.services.length))}
          </div>
        )}
        {club && helpLine('flex lg:hidden')}
      </div>

      {shown.length === 0 ? (
        <div className={`${club ? raisedCard : softCard} space-y-2 p-10 text-center`}>
          <Sparkles size={32} className="mx-auto text-gray-300" />
          <p className="text-sm font-bold text-gray-800">{L('No matching services', 'لا توجد خدمات مطابقة')}</p>
          <p className="text-xs text-gray-500">{L('Try another word, or ask us on WhatsApp.', 'جرّب كلمة أخرى، أو اسألنا عبر واتساب.')}</p>
        </div>
      ) : (
        shown.map(dept => {
          return (
            <section key={dept.id} aria-labelledby={`dept-${dept.id}`} className="space-y-3">
              <header className="flex items-center gap-3">
                <DeptArt dept={dept.id} size={52} />
                <div className="min-w-0">
                  <h2 id={`dept-${dept.id}`} className={club ? 'flex flex-wrap items-center gap-x-2 gap-y-1 text-xl font-extrabold tracking-tight text-[#1c1c1e] sm:text-2xl' : 'text-lg font-extrabold tracking-tight text-gray-900'}>
                    {isAr ? dept.name_ar : dept.name_en}
                    <span className={club ? 'rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-[#A11212]' : 'ms-2 text-xs font-medium text-gray-400'}>{L(`${dept.services.length} services`, `${dept.services.length} خدمات`)}</span>
                  </h2>
                  <p className="text-xs leading-relaxed text-gray-500">{isAr ? dept.intro_ar : dept.intro_en}</p>
                </div>
              </header>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {dept.services.map((service, index) => (
                  <ServiceCard key={service.id} service={service} dept={dept.id} index={index} onOpen={openService} {...(club ? { surface: raisedCard, darkRequest: true } : {})} />
                ))}
              </div>
            </section>
          );
        })
      )}

      <ServiceDetailModal
        service={open}
        isOpen={!!open}
        onClose={() => setOpen(null)}
        {...(club ? { look: 'club' as const, icon: deptIcon(departments.find(d => d.services.some(s => s.id === open?.id))?.id || '') } : {})}
      />
    </div>
  );
};
