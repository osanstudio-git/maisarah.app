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

interface ServicesCatalogGridProps {
  onServiceSelect?: (service: CatalogServiceItem) => void;
  showCategoryFilters?: boolean;
  limit?: number;
  initialCategory?: string;
  className?: string;
}

/** "Our services": the office's departments and services, grouped and searchable, in English and Arabic */
export const ServicesCatalogGrid: React.FC<ServicesCatalogGridProps> = ({
  onServiceSelect,
  showCategoryFilters = true,
  limit,
  initialCategory = 'all',
  className = '',
}) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { routeWhatsApp } = useWhatsAppRouter();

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

  const openService = (service: CatalogServiceItem) => {
    setOpen(service);
    onServiceSelect?.(service);
  };

  const ask = (e: React.MouseEvent, service: CatalogServiceItem) => {
    e.stopPropagation();
    routeWhatsApp({ serviceId: service.id, serviceName: isAr ? service.name_ar : service.name_en, mode: 'presales' });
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
          active ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
        }`}
      >
        {label}
        <span className={`rounded-full px-1.5 text-[11px] ${active ? 'bg-white/20' : 'bg-gray-100 text-gray-500'}`}>{count}</span>
      </button>
    );
  };

  return (
    <div className={`space-y-6 ${className}`} dir={isAr ? 'rtl' : 'ltr'}>
      <div className="space-y-3">
        <div className="relative w-full md:max-w-md">
          <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={L('Search services (VAT, audit, CR...)', 'ابحث عن خدمة (القيمة المضافة، تدقيق، سجل...)')}
            aria-label={L('Search services', 'البحث في الخدمات')}
            className="w-full rounded-2xl border-0 bg-gray-100 py-3 pe-10 ps-10 text-sm text-gray-800 outline-none ring-1 ring-transparent placeholder:text-gray-500 focus:bg-white focus:ring-[#A11212]/40"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={L('Clear search', 'مسح البحث')} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <X size={14} />
            </button>
          )}
        </div>

        {showCategoryFilters && (
          <div className="no-scrollbar flex max-w-full snap-x items-center gap-1.5 overflow-x-auto pb-1">
            {tab('all', L('All services', 'كل الخدمات'), total)}
            {departments.map(d => tab(d.id, isAr ? d.name_ar : d.name_en, d.services.length))}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <div className={`${softCard} space-y-2 p-10 text-center`}>
          <Sparkles size={32} className="mx-auto text-gray-300" />
          <p className="text-sm font-bold text-gray-800">{L('No matching services', 'لا توجد خدمات مطابقة')}</p>
          <p className="text-xs text-gray-500">{L('Try another word, or ask us on WhatsApp.', 'جرّب كلمة أخرى، أو اسألنا عبر واتساب.')}</p>
        </div>
      ) : (
        shown.map(dept => {
          const Icon = DEPT_ICON[dept.id] || Briefcase;
          const tone = DEPT_TONE[dept.id] || 'bg-gray-100 text-gray-700';
          return (
            <section key={dept.id} aria-labelledby={`dept-${dept.id}`} className="space-y-3">
              <header className="flex items-center gap-3">
                <DeptArt dept={dept.id} size={52} />
                <div className="min-w-0">
                  <h2 id={`dept-${dept.id}`} className="text-lg font-extrabold tracking-tight text-gray-900">
                    {isAr ? dept.name_ar : dept.name_en}
                    <span className="ms-2 text-xs font-medium text-gray-400">{L(`${dept.services.length} services`, `${dept.services.length} خدمات`)}</span>
                  </h2>
                  <p className="text-xs leading-relaxed text-gray-500">{isAr ? dept.intro_ar : dept.intro_en}</p>
                </div>
              </header>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {dept.services.map((service, index) => {
                  const title = isAr ? service.name_ar : service.name_en;
                  const often = isAr ? service.how_often_ar : service.how_often_en;
                  return (
                    <article
                      key={service.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openService(service)}
                      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openService(service); } }}
                      style={{ '--i': index } as React.CSSProperties}
                      className={`rise-in group flex cursor-pointer flex-col justify-between gap-4 p-4 transition-transform duration-150 hover:ring-black/10 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A11212]/30 sm:p-5 ${softCard}`}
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
                          onClick={e => { e.stopPropagation(); openService(service); }}
                          aria-label={L(`Request ${title}`, `اطلب ${title}`)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-900 px-3 text-sm font-semibold text-white transition-transform hover:bg-black active:scale-[0.98]"
                        >
                          {L('Request', 'اطلب')}
                        </button>
                        <button
                          type="button"
                          onClick={e => ask(e, service)}
                          title={L('Ask on WhatsApp', 'اسأل عبر واتساب')}
                          aria-label={L(`Ask about ${title} on WhatsApp`, `اسأل عن ${title} عبر واتساب`)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-700 transition-transform hover:bg-emerald-100 active:scale-[0.98]"
                        >
                          <MessageCircle size={16} />WhatsApp
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      <ServiceDetailModal service={open} isOpen={!!open} onClose={() => setOpen(null)} />
    </div>
  );
};
